// Samkjøring: foreldre tilbyr eller ber om plass til bortekamper, uten innlogging og med bare fornavn.
// Innlegget kan fjernes med koden som lagres i nettleseren, eller av lagleder. Ryddes dagen etter kampen.
import { createHash, randomBytes } from 'node:crypto';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { canManageTeam, db, getMember, paths, REGION, requireString, requireWritable } from './core';
import type { Club } from './shared/model';
import { nextUsage } from './shared/platform';
import { parseRide, RIDES_DAILY_LIMIT, type AwayMatch, type Ride } from './shared/rides';
import { osloDay } from './shared/time';
import { track } from './appStats';

const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export const rideAdd = onCall<Record<string, unknown>>({ region: REGION }, async (req) => {
  const d = req.data ?? {};
  const clubId = requireString(d.clubId, 'klubb');
  await requireWritable(clubId);
  if (typeof d.website === 'string' && d.website) return { rideId: '', token: '' };
  const matchId = requireString(d.matchId, 'kamp');
  const { value, errors } = parseRide(d);
  if (!value) throw new HttpsError('invalid-argument', errors.join(' '));
  const [clubSnap, matchSnap] = await Promise.all([paths.club(clubId).get(), paths.club(clubId).collection('awayMatches').doc(matchId).get()]);
  if ((clubSnap.data() as Club | undefined)?.carpool?.enabled === false) throw new HttpsError('failed-precondition', 'Klubben bruker ikke samkjøring i Lagtid.');
  if (!matchSnap.exists) throw new HttpsError('not-found', 'Fant ikke kampen. Den kan være flyttet eller avlyst.');
  const m = matchSnap.data() as AwayMatch;
  if (m.kickoff < Date.now()) throw new HttpsError('failed-precondition', 'Kampen har allerede startet.');

  const today = osloDay(Date.now());
  const usageRef = db.doc(`clubs/${clubId}/meta/rideUsage`);
  const ok = await db.runTransaction(async (tx) => {
    const next = nextUsage((await tx.get(usageRef)).data(), today, RIDES_DAILY_LIMIT);
    if (next) tx.set(usageRef, next);
    return !!next;
  });
  if (!ok) throw new HttpsError('resource-exhausted', 'Det er lagt inn veldig mange innlegg i dag. Prøv igjen i morgen.');

  const token = randomBytes(18).toString('base64url');
  const ride: Ride = { ...value, matchId, teamId: m.teamId, kickoff: m.kickoff, deleteAfter: m.deleteAfter, tokenHash: hash(token), createdAt: Date.now() };
  const ref = await paths.club(clubId).collection('rides').add(ride);
  await track(clubId, 'samkjoring');
  return { rideId: ref.id, token };
});

export const rideCancel = onCall<{ clubId: string; rideId: string; token?: string }>({ region: REGION }, async (req) => {
  const clubId = requireString(req.data?.clubId, 'klubb');
  const rideId = requireString(req.data?.rideId, 'innlegg');
  const token = typeof req.data?.token === 'string' ? req.data.token : '';
  const ref = paths.club(clubId).collection('rides').doc(rideId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: true };
  const r = snap.data() as Ride;
  const owns = token !== '' && hash(token) === r.tokenHash;
  if (!owns) {
    const member = req.auth ? await getMember(clubId, req.auth.uid) : null;
    if (!member || !canManageTeam(member, r.teamId)) throw new HttpsError('permission-denied', 'Du kan bare fjerne ditt eget innlegg. Kontakt laglederen.');
  }
  await ref.delete();
  return { ok: true };
});
