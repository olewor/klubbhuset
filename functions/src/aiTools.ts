// AI-verktøy for baneansvarlig med klubbens egen AI-nøkkel: import av lag og baner, og oppsummering av banebruk.
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { planningKey, type PlanningAi } from './aiKey';
import { AiError, aiErrorMessage, askJson } from './aiProviders';
import { db, paths, REGION, requireAdmin, requireAuth, requireString } from './core';
import {
  AI_IMPORT_MAX_CHARS, AI_TOOLS_DAILY_LIMIT_OWN, AI_TOOLS_DAILY_LIMIT_PLATFORM, IMPORT_SCHEMA, IMPORT_SYSTEM,
  USAGE_SUMMARY_SCHEMA, USAGE_SUMMARY_SYSTEM, cleanFieldImport, cleanTeamImport, cleanUsageSummary, redactPersonal, type ImportKind,
} from './shared/aiTools';
import { nextUsage } from './shared/platform';
import { osloDay } from './shared/time';
import { track } from './appStats';

/** Henter nøkkelen og teller bruken per klubb og dag. */
async function useAi(clubId: string): Promise<PlanningAi> {
  const k = await planningKey(clubId);
  if (!k) throw new HttpsError('failed-precondition', 'Klubben har ikke lagt inn egen AI-nøkkel. Legg den inn under Admin → Innstillinger.');
  const ref = db.doc(`aiUsage/${clubId}`);
  const ok = await db.runTransaction(async (tx) => {
    const next = nextUsage((await tx.get(ref)).data(), osloDay(Date.now()), k.own ? AI_TOOLS_DAILY_LIMIT_OWN : AI_TOOLS_DAILY_LIMIT_PLATFORM);
    if (next) tx.set(ref, next);
    return !!next;
  });
  if (!ok) throw new HttpsError('resource-exhausted', 'Klubben har brukt AI-verktøyene mange ganger i dag. Prøv igjen i morgen.');
  return k;
}

async function ask(k: PlanningAi, system: string, user: string, schema: Record<string, unknown>): Promise<unknown> {
  let text: string;
  try {
    text = await askJson({ provider: k.provider, key: k.key, model: k.model, system, user, schema });
  } catch (e) {
    if (e instanceof AiError) throw new HttpsError(e.kind === 'rate' ? 'resource-exhausted' : e.kind === 'network' || e.kind === 'api' ? 'unavailable' : 'failed-precondition', aiErrorMessage(e, k.provider, k.own));
    throw new HttpsError('unavailable', 'Fikk ikke kontakt med AI. Prøv igjen senere.');
  }
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new HttpsError('internal', 'Klarte ikke å lese svaret fra AI. Prøv igjen.');
  }
}

/**
 * Lim inn tekst fra regneark, e-post eller nettside, og få lag eller baner tilbake som rader.
 * E-post og telefonnumre fjernes før teksten sendes. Ingenting lagres her: baneansvarlig ser over og lagrer selv.
 */
export const aiImport = onCall<{ clubId: string; kind: ImportKind; text: string }>({ region: REGION, timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  await requireAdmin(clubId, me.uid);
  const kind: ImportKind = req.data.kind === 'fields' ? 'fields' : 'teams';
  const raw = typeof req.data.text === 'string' ? req.data.text : '';
  if (!raw.trim()) throw new HttpsError('invalid-argument', 'Lim inn teksten først.');
  if (raw.length > AI_IMPORT_MAX_CHARS) throw new HttpsError('invalid-argument', `Teksten er for lang. Del den opp i biter på under ${AI_IMPORT_MAX_CHARS.toLocaleString('nb-NO')} tegn.`);
  const { text, removed } = redactPersonal(raw);
  const k = await useAi(clubId);
  const col = kind === 'teams' ? paths.club(clubId).collection('teams') : paths.club(clubId).collection('fields');
  const [answer, existing] = await Promise.all([
    ask(k, IMPORT_SYSTEM[kind], `Tekst fra klubben:\n"""\n${text}\n"""`, IMPORT_SCHEMA[kind]),
    col.select('name').get(),
  ]);
  const names = existing.docs.map((d) => String(d.get('name') ?? ''));
  const result = kind === 'teams' ? cleanTeamImport(answer, names) : cleanFieldImport(answer, names);
  await track(clubId, 'ai');
  return { ...result, removed };
});

/** Kort oppsummering av banebruk. Klienten sender bare tall, banenavn og lagnavn (regnet ut fra rapporten). */
export const aiUsageSummary = onCall<{ clubId: string; data: unknown }>({ region: REGION, timeoutSeconds: 300 }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  await requireAdmin(clubId, me.uid);
  const data = JSON.stringify(req.data.data ?? {});
  if (data.length > 60000) throw new HttpsError('invalid-argument', 'For mye data. Velg færre baner eller en kortere periode.');
  const k = await useAi(clubId);
  const answer = await ask(k, USAGE_SUMMARY_SYSTEM, `Banebruk (JSON):\n${data}`, USAGE_SUMMARY_SCHEMA);
  await track(clubId, 'ai');
  return cleanUsageSummary(answer);
});
