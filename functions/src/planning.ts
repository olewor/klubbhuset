// Treningsønsker: utsending til lagene og (valgfritt) forslag til fordeling fra Claude.
import Anthropic from '@anthropic-ai/sdk';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, getClub, paths, REGION, requireAdmin, requireAuth, requireString, teamLeaderUids, writeLog } from './core';
import { notify } from './notify';
import { partsNeeded, slotsOverlap, type FieldInfo } from './shared/allocation';
import type { Field, PlanSlot, Team, TrainingRound, TrainingWish } from './shared/model';
import { formatDayShort, WEEKDAY_NAMES } from './shared/time';

const roundRef = (c: string, r: string) => db.doc(`clubs/${c}/trainingRounds/${r}`);
const wishesCol = (c: string) => db.collection(`clubs/${c}/trainingWishes`);

async function getRound(clubId: string, roundId: string): Promise<TrainingRound> {
  const snap = await roundRef(clubId, roundId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Fant ikke runden med treningsønsker.');
  return snap.data() as TrainingRound;
}

/** Sender varsel (og e-post) til lagledere om at de kan sende ønsker. */
export const notifyTrainingRound = onCall<{ clubId: string; roundId: string; onlyMissing?: boolean }>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  const roundId = requireString(req.data.roundId, 'runde');
  await requireAdmin(clubId, me.uid);
  const [club, round] = await Promise.all([getClub(clubId), getRound(clubId, roundId)]);
  if (round.status !== 'open') throw new HttpsError('failed-precondition', 'Runden er lukket. Åpne den igjen før du sender ut.');

  let teamIds = round.teamIds;
  if (req.data.onlyMissing) {
    const snap = await wishesCol(clubId).where('roundId', '==', roundId).get();
    const done = new Set(snap.docs.map((d) => (d.data() as TrainingWish).teamId));
    teamIds = teamIds.filter((t) => !done.has(t));
  }
  const uids = new Set<string>();
  const withoutLeader: string[] = [];
  for (const t of teamIds) {
    const list = await teamLeaderUids(clubId, t);
    if (list.length === 0) withoutLeader.push(t);
    list.forEach((u) => uids.add(u));
  }
  const reminder = !!req.data.onlyMissing;
  await notify([...uids], {
    clubId,
    title: reminder ? `Påminnelse: ${round.title}` : `Send treningsønsker: ${round.title}`,
    body: `${club.name} fordeler treningstider for perioden ${formatDayShort(round.from)}–${formatDayShort(round.to)}. `
      + `Send lagets ønsker innen ${formatDayShort(round.deadline)}.`,
    link: `/c/${clubId}/onsker/${roundId}`,
    email: true,
  });
  await roundRef(clubId, roundId).update({ sentAt: Date.now(), updatedAt: Date.now() });
  await writeLog(clubId, { action: 'wishes-sent', by: me.uid, text: `${reminder ? 'Påminnelse' : 'Utsending'} «${round.title}» til ${uids.size} lagledere.` });
  return { recipients: uids.size, teams: teamIds.length, withoutLeader };
});

// ---------------------------------------------------------------------------
// Forslag fra Claude. Sender bare lagnavn, banenavn og ønskede tider – ingen personopplysninger.

const MODEL = 'claude-opus-5-5';

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['explanation', 'teams'],
  properties: {
    explanation: { type: 'string', description: 'Kort forklaring på norsk (bokmål) av valgene, maks 6 setninger.' },
    teams: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['teamId', 'slots'],
        properties: {
          teamId: { type: 'string' },
          slots: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['weekday', 'start', 'end', 'fieldId', 'parts', 'priority'],
              properties: {
                weekday: { type: 'integer', description: '0 = mandag … 6 = søndag' },
                start: { type: 'string', description: 'HH:MM' },
                end: { type: 'string', description: 'HH:MM' },
                fieldId: { type: 'string' },
                parts: { type: 'array', items: { type: 'integer' }, description: 'Banedeler (indekser) som brukes' },
                priority: { type: 'integer', description: 'Hvilken prioritet tiden kommer fra (1, 2, 3 …), 0 hvis ingen' },
              },
            },
          },
        },
      },
    },
  },
} as const;

interface AiPlan { explanation: string; teams: { teamId: string; slots: PlanSlot[] }[] }

const SYSTEM = `Du hjelper en idrettsklubb med å fordele faste ukentlige treningstider på klubbens baner.
Hvert lag har sendt ønsker: antall økter per uke og flere alternativer i prioritert rekkefølge (1. prioritet er best).
Hvert alternativ er et sett tider (ukedag, klokkeslett, bane og hvor stor del av banen).
Regler som MÅ holdes:
- To tider på samme bane, samme ukedag og overlappende klokkeslett kan ikke bruke samme banedel.
- Bruk bare baner og lag som finnes i dataene. Banedeler er indekser fra 0 til (antall deler − 1).
- En tid med andel «1/2» bruker halvparten av delene i en sammenhengende blokk (f.eks. [0,1] eller [2,3] for 4 deler, [0] eller [1] for 2 deler); «1/4» bruker én del; «hel» bruker alle.
- Et lag skal ikke ha mer enn én økt per dag og ikke flere økter enn det har bedt om.
Mål, i denne rekkefølgen: alle lag får så mange økter som de ba om; flest mulig får 1. prioritet; ellers så høy prioritet som mulig; fordel skuffelsene rettferdig mellom lagene.
Du kan flytte et lag til en annen ledig del av samme bane, men ikke til tider laget ikke har ønsket.`;

