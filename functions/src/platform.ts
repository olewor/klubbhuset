// Driftssiden for leverandøren av Lagtid: klubber, supportsaker og henvendelser fra nettsiden.
// Tilgang styres av egenskapen platformAdmin på innloggingen, som settes for e-postadressene
// i miljøvariabelen PLATFORM_ADMINS (se docs/DRIFT.md).

import { onCall, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getAuth } from 'firebase-admin/auth';
import { logger } from 'firebase-functions';
import { db, paths, REGION, requireAuth, requireString, writeLog } from './core';
import type { Member } from './shared/model';
import { sendMail } from './notify';
import { newBilling } from './subscription';
import { cleanOrgNumber, validOrgNumber, DEFAULT_TRIAL_ENDS, type Billing } from './shared/subscription';
import {
  parseAdminList, parseNewClub, newClubDoc, CASE_KEEP_DAYS, HELP_KEEP_DAYS,
  type CaseReply, type CaseStatus,
} from './shared/platform';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Setter eller fjerner platformAdmin på brukeren etter PLATFORM_ADMINS.
 * Gir true når brukeren er plattformadministrator.
 */
export async function syncPlatformAdmin(uid: string, email: string, current: unknown): Promise<boolean> {
  const should = parseAdminList(process.env.PLATFORM_ADMINS).includes(email.toLowerCase());
  if (should !== (current === true)) {
    const user = await getAuth().getUser(uid);
    const claims = { ...(user.customClaims ?? {}) };
    if (should) claims.platformAdmin = true;
    else delete claims.platformAdmin;
    await getAuth().setCustomUserClaims(uid, claims);
    logger.info(should ? 'Plattformtilgang gitt' : 'Plattformtilgang fjernet', { uid });
  }
  return should;
}

function requirePlatformAdmin(req: CallableRequest<unknown>) {
  const me = requireAuth(req);
  if (req.auth?.token.platformAdmin !== true || req.auth?.token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Bare driftsansvarlige har tilgang til dette.');
  }
  return me;
}

/** Oppretter en klubb og inviterer første baneansvarlig. */
export const platformCreateClub = onCall({ region: REGION }, async (req) => {
  const me = requirePlatformAdmin(req);
  const parsed = parseNewClub(req.data);
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.error);
  const v = parsed.value;
  const ref = paths.club(v.id);
  const now = Date.now();
  const trialEnds = typeof req.data?.trialEnds === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.data.trialEnds) ? req.data.trialEnds : DEFAULT_TRIAL_ENDS;
  const orgNumber = cleanOrgNumber(String(req.data?.orgNumber ?? ''));
  if (orgNumber && !validOrgNumber(orgNumber)) throw new HttpsError('invalid-argument', 'Organisasjonsnummeret er ikke gyldig.');
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new HttpsError('already-exists', `Adressen /c/${v.id} er allerede i bruk. Velg et annet kortnavn.`);
    tx.set(ref, newClubDoc(v, now));
    tx.set(db.doc(`billing/${v.id}`), newBilling(trialEnds, v.adminName, v.adminEmail, orgNumber, now, me.uid));
    tx.set(db.doc(`clubs/${v.id}/invites/${v.adminEmail}`), {
      email: v.adminEmail, role: 'admin', teamIds: [], name: v.adminName, createdAt: now, createdBy: me.uid,
    });
  });
  const appUrl = process.env.APP_URL ?? '';
  const emailed = await sendMail(
    v.adminEmail,
    `${v.name} er klar i Lagtid`,
    `Hei${v.adminName ? ` ${v.adminName}` : ''}!\n\n${v.name} er opprettet i Lagtid, og du er satt opp som baneansvarlig.\n\n` +
      `Logg inn med denne e-postadressen${appUrl ? ` på ${appUrl}/c/${v.id}` : ''}. Der legger du inn baner, lag og lagledere under «Admin».\n`,
  );
  return { id: v.id, emailed };
});

/**
 * Driftsansvarlig går inn i en klubb som baneansvarlig, for oppsett og support. Det skjer som et vanlig
 * medlemskap, så klubben ser det under Personer og i loggen, og kan fjerne tilgangen selv.
 */
export const platformJoinClub = onCall<{ clubId: string }>({ region: REGION }, async (req) => {
  const me = requirePlatformAdmin(req);
  const clubId = requireString(req.data?.clubId, 'klubb');
  if (!(await paths.club(clubId).get()).exists) throw new HttpsError('not-found', 'Fant ikke klubben.');
  const ref = paths.members(clubId).doc(me.uid);
  const cur = await ref.get();
  if (cur.exists && cur.get('role') === 'admin') return { ok: true, already: true };
  const email = String(req.auth?.token.email ?? '').toLowerCase();
  const name = String(req.auth?.token.name ?? '') || email;
  const m: Member = { role: 'admin', teamIds: (cur.get('teamIds') as string[] | undefined) ?? [], name: `${name} (Lagtid support)`, email, createdAt: Date.now() };
  await ref.set(m);
  await writeLog(clubId, { action: 'member', by: me.uid, text: `${name} fra Lagtid fikk tilgang som baneansvarlig for oppsett og support.` });
  return { ok: true, already: false };
});

