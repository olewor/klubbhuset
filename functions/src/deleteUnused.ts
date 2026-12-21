// Sletting av baner og lag som aldri er brukt (f.eks. lagt inn ved en feil).
// Er de brukt, må de deaktiveres i stedet, så gamle bookinger, rapporter og spillerlister henger sammen.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { db, paths, REGION, requireAdmin, requireAuth, requireString, writeLog } from './core';

async function used(q: FirebaseFirestore.Query): Promise<boolean> {
  return !(await q.limit(1).select().get()).empty;
}

export const deleteUnused = onCall({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const d = (req.data ?? {}) as Record<string, unknown>;
  const clubId = requireString(d.clubId, 'klubb');
  const id = requireString(d.id, 'id');
  const kind = d.kind === 'field' || d.kind === 'team' ? d.kind : null;
  if (!kind) throw new HttpsError('invalid-argument', 'Ugyldig type.');
  const admin = await requireAdmin(clubId, me.uid);
  const c = `clubs/${clubId}`;

  if (kind === 'field') {
    const ref = paths.field(clubId, id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke banen.');
    const checks: [FirebaseFirestore.Query, string][] = [
      [paths.bookings(clubId).where('fieldId', '==', id), 'bookinger'],
      [paths.closures(clubId).where('fieldId', '==', id), 'stenginger'],
      [db.collection(`${c}/rentalRequests`).where('fieldId', '==', id), 'utleieforespørsler'],
    ];
    for (const [q, what] of checks) {
      if (await used(q)) throw new HttpsError('failed-precondition', `Banen har ${what} og kan ikke slettes. Fjern haken for «Aktiv» i stedet, så skjules den uten at historikken forsvinner.`);
    }
    await ref.delete();
    await writeLog(clubId, { action: 'field', by: me.uid, text: `${admin.name || me.email} slettet banen «${snap.get('name')}».` });
    return { ok: true };
  }

  const ref = paths.team(clubId, id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke laget.');
  const checks: [FirebaseFirestore.Query, string][] = [
    [paths.bookings(clubId).where('teamId', '==', id), 'bookinger'],
    [db.collection(`${c}/players`).where('teamId', '==', id), 'spillere'],
    [db.collection(`${c}/dugnads`).where('teamIds', 'array-contains', id), 'dugnader'],
    [paths.members(clubId).where('teamIds', 'array-contains', id), 'lagledere'],
    [db.collection(`${c}/invites`).where('teamIds', 'array-contains', id), 'invitasjoner'],
    [db.collection(`${c}/keys`).where('teamId', '==', id), 'nøkler'],
  ];
  for (const [q, what] of checks) {
    if (await used(q)) throw new HttpsError('failed-precondition', `Laget har ${what} og kan ikke slettes. Fjern haken for «Aktivt» i stedet, så skjules det uten at historikken forsvinner.`);
  }
  const b = db.batch();
  b.delete(ref);
  b.delete(db.doc(`${c}/teamPages/${id}`));
  b.delete(db.doc(`${c}/teamPagesInternal/${id}`));
  await b.commit();
  await writeLog(clubId, { action: 'team', by: me.uid, text: `${admin.name || me.email} slettet laget «${snap.get('name')}».` });
  return { ok: true };
});
