// Felles grensesnitt mot AI-leverandørene klubben kan bruke (Claude, ChatGPT, Gemini).
// Nye leverandører legges til her uten å endre resten av koden.
import Anthropic from '@anthropic-ai/sdk';
import { AI_DEFAULT_MODEL, AI_PROVIDER_SHORT, type AiProvider } from './shared/subscription';

export type AiErrorKind = 'auth' | 'rate' | 'api' | 'network' | 'refusal' | 'length' | 'empty';

export class AiError extends Error {
  constructor(public kind: AiErrorKind, public status?: number) { super(kind); }
}

export interface JsonRequest {
  provider: AiProvider;
  key: string;
  model?: string | null;
  system: string;
  user: string;
  /** JSON Schema for svaret */
  schema: Record<string, unknown>;
}

const TIMEOUT_MS = 280_000;

/** Ber modellen om et JSON-svar og returnerer teksten. Kaster AiError ved feil. */
export async function askJson(r: JsonRequest): Promise<string> {
  const model = r.model?.trim() || AI_DEFAULT_MODEL[r.provider];
  if (r.provider === 'anthropic') return anthropic(r, model);
  if (r.provider === 'openai') return openai(r, model);
  return gemini(r, model);
}

async function anthropic(r: JsonRequest, model: string): Promise<string> {
  const client = new Anthropic({ apiKey: r.key, timeout: TIMEOUT_MS });
  let msg;
  try {
    msg = await client.beta.messages.stream({
      model,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema', schema: r.schema } },
      system: r.system,
      messages: [{ role: 'user', content: r.user }],
    }).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new AiError('rate', 429);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError('auth', e.status);
    if (e instanceof Anthropic.APIError) throw new AiError('api', e.status);
    throw new AiError('network');
  }
  if (msg.stop_reason === 'refusal') throw new AiError('refusal');
  if (msg.stop_reason === 'max_tokens') throw new AiError('length');
  return msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
}

/** Skjemaet skrives også i meldingen, så svaret blir riktig selv om modellen bare støtter «JSON-modus». */
const withSchema = (r: JsonRequest) => `${r.user}\n\nSvar bare med JSON etter dette skjemaet:\n${JSON.stringify(r.schema)}`;

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; json: any }> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new AiError('network');
  }
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function httpError(status: number, message: string): AiError {
  if (status === 401 || status === 403 || /api key/i.test(message)) return new AiError('auth', status);
  if (status === 429) return new AiError('rate', status);
  return new AiError('api', status);
}

async function openai(r: JsonRequest, model: string): Promise<string> {
  const { status, json } = await post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${r.key}` }, {
    model,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: r.system }, { role: 'user', content: withSchema(r) }],
  });
  if (status !== 200) throw httpError(status, String(json?.error?.message ?? ''));
  const choice = json?.choices?.[0];
  if (choice?.message?.refusal) throw new AiError('refusal');
  if (choice?.finish_reason === 'length') throw new AiError('length');
  const text = choice?.message?.content;
  if (typeof text !== 'string' || !text) throw new AiError('empty');
  return text;
}

async function gemini(r: JsonRequest, model: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const { status, json } = await post(url, { 'x-goog-api-key': r.key }, {
    systemInstruction: { parts: [{ text: r.system }] },
    contents: [{ role: 'user', parts: [{ text: withSchema(r) }] }],
    generationConfig: { responseMimeType: 'application/json' },
  });
  if (status !== 200) throw httpError(status, String(json?.error?.message ?? ''));
  if (json?.promptFeedback?.blockReason) throw new AiError('refusal');
  const cand = json?.candidates?.[0];
  if (cand?.finishReason === 'MAX_TOKENS') throw new AiError('length');
  if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') throw new AiError('refusal');
  const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
  if (!text) throw new AiError('empty');
  return text;
}

/** Feilmelding på norsk til den som trykket på knappen. */
export function aiErrorMessage(e: AiError, provider: AiProvider, own: boolean): string {
  const name = AI_PROVIDER_SHORT[provider];
  switch (e.kind) {
    case 'auth': return own ? `Klubbens nøkkel til ${name} virker ikke. Sjekk nøkkelen og modellen under Admin → Innstillinger.` : `Nøkkelen til ${name} er ugyldig. Kontakt support.`;
    case 'rate': return `${name} er opptatt, eller kvoten på nøkkelen er brukt opp. Prøv igjen om litt, eller sjekk kontoen hos ${name}.`;
    case 'api': return e.status === 404 ? `${name} fant ikke modellen. Sjekk modellnavnet under Admin → Innstillinger.` : `${name} svarte med feil (${e.status ?? 'ukjent'}). Prøv igjen senere.`;
    case 'network': return `Fikk ikke kontakt med ${name}. Prøv igjen senere.`;
    case 'refusal': return `${name} ville ikke lage et forslag for disse dataene.`;
    case 'length': return `Svaret fra ${name} ble for langt. Prøv med færre lag i runden.`;
    default: return `Fikk ikke noe svar fra ${name}. Prøv igjen.`;
  }
}
