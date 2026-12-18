// Abonnement: selvregistrering av klubb, oppsigelse, endringer fra driftssiden og daglig jobb
// for varsel før gratisperioden slutter og lesetilgang etter oppsagt periode.

import { onCall, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { db, paths, REGION, requireAuth, requireAdmin } from './core';
import { notifyPlatformAdmins, sendMail } from './notify';
import { addDays, formatDayLong, osloDay } from './shared/time';
import { parseNewClub, newClubDoc } from './shared/platform';
import {
  accessUntilOnCancel, cleanOrgNumber, firstBillingMonth, isReadOnly, trialReminderText, validOrgNumber,
  DEFAULT_TRIAL_ENDS, TRIAL_REMINDER_DAYS, type Billing, type Plan, type SubscriptionStatus,
} from './shared/subscription';
import type { Member } from './shared/model';

const billingRef = (clubId: string) => db.doc(`billing/${clubId}`);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

function requirePlatformAdmin(req: CallableRequest<unknown>) {
  const me = requireAuth(req);
  if (req.auth?.token.platformAdmin !== true || req.auth?.token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Bare driftsansvarlige har tilgang til dette.');
  }
  return me;
}

export function newBilling(trialEnds: string, contactName: string, contactEmail: string, orgNumber: string, now: number, createdBy: string): Billing & { createdBy: string } {
  return {
    status: 'trial', trialEnds, plan: null, billingFrom: null, accessUntil: null, cancelledAt: null,
    contactName, contactEmail, orgNumber, note: '', trialReminderFor: null, createdAt: now, updatedAt: now, createdBy,
  };
}

/** Holder clubs/{id}.readOnly i takt med abonnementet. */
async function syncReadOnly(clubId: string, b: Billing) {
  const readOnly = isReadOnly(b, osloDay(Date.now()));
  const club = await paths.club(clubId).get();
  if (club.exists && (club.get('readOnly') === true) !== readOnly) await paths.club(clubId).update({ readOnly });
}

/** En innlogget bruker registrerer klubben sin selv og blir baneansvarlig. Gratis til sluttdatoen. */
export const registerClub = onCall({ region: REGION, maxInstances: 3 }, async (req) => {
  const me = requireAuth(req);
  if (!me.email || req.auth?.token.email_verified !== true) throw new HttpsError('failed-precondition', 'Logg inn med en bekreftet e-postadresse først.');
  const email = me.email.toLowerCase();
  const parsed = parseNewClub({ ...req.data, adminEmail: email, primaryColor: req.data?.primaryColor || '#2B6E1F' });
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.error);
  const v = parsed.value;
  const orgNumber = cleanOrgNumber(String(req.data?.orgNumber ?? ''));
  if (!validOrgNumber(orgNumber)) throw new HttpsError('invalid-argument', 'Organisasjonsnummeret er ikke gyldig. Det har 9 siffer og står i Brønnøysundregistrene.');
  if (req.data?.acceptTerms !== true) throw new HttpsError('invalid-argument', 'Du må godta vilkårene.');
  const contactName = String(req.data?.contactName ?? '').trim().slice(0, 100) || me.name || email;

  const [dup, mine] = await Promise.all([
    db.collection('billing').where('orgNumber', '==', orgNumber).limit(1).get(),
    db.collection('billing').where('createdBy', '==', me.uid).count().get(),
  ]);
  if (!dup.empty) throw new HttpsError('already-exists', 'Klubben med dette organisasjonsnummeret er allerede registrert. Be baneansvarlig der om å invitere deg, eller kontakt support.');
  if (mine.data().count >= 3) throw new HttpsError('resource-exhausted', 'Du har registrert flere klubber allerede. Kontakt support hvis du trenger flere.');

  const trialEnds = DEFAULT_TRIAL_ENDS;
  const now = Date.now();
  const ref = paths.club(v.id);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new HttpsError('already-exists', `Adressen /c/${v.id} er allerede i bruk. Velg et annet kortnavn.`);
    tx.set(ref, newClubDoc(v, now));
    const member: Member = { role: 'admin', teamIds: [], name: contactName, email, createdAt: now };
    tx.set(paths.member(v.id, me.uid), member);
    tx.set(billingRef(v.id), newBilling(trialEnds, contactName, email, orgNumber, now, me.uid));
  });

  const appUrl = process.env.APP_URL ?? '';
  await sendMail(email, `${v.name} er klar i Lagtid`,
    `Hei ${contactName}!\n\n${v.name} er registrert i Lagtid, og du er baneansvarlig.\n\n` +
    `Lagtid er gratis til og med ${formatDayLong(trialEnds)}. Vi sender en påminnelse i god tid før.\n\n` +
    `Neste steg: legg inn baner, lag og lagledere under «Admin»${appUrl ? ` på ${appUrl}/c/${v.id}` : ''}.\n\n` +
    `Trenger du hjelp, trykk «Hjelp» i appen eller svar på denne e-posten.\n\nHilsen Lagtid\n`,
    process.env.CONTACT_EMAIL || undefined);
  const to = process.env.CONTACT_EMAIL;
  await notifyPlatformAdmins({ clubId: v.id, title: `Ny klubb i Lagtid: ${v.name}`, body: `${contactName} har registrert ${v.name}. Gratis til ${formatDayLong(trialEnds)}.`, link: '/drift' });
  if (to) await sendMail(to, `Ny klubb i Lagtid: ${v.name}`, `${v.name} (/c/${v.id}) har registrert seg.\n\nKontakt: ${contactName} <${email}>\nOrg.nr.: ${orgNumber}\nGratis til: ${trialEnds}\n`, email);
  return { id: v.id, trialEnds };
});

