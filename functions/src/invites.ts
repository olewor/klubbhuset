// Sender invitasjon på e-post til en person baneansvarlig har lagt til (første gang eller på nytt).
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, paths, REGION, requireAdmin, requireAuth, requireString } from './core';
import { sendMail } from './notify';
import type { Club, Invite } from './shared/model';
import { INVITE_DAILY_LIMIT, INVITE_RESEND_MINUTES, inviteMail } from './shared/invite';
import { nextUsage } from './shared/platform';
import { osloDay } from './shared/time';
import { track } from './appStats';

export const sendInvite = onCall<{ clubId: string; email: string }>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data?.clubId, 'klubb');
  const email = requireString(req.data?.email, 'e-post').trim().toLowerCase();
  const admin = await requireAdmin(clubId, me.uid);
  const ref = db.doc(`clubs/${clubId}/invites/${email}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke invitasjonen. Personen kan allerede ha logget inn.');
  const inv = snap.data() as Invite & { sentAt?: number };
  if (inv.sentAt && Date.now() - inv.sentAt < INVITE_RESEND_MINUTES * 60000) {
    throw new HttpsError('resource-exhausted', `Invitasjonen ble nettopp sendt. Vent ${INVITE_RESEND_MINUTES} minutter før du sender på nytt.`);
  }
  const usageRef = db.doc(`clubs/${clubId}/meta/inviteUsage`);
  const ok = await db.runTransaction(async (tx) => {
    const next = nextUsage((await tx.get(usageRef)).data(), osloDay(Date.now()), INVITE_DAILY_LIMIT);
    if (next) tx.set(usageRef, next);
    return !!next;
  });
  if (!ok) throw new HttpsError('resource-exhausted', 'Det er sendt mange invitasjoner i dag. Prøv igjen i morgen.');

  const club = (await paths.club(clubId).get()).data() as Club;
  const teamNames = inv.role === 'leader' && inv.teamIds.length
    ? (await Promise.all(inv.teamIds.map((t) => paths.teams(clubId).doc(t).get()))).map((d) => d.get('name') as string).filter(Boolean)
    : [];
  const base = process.env.APP_URL || '';
  const m = inviteMail({ clubName: club.name, name: inv.name, role: inv.role, teamNames, url: base ? `${base}/c/${clubId}` : `/c/${clubId}`, inviter: admin.name });
  const emailed = await sendMail(email, m.subject, m.text);
  if (emailed) { await ref.update({ sentAt: Date.now() }); await track(clubId, 'invitasjon'); }
  return { emailed };
});
