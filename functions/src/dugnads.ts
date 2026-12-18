// Påmelding til dugnadsoppgaver. Foreldre melder seg på uten å logge inn, så det skjer her
// og ikke direkte i Firestore: funksjonen sjekker ledige plasser og holder tellerne på
// dugnaden oppdatert. Bare navnet lagres, og det kan bare leses av lagleder for laget og
// baneansvarlig. Oppmøte (attended) settes av lagleder direkte i Firestore.

import { createHash, randomBytes } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { canManageTeam, db, getMember, paths, REGION, requireString, requireWritable } from './core';
import type { Club, Dugnad, DugnadSignup } from './shared/model';
import { keepDays, spotsLeft, validateSignup } from './shared/dugnad';
import { addDays, osloDay } from './shared/time';
import { track } from './appStats';

const dugnadRef = (c: string, d: string) => db.doc(`clubs/${c}/dugnads/${d}`);
const signups = (c: string) => db.collection(`clubs/${c}/dugnadSignups`);
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

/** Øker eller minker en teller i et kart, og fjerner nøkler som blir 0. */
function bump(map: Record<string, number> | undefined, key: string, by: number): Record<string, number> {
  const out = { ...(map ?? {}) };
  const n = (out[key] ?? 0) + by;
  if (n > 0) out[key] = n; else delete out[key];
  return out;
}

interface SignupInput {
  clubId: string;
  dugnadId: string;
  teamId: string;
  role: string;
  name: string;
  /**
   * Bare for lagleder/baneansvarlig: legg inn en som møtte uten å ha meldt seg på.
   * Da gjelder verken antall plasser eller at dugnaden har vært.
   */
  attended?: boolean;
}

export const dugnadSignup = onCall<SignupInput>({ region: REGION }, async (req) => {
  const d = req.data ?? ({} as SignupInput);
  const clubId = requireString(d.clubId, 'klubb');
  await requireWritable(clubId);
  const dugnadId = requireString(d.dugnadId, 'dugnad');
  const errors = validateSignup(d);
  if (errors.length) throw new HttpsError('invalid-argument', errors.join(' '));
  const name = d.name.trim();
  const walkIn = d.attended === true;
  if (walkIn) {
    const m = req.auth ? await getMember(clubId, req.auth.uid) : null;
    if (!m || !canManageTeam(m, d.teamId)) throw new HttpsError('permission-denied', 'Bare lagleder for laget kan registrere oppmøte.');
  }
  const club = (await paths.club(clubId).get()).data() as Club | undefined;
  const token = walkIn ? '' : randomBytes(18).toString('base64url');
  const ref = signups(clubId).doc();

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(dugnadRef(clubId, dugnadId));
    if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke dugnaden. Den kan ha blitt avlyst.');
    const dug = snap.data() as Dugnad;
    if (!dug.teamIds.includes(d.teamId)) throw new HttpsError('invalid-argument', 'Laget har ikke fått denne dugnaden.');
    if (!walkIn) {
      if (dug.day < osloDay(Date.now())) throw new HttpsError('failed-precondition', 'Dugnaden har allerede vært.');
      if (spotsLeft(dug, d.role, d.teamId) < 1) throw new HttpsError('resource-exhausted', 'Det er dessverre fullt. Velg en annen oppgave.');
    } else if (d.role && !(dug.roles ?? []).some((r) => r.label === d.role)) {
      throw new HttpsError('invalid-argument', 'Ugyldig oppgave.');
    }
    const s: DugnadSignup = {
      dugnadId, day: dug.day, teamId: d.teamId, role: d.role, name,
      tokenHash: token ? hash(token) : '', deleteAfter: addDays(dug.day, keepDays(club)), createdAt: Date.now(),
    };
    if (walkIn) s.attended = true;
    tx.create(ref, s);
    tx.update(snap.ref, { taken: bump(dug.taken, d.role, 1), takenByTeam: bump(dug.takenByTeam, d.teamId, 1) });
  });
  await track(clubId, 'dugnad');
  return { signupId: ref.id, token };
});

/**
 * Avmelding. Den påmeldte bruker koden fra påmeldingen (lagret i nettleseren);
 * lagleder for laget og baneansvarlig kan fjerne påmeldinger når de er innlogget.
 */
export const dugnadCancel = onCall<{ clubId: string; signupId: string; token?: string }>({ region: REGION }, async (req) => {
  const clubId = requireString(req.data?.clubId, 'klubb');
  const signupId = requireString(req.data?.signupId, 'påmelding');
  const token = typeof req.data?.token === 'string' ? req.data.token : '';
  const member = req.auth ? await getMember(clubId, req.auth.uid) : null;

  await db.runTransaction(async (tx) => {
    const sRef = signups(clubId).doc(signupId);
    const sSnap = await tx.get(sRef);
    if (!sSnap.exists) return; // Allerede fjernet
    const s = sSnap.data() as DugnadSignup;
    const ownsIt = token !== '' && s.tokenHash !== '' && hash(token) === s.tokenHash;
    if (!ownsIt && !(member && canManageTeam(member, s.teamId))) {
      throw new HttpsError('permission-denied', 'Du kan bare melde av deg selv. Kontakt laglederen.');
    }
    const dRef = dugnadRef(clubId, s.dugnadId);
    const dSnap = await tx.get(dRef);
    tx.delete(sRef);
    if (dSnap.exists) {
      const dug = dSnap.data() as Dugnad;
      tx.update(dRef, { taken: bump(dug.taken, s.role, -1), takenByTeam: bump(dug.takenByTeam, s.teamId, -1) });
    }
  });
  return { ok: true };
});

/** Når en dugnad slettes, slettes påmeldingene til den. */
export const onDugnadDeleted = onDocumentDeleted({ document: 'clubs/{clubId}/dugnads/{dugnadId}', region: REGION }, async (event) => {
  const { clubId, dugnadId } = event.params;
  const snap = await signups(clubId).where('dugnadId', '==', dugnadId).get();
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
});

/**
 * Sletter påmeldinger og utleieforespørsler når lagringstiden er ute (personvern). Én spørring på tvers av
 * klubbene, og bare påmeldinger som skal slettes leses.
 */
export const cleanupDugnadSignups = onSchedule({ schedule: '20 3 * * 1', timeZone: 'Europe/Oslo', region: REGION }, async () => {
  const today = osloDay(Date.now());
  // Utleieforespørsler, bestillinger fra salgsdugnader, prøvetrening, samkjøring og forslag (med kontaktinfo eller navn) ryddes i samme jobb, så det ikke blir flere planlagte kjøringer.
  for (const group of ['dugnadSignups', 'rentalRequests', 'dugnadOrders', 'trialRequests', 'rides', 'awayMatches', 'suggestions']) {
    let total = 0;
    for (;;) {
      const snap = await db.collectionGroup(group).where('deleteAfter', '<', today).limit(400).get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      total += snap.size;
      if (snap.size < 400) break;
    }
    logger.info(`Slettet ${total} gamle dokumenter i ${group}`);
  }
});