/** Oversikt over alle klubbene med enkle tall. Brukes bare på driftssiden. */
export const platformOverview = onCall({ region: REGION, timeoutSeconds: 120 }, async (req) => {
  requirePlatformAdmin(req);
  const since = Date.now() - 30 * DAY;
  const clubs = await db.collection('clubs').get();
  const rows = await Promise.all(clubs.docs.map(async (c) => {
    const [teams, members, invites, bookings, last, billing] = await Promise.all([
      paths.teams(c.id).count().get(),
      paths.members(c.id).count().get(),
      db.collection(`clubs/${c.id}/invites`).count().get(),
      paths.bookings(c.id).where('createdAt', '>=', since).count().get(),
      paths.log(c.id).orderBy('at', 'desc').limit(1).get(),
      db.doc(`billing/${c.id}`).get(),
    ]);
    const b = billing.exists ? (billing.data() as Billing) : null;
    return {
      id: c.id,
      name: (c.get('name') as string) ?? c.id,
      createdAt: (c.get('createdAt') as number | undefined) ?? null,
      teams: teams.data().count,
      members: members.data().count,
      invites: invites.data().count,
      bookings30: bookings.data().count,
      lastActivity: (last.docs[0]?.get('at') as number | undefined) ?? null,
      billing: b,
    };
  }));
  return { clubs: rows.sort((a, b) => a.name.localeCompare(b.name, 'nb')) };
});

/** Svar på en supportsak eller en henvendelse fra nettsiden. Sendes på e-post. */
export const platformReply = onCall({ region: REGION }, async (req) => {
  const me = requirePlatformAdmin(req);
  const kinds: Record<string, string> = { contact: 'contactMessages', support: 'supportTickets', suggestion: 'suggestions' };
  const kind = typeof req.data?.kind === 'string' ? kinds[req.data.kind] ?? null : null;
  if (!kind) throw new HttpsError('invalid-argument', 'Ukjent type.');
  const id = requireString(req.data.id, 'sak');
  const text = typeof req.data.text === 'string' ? req.data.text.trim().slice(0, 8000) : '';
  if (text.length < 2) throw new HttpsError('invalid-argument', 'Skriv et svar.');
  const ref = db.doc(`${kind}/${id}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke saken.');
  const to = snap.get('email') as string;
  if (!to) throw new HttpsError('failed-precondition', 'Avsenderen la ikke igjen e-postadresse, så det går ikke å svare.');
  const original = (snap.get('message') as string) ?? '';
  const quoted = original.split('\n').map((l) => `> ${l}`).join('\n');
  const subject = req.data.kind === 'suggestion' ? 'Svar på forslaget ditt til Lagtid' : 'Svar fra Lagtid';
  const sent = await sendMail(to, subject, `${text}\n\n—\nDu skrev:\n${quoted}\n`, process.env.CONTACT_EMAIL || undefined);
  if (!sent) throw new HttpsError('failed-precondition', 'E-post er ikke satt opp, eller sendingen feilet. Svaret ble ikke sendt.');
  const reply: CaseReply = { text, at: Date.now(), by: me.email ?? me.uid };
  const replies = [...((snap.get('replies') as CaseReply[] | undefined) ?? []), reply];
  const status: CaseStatus = snap.get('status') === 'customer' ? 'customer' : 'answered';
  await ref.update({ replies, status, updatedAt: Date.now() });
  return { ok: true };
});

/** Sletter gamle AI-samtaler og avsluttede saker. Tre små spørringer i døgnet, uansett antall klubber. */
export const cleanupPlatform = onSchedule({ schedule: '40 3 * * *', timeZone: 'Europe/Oslo', region: REGION }, async () => {
  const now = Date.now();
  const batch = db.batch();
  let n = 0;
  const chats = await db.collection('helpChats').where('updatedAt', '<', now - HELP_KEEP_DAYS * DAY).limit(400).get();
  chats.forEach((d) => { batch.delete(d.ref); n++; });
  for (const col of ['supportTickets', 'contactMessages', 'suggestions']) {
    const old = await db.collection(col).where('updatedAt', '<', now - CASE_KEEP_DAYS * DAY).limit(200).get();
    old.forEach((d) => { if (d.get('status') === 'closed') { batch.delete(d.ref); n++; } });
  }
  if (n) await batch.commit();
  logger.info('Ryddet plattformdata', { deleted: n });
});
