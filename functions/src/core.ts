// Felles oppsett og hjelpefunksjoner for alle Cloud Functions.

import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Firestore, DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import type { Booking, Club, Field, Member, Team } from './shared/model';
import { slotIds } from './shared/slots';

if (getApps().length === 0) initializeApp();

export const db: Firestore = getFirestore();

export const REGION = 'europe-west1';

export const paths = {
  club: (c: string) => db.doc(`clubs/${c}`),
  field: (c: string, f: string) => db.doc(`clubs/${c}/fields/${f}`),
  fields: (c: string) => db.collection(`clubs/${c}/fields`),
  team: (c: string, t: string) => db.doc(`clubs/${c}/teams/${t}`),
  teams: (c: string) => db.collection(`clubs/${c}/teams`),
  member: (c: string, u: string) => db.doc(`clubs/${c}/members/${u}`),
  members: (c: string) => db.collection(`clubs/${c}/members`),
  booking: (c: string, b: string) => db.doc(`clubs/${c}/bookings/${b}`),
  bookings: (c: string) => db.collection(`clubs/${c}/bookings`),
  slot: (c: string, s: string) => db.doc(`clubs/${c}/slots/${s}`),
  closures: (c: string) => db.collection(`clubs/${c}/closures`),
  log: (c: string) => db.collection(`clubs/${c}/log`),
  sync: (c: string) => db.doc(`clubs/${c}/meta/sync`),
  user: (u: string) => db.doc(`users/${u}`),
};

export function requireAuth(req: CallableRequest<unknown>): { uid: string; email: string | null; name: string } {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Du må logge inn.');
  const t = req.auth.token;
  return { uid: req.auth.uid, email: (t.email as string | undefined) ?? null, name: (t.name as string | undefined) ?? '' };
}

export function requireString(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.trim() === '' || v.length > 200) {
    throw new HttpsError('invalid-argument', `Mangler eller ugyldig: ${name}`);
  }
  return v.trim();
}

export async function getMember(clubId: string, uid: string): Promise<Member | null> {
  const snap = await paths.member(clubId, uid).get();
  return snap.exists ? (snap.data() as Member) : null;
}

/** Stopper endringer når klubben har sagt opp og perioden er ute (bare lesetilgang). */
export async function requireWritable(clubId: string): Promise<void> {
  const club = await paths.club(clubId).get();
  if (club.get('readOnly') === true) {
    throw new HttpsError('failed-precondition', 'Klubben har sagt opp Lagtid, og perioden er ute. Dere kan se alt, men ikke gjøre endringer. Kontakt support for å starte igjen.');
  }
}

export async function requireMember(clubId: string, uid: string, opts?: { allowReadOnly?: boolean }): Promise<Member> {
  const [m] = await Promise.all([getMember(clubId, uid), opts?.allowReadOnly ? Promise.resolve() : requireWritable(clubId)]);
  if (!m) throw new HttpsError('permission-denied', 'Du har ikke tilgang til denne klubben.');
  return m;
}

export async function requireAdmin(clubId: string, uid: string, opts?: { allowReadOnly?: boolean }): Promise<Member> {
  const m = await requireMember(clubId, uid, opts);
  if (m.role !== 'admin') throw new HttpsError('permission-denied', 'Bare baneansvarlig kan gjøre dette.');
  return m;
}

export function canManageTeam(m: Member, teamId: string | null): boolean {
  return m.role === 'admin' || (!!teamId && m.teamIds.includes(teamId));
}

export async function getClub(clubId: string): Promise<Club> {
  const snap = await paths.club(clubId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke klubben.');
  return snap.data() as Club;
}

export async function getField(clubId: string, fieldId: string): Promise<Field> {
  const snap = await paths.field(clubId, fieldId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke banen.');
  return snap.data() as Field;
}

export async function getTeam(clubId: string, teamId: string): Promise<Team> {
  const snap = await paths.team(clubId, teamId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke laget.');
  return snap.data() as Team;
}

export function bookingSlotRefs(clubId: string, b: Pick<Booking, 'fieldId' | 'parts' | 'start' | 'end'>): DocumentReference[] {
  return slotIds(b.fieldId, b.parts, b.start, b.end).map((id) => paths.slot(clubId, id));
}

export async function writeLog(clubId: string, entry: { action: string; by: string | null; bookingId?: string; text: string }) {
  await paths.log(clubId).add({ ...entry, at: Date.now() });
}

/** Brukere som skal varsles om et lag: lagledere for laget (og eventuelt admins). */
export async function teamLeaderUids(clubId: string, teamId: string | null): Promise<string[]> {
  if (!teamId) return [];
  const snap = await paths.members(clubId).where('teamIds', 'array-contains', teamId).get();
  return snap.docs.map((d) => d.id);
}

export async function adminUids(clubId: string): Promise<string[]> {
  const snap = await paths.members(clubId).where('role', '==', 'admin').get();
  return snap.docs.map((d) => d.id);
}
