import { Groq } from 'groq-sdk';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';

dotenv.config();

// The key may be missing on a new install. Leads must still work then, so the
// server starts and only the AI calls fail, with a clear message from Groq.
// Retries are done below, so a daily limit moves on to the next model at once.
const client = new Groq({ apiKey: process.env.GROQ_API_KEY || 'missing', maxRetries: 0 });
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
/** Longest wait for a per-minute limit before the next model is tried instead. */
const SHORT_WAIT_MS = 30_000;
export const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

/**
 * Models tried in turn when one has used up its limit. On Groq each model has
 * its own allowance, so the free plan goes several times further this way.
 */
export const GROQ_MODELS = [
  GROQ_MODEL,
  ...String(process.env.GROQ_FALLBACK_MODELS ?? 'llama-3.3-70b-versatile,openai/gpt-oss-20b,llama-3.1-8b-instant')
    .split(',').map((m) => m.trim()).filter(Boolean),
].filter((m, i, all) => all.indexOf(m) === i);

const OPENROUTER_PREFIX = 'openrouter:';
const hasKey = (name: string) => {
  const v = (process.env[name] || '').trim();
  return Boolean(v) && !/^your[_-]/i.test(v);
};

/**
 * OpenRouter models, used after the Groq models when OPENROUTER_API_KEY is set.
 * "openrouter/free" picks any free model; free use is limited per OpenRouter
 * account (all free models together), not per model.
 */
export const OPENROUTER_MODELS = hasKey('OPENROUTER_API_KEY')
  ? String(process.env.OPENROUTER_MODELS || 'openrouter/free').split(',').map((m) => m.trim()).filter(Boolean).map((m) => OPENROUTER_PREFIX + m)
  : [];

/** Every model the app may use, in order. Groq is left out when it has no key. */
export const AI_MODELS = [...(hasKey('GROQ_API_KEY') || OPENROUTER_MODELS.length === 0 ? GROQ_MODELS : []), ...OPENROUTER_MODELS];

/** Model → when its limit resets (ms). */
const exhausted = new Map<string, number>();

/** Forgets used-up limits (tests). */
export function resetAiLimits() {
  exhausted.clear();
  refused.clear();
}

/** Thrown when every model has used up its limit. Steps stop instead of failing lead after lead. */
export class AiLimitError extends Error {
  status = 429;
  constructor(public resetAt: number) {
    super(`AI_LIMIT_REACHED until ${new Date(resetAt).toISOString()}`);
  }
}

/** Thrown when the Groq account may not use any of the models. */
export class AiModelsError extends Error {
  status = 403;
  constructor() {
    super('AI_MODELS_REFUSED');
  }
}

/** "Please try again in 1h2m3.5s" → milliseconds. */
export function retryAfterMs(text: string): number | null {
  const m = /try again in\s+((?:\d+(?:\.\d+)?[hms]\s*)+)/i.exec(text);
  if (!m) return null;
  let ms = 0;
  for (const [, n, unit] of m[1]!.matchAll(/(\d+(?:\.\d+)?)([hms])/g)) ms += Number(n) * (unit === 'h' ? 3_600_000 : unit === 'm' ? 60_000 : 1000);
  return Math.ceil(ms);
}

/** The account may not use this model (switched off for the organisation, not on its plan, or retired). */
function isModelAccessError(err: any): boolean {
  const status = Number(err?.status) || 0;
  const text = String(err?.message || '');
  return (status === 404 || status === 403 || status === 400) && /model|not have access|permission|decommission|blocked/i.test(text) && !/invalid.api.key/i.test(text);
}

/** Models this account may not use, with the reason Groq gave. Skipped for 6 hours. */
const refused = new Map<string, { until: number; reason: string }>();

/** Models that can be used right now, for the setup check and messages. */
export function aiModelStatus() {
  const now = Date.now();
  return AI_MODELS.map((model) => ({
    model,
    refused: (refused.get(model)?.until || 0) > now ? refused.get(model)!.reason : null,
    limitedUntil: (exhausted.get(model) || 0) > now ? exhausted.get(model)! : null,
  }));
}

