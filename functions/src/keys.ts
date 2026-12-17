// Påminnelse om å levere tilbake nøkler, f.eks. ved sesongslutt. Startes av baneansvarlig (ingen planlagt jobb).
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, REGION, requireAdmin, requireAuth, requireString, writeLog } from './core';
import { notify } from './notify';
import type { ClubKey } from './shared/keys';
import { formatDayLong, osloDay } from './shared/time';

export const remindKeys = onCall<{ clubId: string; onlyOverdue?: boolean }>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  await requireAdmin(clubId, me.uid);
  const snap = await db.collection(`clubs/${clubId}/keys`).where('returnedDay', '==', null).get();
  const today = osloDay(Date.now());
  const byUser = new Map<string, ClubKey[]>();
  let withoutUser = 0;
  for (const d of snap.docs) {
    const k = d.data() as ClubKey;
    if (req.data.onlyOverdue && !(k.dueDay && k.dueDay < today)) continue;
    if (!k.holderUid) { withoutUser++; continue; }
    byUser.set(k.holderUid, [...(byUser.get(k.holderUid) ?? []), k]);
  }
  if (byUser.size === 0 && withoutUser === 0) throw new HttpsError('failed-precondition', 'Ingen nøkler er ute.');
  for (const [uid, keys] of byUser) {
    const list = keys.map((k) => `${k.label}${k.code ? ` (nr. ${k.code})` : ''}${k.dueDay ? `, frist ${formatDayLong(k.dueDay)}` : ''}`).join('; ');
    await notify([uid], { clubId, title: keys.length > 1 ? 'Husk å levere nøklene' : 'Husk å levere nøkkelen', body: `Du har ${list}. Lever til baneansvarlig.`, link: `/c/${clubId}/mine`, email: true });
  }
  await writeLog(clubId, { action: 'keys-reminder', by: me.uid, text: `Påminnelse om nøkler sendt til ${byUser.size} personer` });
  return { notified: byUser.size, withoutUser };
});
