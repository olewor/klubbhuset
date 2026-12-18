// Klubbens forslagskasse: åpent skjema (med eller uten innlogging). Forslaget går til baneansvarlig.
// Slettes etter ett år av ryddejobben i dugnads.ts.
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminUids, db, paths, REGION, requireString, requireWritable } from './core';
import { notify } from './notify';
import type { Club } from './shared/model';
import { nextUsage } from './shared/platform';
import { CLUB_SUGGESTION_DAILY_LIMIT, parseClubSuggestion } from './shared/clubSuggestion';
import { osloDay } from './shared/time';
import { track } from './appStats';

export const clubSuggestion = onCall<Record<string, unknown>>({ region: REGION }, async (req) => {
  const d = req.data ?? {};
  const clubId = requireString(d.clubId, 'klubb');
  await requireWritable(clubId);
  // Skjult felt som bare roboter fyller ut.
  if (typeof d.website === 'string' && d.website) return { ok: true };
  const club = (await paths.club(clubId).get()).data() as Club | undefined;
  if (!club?.suggestionBox?.enabled) throw new HttpsError('failed-precondition', 'Klubben har ikke slått på forslagskassen. Ta kontakt med klubben direkte.');
  const now = Date.now();
  const today = osloDay(now);
  const parsed = parseClubSuggestion(d, today, now);
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.error);

  const usageRef = db.doc(`clubs/${clubId}/meta/suggestionUsage`);
  const ok = await db.runTransaction(async (tx) => {
    const next = nextUsage((await tx.get(usageRef)).data(), today, CLUB_SUGGESTION_DAILY_LIMIT);
    if (next) tx.set(usageRef, next);
    return !!next;
  });
  if (!ok) throw new HttpsError('resource-exhausted', 'Forslagskassen har fått mange forslag i dag. Prøv igjen i morgen.');

  // Innlogget bruker lagres ikke med uid, så et anonymt forslag forblir anonymt.
  await paths.club(clubId).collection('suggestions').add(parsed.value);
  const v = parsed.value;
  await notify(await adminUids(clubId), {
    clubId,
    title: 'Nytt forslag i forslagskassen',
    body: `${v.name || 'Anonym'}: ${v.message.length > 140 ? `${v.message.slice(0, 140)} …` : v.message}`,
    link: `/c/${clubId}/admin?fane=forslag`,
    email: true,
  });
  await track(clubId, 'forslag');
  return { ok: true };
});
