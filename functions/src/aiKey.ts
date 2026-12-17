// Klubbens egen AI-nøkkel (Claude, ChatGPT eller Gemini) for AI-forslag ved fordeling av treningstider.
// Nøkkelen lagres i clubSecrets/{clubId}, som reglene stenger for alle klienter. Bare funksjonene leser den.
// aiSettings/{clubId} har bare leverandør, modell og de siste tegnene, og kan leses av baneansvarlig.
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, REGION, requireAdmin, requireAuth, requireString, writeLog } from './core';
import { AI_PROVIDER_SHORT, aiKeyHint, isAiProvider, validAiKey, validModelName, type AiProvider, type AiSettings, type Billing } from './shared/subscription';

const secretRef = (clubId: string) => db.doc(`clubSecrets/${clubId}`);
const billingRef = (clubId: string) => db.doc(`billing/${clubId}`);
const settingsRef = (clubId: string) => db.doc(`aiSettings/${clubId}`);

/** Baneansvarlig legger inn eller fjerner klubbens nøkkel. Nøkkelen sendes aldri tilbake. */
export const setClubAiKey = onCall<{ clubId: string; provider?: string; key?: string | null; model?: string | null }>({ region: REGION }, async (req) => {
  const me = requireAuth(req);
  const clubId = requireString(req.data.clubId, 'klubb');
  await requireAdmin(clubId, me.uid);
  const key = typeof req.data.key === 'string' ? req.data.key.trim() : '';
  if (!key) {
    await secretRef(clubId).delete();
    await settingsRef(clubId).delete();
    await writeLog(clubId, { action: 'ai-key', by: me.uid, text: 'Fjernet klubbens AI-nøkkel' });
    return { hint: null };
  }
  const provider: AiProvider = isAiProvider(req.data.provider) ? req.data.provider : 'anthropic';
  const start = { anthropic: '«sk-ant-»', openai: '«sk-»', gemini: '«AIza»' }[provider];
  if (!validAiKey(key, provider)) throw new HttpsError('invalid-argument', `Det ser ikke ut som en nøkkel fra ${AI_PROVIDER_SHORT[provider]}. Den starter med ${start}. Kopier hele nøkkelen.`);
  const model = typeof req.data.model === 'string' && req.data.model.trim() ? req.data.model.trim() : null;
  if (model && !validModelName(model)) throw new HttpsError('invalid-argument', 'Modellnavnet kan bare ha bokstaver, tall, punktum og bindestrek. La feltet stå tomt for standard.');
  const hint = aiKeyHint(key);
  await secretRef(clubId).set({ provider, key, model, updatedAt: Date.now(), updatedBy: me.uid });
  const settings: AiSettings = { provider, keyHint: hint, model, updatedAt: Date.now() };
  await settingsRef(clubId).set(settings);
  await writeLog(clubId, { action: 'ai-key', by: me.uid, text: `La inn klubbens AI-nøkkel for ${AI_PROVIDER_SHORT[provider]} (${hint})` });
  return { hint };
});

/**
 * Nøkkelen som skal brukes for klubben: klubbens egen, ellers Lagtids bare hvis driftssiden har tillatt det.
 * own forteller om det er klubbens egen (for feilmeldinger).
 */
export interface PlanningAi { provider: AiProvider; key: string; model: string | null; own: boolean }

export async function planningKey(clubId: string): Promise<PlanningAi | null> {
  const [secret, billing] = await Promise.all([secretRef(clubId).get(), billingRef(clubId).get()]);
  const own = secret.get('key');
  if (typeof own === 'string' && own) {
    const provider = secret.get('provider');
    return { provider: isAiProvider(provider) ? provider : 'anthropic', key: own, model: secret.get('model') ?? null, own: true };
  }
  const b = billing.data() as Billing | undefined;
  if (b?.platformAi && process.env.ANTHROPIC_API_KEY) return { provider: 'anthropic', key: process.env.ANTHROPIC_API_KEY, model: null, own: false };
  return null;
}