function isLimitError(err: any): boolean {
  return err?.status === 429 || /rate.?limit/i.test(String(err?.message || ''));
}

/** When the first model is usable again, if all are used up right now. */
export function aiLimitResetAt(): number | null {
  const now = Date.now();
  const usable = AI_MODELS.filter((m) => (refused.get(m)?.until || 0) <= now);
  if (usable.length === 0) return null;
  const waits = usable.map((m) => exhausted.get(m) || 0);
  return waits.every((t) => t > now) ? Math.min(...waits) : null;
}

type CreateParams = Parameters<typeof client.chat.completions.create>[0];

/** Groq chat with fallback: a model whose daily (or long) limit is reached is skipped until it resets. */
/** One OpenRouter request. Errors carry status and headers like the Groq client's. */
async function openRouterCreate(params: any, model: string): Promise<any> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(120_000),
    headers: {
      Authorization: `Bearer ${(process.env.OPENROUTER_API_KEY || '').trim()}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.FRONTEND_URL?.split(',')[0]?.trim() || 'https://thedevscales.online',
      'X-Title': 'The Dev Scales outreach desk',
    },
    body: JSON.stringify({ ...params, model, stream: false }),
  });
  const data: any = await res.json().catch(() => null);
  if (res.ok && data?.choices?.length) return data;
  const message = String(data?.error?.message || data?.error || `OpenRouter answered ${res.status}`);
  const resetHeader = Number(res.headers.get('x-ratelimit-reset'));
  const headers: Record<string, string> = {};
  if (resetHeader > Date.now()) headers['retry-after'] = String(Math.ceil((resetHeader - Date.now()) / 1000));
  else if (res.status === 429 && /per.?day/i.test(message)) {
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    headers['retry-after'] = String(Math.ceil((midnight.getTime() - Date.now()) / 1000));
  }
  throw Object.assign(new Error(message), { status: res.ok ? 502 : res.status, headers });
}

async function createWithFallback(params: CreateParams): Promise<any> {
  const asked = String((params as any).model || GROQ_MODEL);
  const order = AI_MODELS.includes(asked) ? [asked, ...AI_MODELS.filter((m) => m !== asked)] : AI_MODELS;
  let lastError: unknown;
  for (const model of order) {
    if ((exhausted.get(model) || 0) > Date.now() || (refused.get(model)?.until || 0) > Date.now()) continue;
    for (let attempt = 1; ; attempt++) {
      try {
        return model.startsWith(OPENROUTER_PREFIX)
          ? await openRouterCreate(params, model.slice(OPENROUTER_PREFIX.length))
          : await client.chat.completions.create({ ...(params as any), model, stream: false });
      } catch (err: any) {
        lastError = err;
        const status = Number(err?.status) || 0;
        if (isLimitError(err)) {
          const header = err?.headers?.get?.('retry-after') ?? err?.headers?.['retry-after'];
          const wait = retryAfterMs(String(err?.message || '')) ?? (Number(header) * 1000 || 0);
          // A per-minute limit: wait it out on the same model.
          if (wait && wait <= SHORT_WAIT_MS && attempt <= 3) {
            await sleep(wait + 250);
            continue;
          }
          const until = Math.max(wait || 10 * 60_000, 60_000);
          exhausted.set(model, Date.now() + until);
          logger.warn(`[AI] ${model} reached its limit, available again in ${waitText(until)}. Trying the next model.`);
          break;
        }
        if (isModelAccessError(err)) {
          refused.set(model, { until: Date.now() + 6 * 3_600_000, reason: String(err?.message || '').slice(0, 200) });
          logger.warn(`[AI] ${model} can't be used with this account (${String(err?.message).slice(0, 160)}). Trying the next model.`);
          break;
        }
        // Groq busy or the connection dropped: try again shortly.
        if ((status >= 500 || !status) && !/invalid|unauthor/i.test(String(err?.message)) && attempt <= 3) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw err;
      }
    }
  }
  const resetAt = aiLimitResetAt();
  if (resetAt) throw new AiLimitError(resetAt);
  if (AI_MODELS.every((m) => (refused.get(m)?.until || 0) > Date.now())) throw new AiModelsError();
  throw lastError;
}