/** Baneansvarlig sier opp abonnementet. Full tilgang ut perioden, deretter bare lesetilgang. */
export const cancelSubscription = onCall({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = String(req.data?.clubId ?? '');
  await requireAdmin(clubId, me.uid, { allowReadOnly: true });
  const undo = req.data?.undo === true;
  const ref = billingRef(clubId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke abonnementet. Kontakt support.');
  const b = snap.data() as Billing;
  const today = osloDay(Date.now());
  let next: Billing;
  if (undo) {
    if (b.status !== 'cancelled') return { status: b.status, accessUntil: b.accessUntil };
    if (isReadOnly(b, today)) throw new HttpsError('failed-precondition', 'Perioden er allerede ute. Kontakt support for å starte igjen.');
    next = { ...b, status: b.plan ? 'active' : 'trial', accessUntil: null, cancelledAt: null, updatedAt: Date.now() };
  } else {
    if (b.status === 'free') throw new HttpsError('failed-precondition', 'Klubben har gratis avtale. Ta kontakt via «Hjelp» hvis dere vil avslutte.');
    if (b.status === 'cancelled') return { status: b.status, accessUntil: b.accessUntil };
    next = { ...b, status: 'cancelled', accessUntil: accessUntilOnCancel(b, today), cancelledAt: Date.now(), updatedAt: Date.now() };
  }
  await ref.set(next);
  await syncReadOnly(clubId, next);
  const to = process.env.CONTACT_EMAIL;
  const name = (await paths.club(clubId).get()).get('name') ?? clubId;
  if (to) await sendMail(to, `${name}: ${undo ? 'oppsigelse angret' : 'abonnementet er sagt opp'}`,
    `${name} (/c/${clubId}) ${undo ? 'har angret oppsigelsen.' : `har sagt opp. Full tilgang til og med ${next.accessUntil}.`}\nGjort av: ${me.email ?? me.uid}\n`);
  return { status: next.status, accessUntil: next.accessUntil };
});

/** Baneansvarlig endrer fakturakontakt og organisasjonsnummer. */
export const updateBillingContact = onCall({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = String(req.data?.clubId ?? '');
  await requireAdmin(clubId, me.uid, { allowReadOnly: true });
  const contactName = String(req.data?.contactName ?? '').trim().slice(0, 100);
  const contactEmail = String(req.data?.contactEmail ?? '').trim().toLowerCase().slice(0, 200);
  const orgNumber = cleanOrgNumber(String(req.data?.orgNumber ?? ''));
  if (!contactName) throw new HttpsError('invalid-argument', 'Skriv navnet på kontaktpersonen.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw new HttpsError('invalid-argument', 'Skriv en gyldig e-postadresse for faktura.');
  if (!validOrgNumber(orgNumber)) throw new HttpsError('invalid-argument', 'Organisasjonsnummeret er ikke gyldig.');
  await billingRef(clubId).update({ contactName, contactEmail, orgNumber, updatedAt: Date.now() });
  return { ok: true };
});

/** Driftssiden: endre abonnementet til en klubb (status, plan, datoer, kontakt, merknad). */
export const platformUpdateBilling = onCall({ region: REGION }, async (req) => {
  requirePlatformAdmin(req);
  const clubId = String(req.data?.clubId ?? '');
  const ref = billingRef(clubId);
  const snap = await ref.get();
  const club = await paths.club(clubId).get();
  if (!club.exists) throw new HttpsError('not-found', 'Fant ikke klubben.');
  const cur = snap.exists ? (snap.data() as Billing) : newBilling(DEFAULT_TRIAL_ENDS, '', '', '', Date.now(), 'drift');
  const d = (req.data ?? {}) as Record<string, unknown>;
  const status = (['trial', 'active', 'cancelled', 'free'].includes(d.status as string) ? d.status : cur.status) as SubscriptionStatus;
  const plan = (d.plan === 'month' || d.plan === 'halfyear' ? d.plan : d.plan === null ? null : cur.plan) as Plan | null;
  const day = (v: unknown, fallback: string | null) => (v === null || v === '' ? null : typeof v === 'string' && DAY_RE.test(v) ? v : fallback);
  const trialEnds = day(d.trialEnds, cur.trialEnds) ?? cur.trialEnds;
  const billingFrom = d.billingFrom === null || d.billingFrom === '' ? null : typeof d.billingFrom === 'string' && MONTH_RE.test(d.billingFrom) ? d.billingFrom : cur.billingFrom;
  const orgNumber = typeof d.orgNumber === 'string' ? cleanOrgNumber(d.orgNumber) : cur.orgNumber;
  if (orgNumber && !validOrgNumber(orgNumber)) throw new HttpsError('invalid-argument', 'Organisasjonsnummeret er ikke gyldig.');
  if (status === 'active' && !plan) throw new HttpsError('invalid-argument', 'Velg månedlig eller halvår for en aktiv klubb.');
  const next: Billing = {
    ...cur,
    status, plan, trialEnds,
    billingFrom: status === 'free' ? null : billingFrom ?? (plan ? firstBillingMonth(trialEnds) : null),
    accessUntil: status === 'cancelled' ? (day(d.accessUntil, cur.accessUntil) ?? accessUntilOnCancel(cur, osloDay(Date.now()))) : null,
    cancelledAt: status === 'cancelled' ? (cur.cancelledAt ?? Date.now()) : null,
    contactName: typeof d.contactName === 'string' ? d.contactName.trim().slice(0, 100) : cur.contactName,
    contactEmail: typeof d.contactEmail === 'string' ? d.contactEmail.trim().toLowerCase().slice(0, 200) : cur.contactEmail,
    orgNumber,
    note: typeof d.note === 'string' ? d.note.slice(0, 2000) : cur.note ?? '',
    platformAi: typeof d.platformAi === 'boolean' ? d.platformAi : cur.platformAi ?? false,
    trialReminderFor: trialEnds === cur.trialEnds ? cur.trialReminderFor ?? null : null,
    updatedAt: Date.now(),
  };
  await ref.set(next, { merge: true });
  await syncReadOnly(clubId, next);
  return { ok: true };
});

/**
 * Hver morgen: varsel 30 dager før gratisperioden slutter, og lesetilgang for klubber
 * der oppsagt periode er ute. To små spørringer, uansett antall klubber.
 */
export const subscriptionDaily = onSchedule({ schedule: '17 7 * * *', timeZone: 'Europe/Oslo', region: REGION }, async () => {
  const today = osloDay(Date.now());
  const target = addDays(today, TRIAL_REMINDER_DAYS);
  // Sendes også om jobben har stått stille noen dager: alle prøveperioder som slutter innen 30 dager.
  const soon = await db.collection('billing').where('trialEnds', '<=', target).where('trialEnds', '>=', today).get();
  for (const d of soon.docs) {
    const b = d.data() as Billing;
    if (b.status !== 'trial' || b.trialReminderFor === b.trialEnds) continue;
    const club = await paths.club(d.id).get();
    const name = (club.get('name') as string) ?? d.id;
    const admins = await paths.members(d.id).where('role', '==', 'admin').get();
    const to = new Set([b.contactEmail, ...admins.docs.map((m) => (m.get('email') as string | undefined) ?? '')].filter(Boolean));
    const { subject, text } = trialReminderText(name, b.trialEnds, formatDayLong);
    let sent = 0;
    for (const email of to) if (await sendMail(email, subject, text, process.env.CONTACT_EMAIL || undefined)) sent++;
    if (sent) await d.ref.update({ trialReminderFor: b.trialEnds });
    logger.info('Varsel om slutt på gratisperiode', { clubId: d.id, sent });
  }
  const ended = await db.collection('billing').where('accessUntil', '<', today).get();
  for (const d of ended.docs) await syncReadOnly(d.id, d.data() as Billing);
});
