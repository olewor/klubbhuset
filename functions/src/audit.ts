// Endringslogg for det som lagres rett fra appen (baner, lag, dugnader, nøkler, tilganger, spillere).
// Endringer gjort av Cloud Functions logges der de skjer (writeLog), så de hoppes over her.
import { onDocumentWrittenWithAuthContext, type FirestoreAuthEvent } from 'firebase-functions/v2/firestore';
import type { Change, DocumentSnapshot } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { db, paths, REGION } from './core';
import { describeChange, pluralizePlayers, type AuditKind } from './shared/audit';

/** Spillerendringer fra samme person på samme lag innen dette vinduet slås sammen til én linje. */
const MERGE_WINDOW_MS = 10 * 60 * 1000;

async function whoIs(clubId: string, uid: string): Promise<string> {
  const m = (await paths.member(clubId, uid).get()).data();
  return (m?.name as string) || (m?.email as string) || 'En bruker';
}

async function handle(kind: AuditKind, event: FirestoreAuthEvent<Change<DocumentSnapshot> | undefined, { clubId: string; id: string }>) {
  // Bare endringer gjort av innloggede brukere. Cloud Functions (service account) logger selv.
  if (event.authType === 'service_account' || event.authType === 'system' || !event.authId) return;
  const { clubId } = event.params;
  const before = event.data?.before.exists ? (event.data.before.data() ?? null) : null;
  const after = event.data?.after.exists ? (event.data.after.data() ?? null) : null;
  const uid = event.authId;
  try {
    const ctx: { who: string; fieldName?: string; teamName?: string } = { who: await whoIs(clubId, uid) };
    const doc = after ?? before;
    if (kind === 'closures' && typeof doc?.fieldId === 'string') {
      ctx.fieldName = ((await paths.field(clubId, doc.fieldId).get()).data()?.name as string) || undefined;
    }
    if (kind === 'players' && typeof doc?.teamId === 'string') {
      ctx.teamName = ((await paths.team(clubId, doc.teamId).get()).data()?.name as string) || undefined;
    }
    const entry = describeChange(kind, before, after, ctx);
    if (!entry) return;
    if (kind !== 'players') {
      await paths.log(clubId).add({ ...entry, by: uid, at: Date.now() });
      return;
    }
    // Samme handling fra samme person på samme lag innen vinduet: tell opp i stedet for ny linje.
    const bucket = Math.floor(Date.now() / MERGE_WINDOW_MS);
    const ref = paths.log(clubId).doc(`p-${uid}-${doc?.teamId ?? ''}-${entry.action}-${bucket}`);
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      const count = ((cur.data()?.count as number) ?? 0) + 1;
      tx.set(ref, { action: entry.action, by: uid, at: cur.exists ? cur.get('at') : Date.now(), count, text: pluralizePlayers(entry.text, count) });
    });
  } catch (e) {
    logger.error('Kunne ikke skrive til endringsloggen', e);
  }
}

const trigger = (kind: AuditKind) =>
  onDocumentWrittenWithAuthContext({ document: `clubs/{clubId}/${kind}/{id}`, region: REGION }, (event) => handle(kind, event));

export const auditFields = trigger('fields');
export const auditTeams = trigger('teams');
export const auditDugnads = trigger('dugnads');
export const auditKeys = trigger('keys');
export const auditMembers = trigger('members');
export const auditInvites = trigger('invites');
export const auditClosures = trigger('closures');
export const auditPlayers = trigger('players');