/** Same shape as the Groq client, used by every AI call in the app. */
export const groq = { chat: { completions: { create: createWithFallback } } };

/** "about 1 hour 20 minutes" */
export function waitText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `about ${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minutes` : ''}`;
}

export const aiLimitMessage = (resetAt: number) =>
  `The AI's free limit at ${OPENROUTER_MODELS.length ? 'Groq and OpenRouter' : 'Groq'} is used up. It is available again in ${waitText(resetAt - Date.now())}. ` +
  'Nothing is lost: press the step again then. To avoid the limit, add billing to your Groq account (Developer plan, a few cents per 100 leads)' +
  (OPENROUTER_MODELS.length ? ', or buy $10 of OpenRouter credit once to raise its free limit to 1,000 requests a day.' : '.');

export const AI_KEY_INVALID_MESSAGE =
  'The AI key on the server was rejected by Groq (it is wrong, expired or was revoked). Create a new key at console.groq.com/keys, put it in GROQ_API_KEY on the backend server, and redeploy.';

/** Turns raw Groq errors into a sentence a person can act on. */
export function explainAiError(err: unknown): string {
  const e = err as { status?: number; message?: string; error?: { code?: string } };
  const text = String(e?.message || err || '');
  if (e?.status === 401 || /invalid_api_key|Invalid API Key/i.test(text)) return AI_KEY_INVALID_MESSAGE;
  if (err instanceof AiLimitError) return aiLimitMessage(err.resetAt);
  if (e?.status === 429 || /rate limit|rate_limit/i.test(text)) return 'The AI service is busy (rate limit reached). Wait a few minutes and try again.';
  if (err instanceof AiModelsError) {
    return `Your AI accounts can't use any of the models (${AI_MODELS.join(', ')}). In console.groq.com, open Settings, then Limits or Projects, and allow these models, or set GROQ_MODEL on the backend server to one your account can use.`;
  }
  if ((e?.status === 404 || e?.status === 403) && /model/i.test(text)) {
    const named = /`([^`]+)`/.exec(text)?.[1] || 'the chosen model';
    return `Your Groq account can't use the AI model "${named}". Allow it in console.groq.com, or set GROQ_MODEL on the backend server to another model.`;
  }
  return text;
}

let keyCheck: { at: number; status: 'ok' | 'invalid' | 'missing' | 'unknown' } | null = null;

/** Asks Groq whether the key works. Cached for 10 minutes. */
export async function aiKeyStatus(): Promise<'ok' | 'invalid' | 'missing' | 'unknown'> {
  const key = (process.env.GROQ_API_KEY || '').trim();
  if (!key || key === 'your_groq_api_key_here') return OPENROUTER_MODELS.length ? openRouterKeyStatus() : 'missing';
  if (keyCheck && Date.now() - keyCheck.at < 10 * 60_000) return keyCheck.status;
  let status: 'ok' | 'invalid' | 'unknown' = 'unknown';
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    status = res.ok ? 'ok' : res.status === 401 || res.status === 403 ? 'invalid' : 'unknown';
  } catch {
    status = 'unknown';
  }
  // A rejected Groq key is fine while OpenRouter works.
  if (status === 'invalid' && OPENROUTER_MODELS.length && (await openRouterKeyStatus()) === 'ok') status = 'ok';
  keyCheck = { at: Date.now(), status };
  return status;
}

async function openRouterKeyStatus(): Promise<'ok' | 'invalid' | 'unknown'> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/key', {
      headers: { Authorization: `Bearer ${(process.env.OPENROUTER_API_KEY || '').trim()}` },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? 'ok' : res.status === 401 || res.status === 403 ? 'invalid' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Generates raw text completions from Groq for generic prompts (e.g. reply monitoring)
 */
export async function generateAIResponse(prompt: string): Promise<string> {
  try {
    const response = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: GROQ_MODEL,
      temperature: 0.7,
    });
    return response.choices[0]?.message?.content || '';
  } catch (err: any) {
    logger.error('Groq AI Response generation failed:', err.message);
    return '';
  }
}