export const suggestTrainingPlanAI = onCall<{ clubId: string; roundId: string }>({ region: REGION, timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  const roundId = requireString(req.data.roundId, 'runde');
  await requireAdmin(clubId, me.uid);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new HttpsError('failed-precondition', 'AI-forslag er ikke satt opp for denne installasjonen. Bruk «Lag forslag» i stedet.');

  const round = await getRound(clubId, roundId);
  const [wishSnap, fieldSnaps, teamSnaps] = await Promise.all([
    wishesCol(clubId).where('roundId', '==', roundId).get(),
    Promise.all(round.fieldIds.map((f) => paths.field(clubId, f).get())),
    Promise.all(round.teamIds.map((t) => paths.team(clubId, t).get())),
  ]);
  const wishes = wishSnap.docs.map((d) => d.data() as TrainingWish).filter((w) => round.teamIds.includes(w.teamId) && w.options.length);
  if (wishes.length === 0) throw new HttpsError('failed-precondition', 'Ingen lag har sendt ønsker ennå.');
  const fields = new Map<string, FieldInfo>();
  for (const s of fieldSnaps) if (s.exists) fields.set(s.id, { id: s.id, name: (s.data() as Field).name, parts: (s.data() as Field).parts });
  const teamName = new Map<string, string>();
  for (const s of teamSnaps) if (s.exists) teamName.set(s.id, (s.data() as Team).name);

  const share = (n: number) => (n === 1 ? 'hel' : `1/${n}`);
  const input = {
    baner: [...fields.values()].map((f) => ({ fieldId: f.id, navn: f.name, deler: f.parts })),
    lag: wishes.map((w) => ({
      teamId: w.teamId,
      navn: teamName.get(w.teamId) ?? w.teamId,
      økter: w.sessions,
      prioriteringer: w.options.map((o, i) => ({
        prioritet: i + 1,
        tider: o.slots.map((s) => ({ weekday: s.weekday, dag: WEEKDAY_NAMES[s.weekday], start: s.start, end: s.end, fieldId: s.fieldId, andel: share(s.share) })),
      })),
    })),
  };

  const client = new Anthropic({ apiKey });
  let msg;
  try {
    msg = await client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `Lag et forslag til fordeling. Data (JSON):\n${JSON.stringify(input)}` }],
    }).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'Claude er opptatt akkurat nå. Prøv igjen om et minutt.');
    if (e instanceof Anthropic.AuthenticationError) throw new HttpsError('failed-precondition', 'Nøkkelen til Claude er ugyldig. Sjekk ANTHROPIC_API_KEY.');
    if (e instanceof Anthropic.APIError) throw new HttpsError('unavailable', `Claude svarte med feil (${e.status ?? 'ukjent'}). Prøv igjen senere.`);
    throw new HttpsError('unavailable', 'Fikk ikke kontakt med Claude. Prøv igjen senere.');
  }
  if (msg.stop_reason === 'refusal') throw new HttpsError('failed-precondition', 'Claude ville ikke lage et forslag for disse dataene.');
  if (msg.stop_reason === 'max_tokens') throw new HttpsError('resource-exhausted', 'Svaret fra Claude ble for langt. Prøv med færre lag i runden.');
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  let ai: AiPlan;
  try {
    ai = JSON.parse(text) as AiPlan;
  } catch {
    throw new HttpsError('internal', 'Klarte ikke å lese svaret fra Claude.');
  }

  // Kontroller svaret: bare kjente lag og baner, gyldige deler og ingen dobbeltbooking.
  const plan: Record<string, PlanSlot[]> = {};
  const dropped: string[] = [];
  const wishBy = new Map(wishes.map((w) => [w.teamId, w]));
  for (const t of ai.teams ?? []) {
    const w = wishBy.get(t.teamId);
    if (!w) continue;
    const ok: PlanSlot[] = [];
    const days = new Set<number>();
    for (const s of t.slots ?? []) {
      const f = fields.get(s.fieldId);
      const validParts = f && Array.isArray(s.parts) && s.parts.length > 0 && s.parts.every((p) => Number.isInteger(p) && p >= 0 && p < f.parts);
      const wished = w.options.some((o) => o.slots.some((x) => x.weekday === s.weekday && x.start === s.start && x.end === s.end && x.fieldId === s.fieldId && partsNeeded(f?.parts ?? 1, x.share) === s.parts?.length));
      if (!validParts || !wished || days.has(s.weekday) || ok.length >= w.sessions) { dropped.push(teamName.get(t.teamId) ?? t.teamId); continue; }
      days.add(s.weekday);
      ok.push({ weekday: s.weekday, start: s.start, end: s.end, fieldId: s.fieldId, parts: [...new Set(s.parts)].sort(), ...((s.priority ?? 0) > 0 ? { priority: s.priority } : {}) });
    }
    plan[t.teamId] = ok;
  }
  // Fjern tider som kolliderer (den første beholdes).
  const kept: PlanSlot[] = [];
  for (const [teamId, list] of Object.entries(plan)) {
    plan[teamId] = list.filter((x) => {
      if (kept.some((k) => slotsOverlap(k, x))) { dropped.push(teamName.get(teamId) ?? teamId); return false; }
      kept.push(x);
      return true;
    });
  }
  const note = (ai.explanation ?? '').slice(0, 2000)
    + (dropped.length ? ` (Klubbhuset fjernet ${dropped.length} ugyldig(e) tid(er) fra forslaget: ${[...new Set(dropped)].join(', ')}.)` : '');
  await writeLog(clubId, { action: 'wishes-ai', by: me.uid, text: `Forslag fra Claude for «${round.title}».` });
  return { plan, note };
});
