// Prøvetrening: offentlig skjema (uten innlogging). Forespørselen sendes til lagleder for lagene som passer
// barnets årskull, ellers til baneansvarlig. Lagres med frist for sletting (ryddejobben i dugnads.ts).
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminUids, db, paths, REGION, requireString, requireWritable, teamLeaderUids } from './core';
import { notify, sendMail } from './notify';
import type { Club, Team } from './shared/model';
import { nextUsage } from './shared/platform';
import { matchTrialTeams, parseTrial, TRIAL_DAILY_LIMIT, TRIAL_KEEP_DAYS, type TrialRequest } from './shared/trial';
import { addDays, osloDay } from './shared/time';
import { track } from './appStats';

export const trialRequest = onCall<Record<string, unknown>>({ region: REGION }, async (req) => {
  const d = req.data ?? {};
  const clubId = requireString(d.clubId, 'klubb');
  await requireWritable(clubId);
  // Skjult felt som bare roboter fyller ut.
  if (typeof d.website === 'string' && d.website) return { ok: true, teams: [] };
  const clubSnap = await paths.club(clubId).get();
  const club = clubSnap.data() as Club | undefined;
  if (!club?.trial?.enabled) throw new HttpsError('failed-precondition', 'Klubben tar ikke imot påmelding til prøvetrening her. Ta kontakt med klubben.');
  const today = osloDay(Date.now());
  const { value, errors } = parseTrial(d, Number(today.slice(0, 4)));
  if (!value) throw new HttpsError('invalid-argument', errors.join(' '));

  // Enkel grense mot søppel: høyst TRIAL_DAILY_LIMIT forespørsler per klubb per dag.
  const usageRef = db.doc(`clubs/${clubId}/meta/trialUsage`);
  const ok = await db.runTransaction(async (tx) => {
    const next = nextUsage((await tx.get(usageRef)).data(), today, TRIAL_DAILY_LIMIT);
    if (next) tx.set(usageRef, next);
    return !!next;
  });
  if (!ok) throw new HttpsError('resource-exhausted', 'Det har kommet mange forespørsler i dag. Prøv igjen i morgen, eller ta kontakt med klubben.');

  const teams = await paths.club(clubId).collection('teams').where('active', '==', true).get();
  const list = teams.docs.map((t) => ({ id: t.id, ...(t.data() as Team) }));
  const teamIds = matchTrialTeams(list, value.birthYear, value.gender);
  const leaders = [...new Set(teamIds.length ? (await Promise.all(teamIds.map((t) => teamLeaderUids(clubId, t)))).flat() : [])];
  const doc: TrialRequest = { ...value, teamIds, leaderUids: leaders, status: 'new', deleteAfter: addDays(today, TRIAL_KEEP_DAYS), createdAt: Date.now(), updatedAt: Date.now() };
  await paths.club(clubId).collection('trialRequests').add(doc);

  const to = leaders.length ? leaders : await adminUids(clubId);
  await notify(to, {
    clubId,
    title: `Prøvetrening: ${value.childName} (${value.birthYear})`,
    body: `${value.parentName} vil at ${value.childName} skal prøve å trene. Se kontaktinfo på Min side.`,
    link: `/c/${clubId}/mine`,
    email: true,
  });
  const names = list.filter((t) => teamIds.includes(t.id)).map((t) => t.name);
  if (value.email) {
    await sendMail(value.email, `Prøvetrening i ${club.name}`,
      `Hei ${value.parentName}!\n\nTakk for at ${value.childName} vil prøve å trene med ${club.name}${names.length ? ` (${names.join(', ')})` : ''}. ` +
      `Lagleder tar kontakt med deg.\n\nOpplysningene slettes automatisk etter ${TRIAL_KEEP_DAYS} dager.\n\nHilsen ${club.name}\n`);
  }
  await track(clubId, 'provetrening');
  return { ok: true, teams: names };
});
