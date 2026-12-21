import { Groq } from 'groq-sdk';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';
import { allUserSettings } from './userSettingsStore';

dotenv.config();

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
/** Longest wait for a per-minute limit before moving to the next key/model instead. */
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

export const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || 'openrouter/free';

export const OPENROUTER_MODELS = [
  OPENROUTER_MODEL,
  ...String(process.env.OPENROUTER_FALLBACK_MODELS ?? 'meta-llama/llama-3.3-70b-instruct:free,google/gemma-3-27b-it:free')
    .split(',').map((m) => m.trim()).filter(Boolean),
].filter((m, i, all) => all.indexOf(m) === i);

const PLACEHOLDER_KEYS = new Set([
  'missing',
  'your_groq_api_key_here',
  'your_openrouter_api_key_here',
]);

/** Splits a string or list of API keys (newlines, commas, semicolons, spaces) and deduplicates them. */
export function parseApiKeys(raw: string | string[] | undefined | null): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const key = String(item || '').trim();
    if (!key || PLACEHOLDER_KEYS.has(key.toLowerCase()) || /^your[_-]/i.test(key)) continue;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

function maskKey(key: string): string {
  if (key.length <= 10) return `${key.slice(0, 2)}...${key.slice(-2)}`;
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

/** Keys pasted in the Settings UI (loaded from Supabase on startup or updated via API). */
let uiGroqKeys: string[] = [];
let uiOpenRouterKeys: string[] = [];

function collectEnvKeys(baseNames: string[], numberedPattern: RegExp): string[] {
  const values: string[] = [];
  for (const name of baseNames) {
    if (process.env[name]) values.push(process.env[name]!);
  }
  const numbered = Object.keys(process.env)
    .filter((k) => numberedPattern.test(k) && process.env[k])
    .sort((a, b) => {
      const na = Number(/(\d+)$/.exec(a)?.[1] || 0);
      const nb = Number(/(\d+)$/.exec(b)?.[1] || 0);
      return na - nb || a.localeCompare(b);
    });
  for (const name of numbered) {
    values.push(process.env[name]!);
  }
  return parseApiKeys(values);
}

function getEnvGroqKeys(): string[] {
  return collectEnvKeys(['GROQ_API_KEY', 'GROQ_API_KEYS'], /^GROQ_API_KEY_?\d+$/i);
}

function getEnvOpenRouterKeys(): string[] {
  return collectEnvKeys(
    ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEYS', 'OPEN_API_KEY', 'OPEN_API_KEYS'],
    /^(?:OPENROUTER|OPEN)_API_KEY_?\d+$/i,
  );
}

export function getGroqKeys(): string[] {
  return parseApiKeys([...uiGroqKeys, ...getEnvGroqKeys()]);
}

export function getOpenRouterKeys(): string[] {
  return parseApiKeys([...uiOpenRouterKeys, ...getEnvOpenRouterKeys()]);
}

export function getUiAiKeys(): { groqKeys: string[]; openrouterKeys: string[] } {
  return { groqKeys: [...uiGroqKeys], openrouterKeys: [...uiOpenRouterKeys] };
}

export function hasAnyAiKey(): boolean {
  return getGroqKeys().length > 0 || getOpenRouterKeys().length > 0;
}

/** Updates the in-memory UI key pools and clears cached status for newly added keys. */
export function setUiAiKeys(groqKeys: string[], openrouterKeys: string[]): void {
  uiGroqKeys = parseApiKeys(groqKeys);
  uiOpenRouterKeys = parseApiKeys(openrouterKeys);
  keyCheck = null;
  for (const k of uiGroqKeys) invalidKeys.delete(`groq:${k}`);
  for (const k of uiOpenRouterKeys) invalidKeys.delete(`openrouter:${k}`);
  if (activeGroqIndex >= Math.max(1, getGroqKeys().length)) activeGroqIndex = 0;
  if (activeOpenRouterIndex >= Math.max(1, getOpenRouterKeys().length)) activeOpenRouterIndex = 0;
}

/** Loads any saved AI keys from Supabase user_settings on server startup. */
export async function loadSavedAiKeysFromDb(): Promise<void> {
  try {
    const rows = await allUserSettings();
    const groq: string[] = [];
    const openrouter: string[] = [];
    for (const row of rows) {
      const saved = row.settings?.ai_keys;
      if (saved && typeof saved === 'object') {
        groq.push(...parseApiKeys(saved.groqKeys));
        openrouter.push(...parseApiKeys(saved.openrouterKeys));
      }
    }
    if (groq.length > 0 || openrouter.length > 0) {
      setUiAiKeys(groq, openrouter);
      logger.info(`[AI] Loaded ${uiGroqKeys.length} Groq key(s) and ${uiOpenRouterKeys.length} OpenRouter key(s) from saved settings.`);
    }
  } catch (err: any) {
    logger.warn(`[AI] Could not load saved AI keys from DB: ${err.message}`);
  }
}

/** Cached Groq SDK clients per key. */
const groqClients = new Map<string, Groq>();
function getGroqClient(apiKey: string): Groq {
  let c = groqClients.get(apiKey);
  if (!c) {
    c = new Groq({ apiKey, maxRetries: 0 });
    groqClients.set(apiKey, c);
  }
  return c;
}

/** Round-robin pointers so once a key is used up, subsequent requests start on the next key. */
let activeGroqIndex = 0;
let activeOpenRouterIndex = 0;

/** `${provider}:${key}:${model}` -> when its limit resets (ms). */
const exhausted = new Map<string, number>();
/** `${provider}:${key}` -> reason the key was rejected (401/403/402). */
const invalidKeys = new Map<string, string>();
/** `model` (for Groq) or `openrouter:${model}` -> refused reason until ms. */
const refused = new Map<string, { until: number; reason: string }>();

/** Forgets used-up limits and invalid-key markers (tests or after key updates). */
export function resetAiLimits() {
  exhausted.clear();
  invalidKeys.clear();
  refused.clear();
  activeGroqIndex = 0;
  activeOpenRouterIndex = 0;
  keyCheck = null;
}

/** Thrown when every model/key has used up its limit. Steps stop instead of failing lead after lead. */
export class AiLimitError extends Error {
  status = 429;
  constructor(public resetAt: number) {
    super(`AI_LIMIT_REACHED until ${new Date(resetAt).toISOString()}`);
  }
}

/** Thrown when the account may not use any of the models. */
export class AiModelsError extends Error {
  status = 403;
  constructor() {
    super('AI_MODELS_REFUSED');
  }
}

/** "Please try again in 1h2m3.5s" -> milliseconds. */
export function retryAfterMs(text: string): number | null {
  const m = /try again in\s+((?:\d+(?:\.\d+)?[hms]\s*)+)/i.exec(text);
  if (!m) return null;
  let ms = 0;
  for (const [, n, unit] of m[1]!.matchAll(/(\d+(?:\.\d+)?)([hms])/g)) {
    ms += Number(n) * (unit === 'h' ? 3_600_000 : unit === 'm' ? 60_000 : 1000);
  }
  return Math.ceil(ms);
}

function isInvalidKeyError(err: any): boolean {
  const status = Number(err?.status) || 0;
  const text = String(err?.message || '');
  return (
    status === 401 ||
    status === 402 ||
    /invalid.api.key|invalid_api_key|incorrect api key|unauthorized|insufficient.?credits|key.?revoked|user not found/i.test(text)
  );
}

/** The account may not use this model (switched off for the organisation, not on its plan, or retired). */
function isModelAccessError(err: any): boolean {
  const status = Number(err?.status) || 0;
  const text = String(err?.message || '');
  return (
    (status === 404 || status === 403 || status === 400) &&
    /model|not have access|permission|decommission|blocked|not a valid model/i.test(text) &&
    !isInvalidKeyError(err)
  );
}

function isLimitError(err: any): boolean {
  return err?.status === 429 || /rate.?limit|quota|too many requests/i.test(String(err?.message || ''));
}

/** Models that can be used right now, for the setup check and messages. */
export function aiModelStatus() {
  const now = Date.now();
  const keys = getGroqKeys();
  return GROQ_MODELS.map((model) => {
    const ref = refused.get(model);
    const usableKeys = keys.filter((k) => !invalidKeys.has(`groq:${k}`));
    const waits = usableKeys.map((k) => exhausted.get(`groq:${k}:${model}`) || 0);
    const allLimited = usableKeys.length > 0 && waits.every((t) => t > now);
    return {
      model,
      refused: ref && ref.until > now ? ref.reason : null,
      limitedUntil: allLimited ? Math.min(...waits) : null,
    };
  });
}

/** When the first model/key is usable again, if all are used up right now. */
export function aiLimitResetAt(): number | null {
  const now = Date.now();
  const groqKeys = getGroqKeys().filter((k) => !invalidKeys.has(`groq:${k}`));
  const orKeys = getOpenRouterKeys().filter((k) => !invalidKeys.has(`openrouter:${k}`));

  const groqUsableModels = GROQ_MODELS.filter((m) => (refused.get(m)?.until || 0) <= now);
  const orUsableModels = OPENROUTER_MODELS.filter((m) => (refused.get(`openrouter:${m}`)?.until || 0) <= now);

  const waits: number[] = [];
  for (const m of groqUsableModels) {
    for (const k of groqKeys) {
      waits.push(exhausted.get(`groq:${k}:${m}`) || 0);
    }
  }
  for (const m of orUsableModels) {
    for (const k of orKeys) {
      waits.push(exhausted.get(`openrouter:${k}:${m}`) || 0);
    }
  }

  if (waits.length === 0) return null;
  return waits.every((t) => t > now) ? Math.min(...waits) : null;
}

type CreateParams = Parameters<Groq['chat']['completions']['create']>[0];

function extractRetryWaitMs(err: any): number {
  const header = err?.headers?.get?.('retry-after') ?? err?.headers?.['retry-after'];
  const parsedHeader = Number(header) * 1000;
  return retryAfterMs(String(err?.message || '')) ?? (Number.isFinite(parsedHeader) && parsedHeader > 0 ? parsedHeader : 0);
}

/** Calls OpenRouter's OpenAI-compatible chat completions endpoint. */
async function callOpenRouter(apiKey: string, model: string, params: CreateParams): Promise<any> {
  const body: Record<string, any> = {
    model,
    messages: (params as any).messages,
    stream: false,
  };
  if ((params as any).temperature !== undefined) body.temperature = (params as any).temperature;
  if ((params as any).max_tokens !== undefined) body.max_tokens = (params as any).max_tokens;
  if ((params as any).response_format !== undefined) body.response_format = (params as any).response_format;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': process.env.FRONTEND_URL?.split(',')[0]?.trim() || process.env.BACKEND_URL || 'http://localhost:3000',
    'X-Title': 'AI Automation Agency',
  };

  let res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });

  // Some free OpenRouter models don't support response_format: { type: 'json_object' }
  if (res.status === 400 && body.response_format) {
    const errText = await res.text().catch(() => '');
    if (/response_format|json_object|structured/i.test(errText)) {
      delete body.response_format;
      res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45_000),
      });
    } else {
      const err: any = new Error(errText || `OpenRouter error ${res.status}`);
      err.status = res.status;
      err.headers = res.headers;
      throw err;
    }
  }

  if (!res.ok) {
    const data: any = await res.json().catch(() => ({}));
    const msg = data?.error?.message || data?.message || `OpenRouter HTTP ${res.status}`;
    const err: any = new Error(msg);
    err.status = res.status;
    err.headers = res.headers;
    throw err;
  }

  return await res.json();
}

/**
 * AI chat completion with multi-key rotation and OpenRouter fallback:
 * 1. Tries all configured Groq keys for each Groq model (moving to the next key immediately on limit/invalid).
 * 2. When all Groq keys/models are exhausted or unavailable, moves to OpenRouter keys in turn.
 */
async function createWithFallback(params: CreateParams): Promise<any> {
  const groqKeys = getGroqKeys();
  const openrouterKeys = getOpenRouterKeys();

  // Preserve legacy error behavior when no keys are configured at all
  if (groqKeys.length === 0 && openrouterKeys.length === 0) {
    return await getGroqClient('missing').chat.completions.create({ ...(params as any), stream: false });
  }

  const now = Date.now();
  const asked = String((params as any).model || GROQ_MODEL);
  const groqOrder = [asked, ...GROQ_MODELS.filter((m) => m !== asked)];
  let lastError: unknown;

  // --- Phase 1: Groq keys ---
  if (groqKeys.length > 0) {
    for (const model of groqOrder) {
      if ((refused.get(model)?.until || 0) > now) continue;

      const startIdx = activeGroqIndex % groqKeys.length;
      for (let offset = 0; offset < groqKeys.length; offset++) {
        const idx = (startIdx + offset) % groqKeys.length;
        const key = groqKeys[idx]!;
        if (invalidKeys.has(`groq:${key}`)) continue;
        if ((exhausted.get(`groq:${key}:${model}`) || 0) > Date.now()) continue;

        const client = getGroqClient(key);
        for (let attempt = 1; ; attempt++) {
          try {
            activeGroqIndex = idx;
            return await client.chat.completions.create({ ...(params as any), model, stream: false });
          } catch (err: any) {
            lastError = err;
            const status = Number(err?.status) || 0;

            if (isInvalidKeyError(err)) {
              invalidKeys.set(`groq:${key}`, String(err?.message || 'Invalid API key').slice(0, 160));
              activeGroqIndex = (idx + 1) % groqKeys.length;
              logger.warn(`[AI] Groq key ${maskKey(key)} was rejected (${status || 'auth'}). Moving to next key.`);
              break;
            }

            if (isLimitError(err)) {
              const wait = extractRetryWaitMs(err);
              const otherAvailable = groqKeys.some(
                (other, oIdx) => oIdx !== idx && !invalidKeys.has(`groq:${other}`) && (exhausted.get(`groq:${other}:${model}`) || 0) <= Date.now(),
              );
              // Only wait out a short per-minute limit if there is no other Groq key ready right now
              if (!otherAvailable && wait && wait <= SHORT_WAIT_MS && attempt <= 3) {
                await sleep(wait + 250);
                continue;
              }
              const until = Math.max(wait || 10 * 60_000, 60_000);
              exhausted.set(`groq:${key}:${model}`, Date.now() + until);
              activeGroqIndex = (idx + 1) % groqKeys.length;
              logger.warn(`[AI] Groq key ${maskKey(key)} hit limit on ${model} (resets in ${waitText(until)}). Moving to next key/model.`);
              break;
            }

            if (isModelAccessError(err)) {
              refused.set(model, { until: Date.now() + 6 * 3_600_000, reason: String(err?.message || '').slice(0, 200) });
              logger.warn(`[AI] ${model} can't be used with this Groq account (${String(err?.message).slice(0, 160)}). Trying the next model.`);
              break;
            }

            if ((status >= 500 || !status) && !/invalid|unauthor/i.test(String(err?.message)) && attempt <= 3) {
              await sleep(1000 * 2 ** attempt);
              continue;
            }
            throw err;
          }
        }

        // If the model itself was refused, stop trying other keys for that model
        if ((refused.get(model)?.until || 0) > Date.now()) break;
      }
    }
  }

  // --- Phase 2: OpenRouter keys ---
  if (openrouterKeys.length > 0) {
    if (groqKeys.length > 0) {
      logger.warn('[AI] All Groq keys/models unavailable or rate-limited. Falling back to OpenRouter.');
    }
    for (const orModel of OPENROUTER_MODELS) {
      if ((refused.get(`openrouter:${orModel}`)?.until || 0) > Date.now()) continue;

      const startIdx = activeOpenRouterIndex % openrouterKeys.length;
      for (let offset = 0; offset < openrouterKeys.length; offset++) {
        const idx = (startIdx + offset) % openrouterKeys.length;
        const key = openrouterKeys[idx]!;
        if (invalidKeys.has(`openrouter:${key}`)) continue;
        if ((exhausted.get(`openrouter:${key}:${orModel}`) || 0) > Date.now()) continue;

        for (let attempt = 1; ; attempt++) {
          try {
            activeOpenRouterIndex = idx;
            return await callOpenRouter(key, orModel, params);
          } catch (err: any) {
            lastError = err;
            const status = Number(err?.status) || 0;

            if (isInvalidKeyError(err)) {
              invalidKeys.set(`openrouter:${key}`, String(err?.message || 'Invalid API key').slice(0, 160));
              activeOpenRouterIndex = (idx + 1) % openrouterKeys.length;
              logger.warn(`[AI] OpenRouter key ${maskKey(key)} rejected (${status || 'auth'}). Moving to next key.`);
              break;
            }

            if (isLimitError(err)) {
              const wait = extractRetryWaitMs(err);
              const otherAvailable = openrouterKeys.some(
                (other, oIdx) => oIdx !== idx && !invalidKeys.has(`openrouter:${other}`) && (exhausted.get(`openrouter:${other}:${orModel}`) || 0) <= Date.now(),
              );
              if (!otherAvailable && wait && wait <= SHORT_WAIT_MS && attempt <= 3) {
                await sleep(wait + 250);
                continue;
              }
              const until = Math.max(wait || 10 * 60_000, 60_000);
              exhausted.set(`openrouter:${key}:${orModel}`, Date.now() + until);
              activeOpenRouterIndex = (idx + 1) % openrouterKeys.length;
              logger.warn(`[AI] OpenRouter key ${maskKey(key)} hit limit on ${orModel}. Moving to next key/model.`);
              break;
            }

            if (isModelAccessError(err)) {
              refused.set(`openrouter:${orModel}`, { until: Date.now() + 6 * 3_600_000, reason: String(err?.message || '').slice(0, 200) });
              logger.warn(`[AI] OpenRouter model ${orModel} unavailable (${String(err?.message).slice(0, 160)}). Trying next model.`);
              break;
            }

            if ((status >= 500 || !status) && !/invalid|unauthor/i.test(String(err?.message)) && attempt <= 3) {
              await sleep(1000 * 2 ** attempt);
              continue;
            }
            throw err;
          }
        }

        if ((refused.get(`openrouter:${orModel}`)?.until || 0) > Date.now()) break;
      }
    }
  }

  const resetAt = aiLimitResetAt();
  if (resetAt) throw new AiLimitError(resetAt);
  const allGroqRefused = groqKeys.length === 0 || GROQ_MODELS.every((m) => (refused.get(m)?.until || 0) > Date.now());
  const allOrRefused = openrouterKeys.length === 0 || OPENROUTER_MODELS.every((m) => (refused.get(`openrouter:${m}`)?.until || 0) > Date.now());
  if (allGroqRefused && allOrRefused && (groqKeys.length > 0 || openrouterKeys.length > 0)) {
    throw new AiModelsError();
  }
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
  `The AI's free limit at Groq is used up. It is available again in ${waitText(resetAt - Date.now())}. ` +
  'Nothing is lost: press the step again then. To avoid the limit, paste additional Groq or OpenRouter keys in Settings, or add billing to your account.';

export const AI_KEY_INVALID_MESSAGE =
  'The AI key(s) on the server were rejected (wrong, expired, or out of credits). Add valid Groq or OpenRouter keys in Settings or backend/.env.';

/** Turns raw AI errors into a sentence a person can act on. */
export function explainAiError(err: unknown): string {
  const e = err as { status?: number; message?: string; error?: { code?: string } };
  const text = String(e?.message || err || '');
  if (e?.status === 401 || /invalid_api_key|Invalid API Key/i.test(text)) return AI_KEY_INVALID_MESSAGE;
  if (err instanceof AiLimitError) return aiLimitMessage(err.resetAt);
  if (e?.status === 429 || /rate limit|rate_limit/i.test(text)) return 'The AI service is busy (rate limit reached). Wait a few minutes or add more keys in Settings.';
  if (err instanceof AiModelsError) {
    return `Your account can't use any of the AI models (${GROQ_MODELS.join(', ')}). In console.groq.com, open Settings, then Limits or Projects, and allow these models, or set GROQ_MODEL on the backend server to one your account can use.`;
  }
  if ((e?.status === 404 || e?.status === 403) && /model/i.test(text)) {
    const named = /`([^`]+)`/.exec(text)?.[1] || 'the chosen model';
    return `Your account can't use the AI model "${named}". Allow it in console.groq.com, or set GROQ_MODEL on the backend server to another model.`;
  }
  return text;
}

let keyCheck: { at: number; status: 'ok' | 'invalid' | 'missing' | 'unknown' } | null = null;

async function checkGroqKey(key: string): Promise<'ok' | 'invalid' | 'unknown'> {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      invalidKeys.delete(`groq:${key}`);
      return 'ok';
    }
    if (res.status === 401 || res.status === 403) {
      invalidKeys.set(`groq:${key}`, `HTTP ${res.status}`);
      return 'invalid';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

async function checkOpenRouterKey(key: string): Promise<'ok' | 'invalid' | 'unknown'> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      invalidKeys.delete(`openrouter:${key}`);
      return 'ok';
    }
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      invalidKeys.set(`openrouter:${key}`, `HTTP ${res.status}`);
      return 'invalid';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Asks Groq/OpenRouter whether at least one configured key works. Cached for 10 minutes. */
export async function aiKeyStatus(): Promise<'ok' | 'invalid' | 'missing' | 'unknown'> {
  const groqKeys = getGroqKeys();
  const orKeys = getOpenRouterKeys();
  if (groqKeys.length === 0 && orKeys.length === 0) return 'missing';
  if (keyCheck && Date.now() - keyCheck.at < 10 * 60_000) return keyCheck.status;

  let sawUnknown = false;
  for (const k of groqKeys) {
    const s = await checkGroqKey(k);
    if (s === 'ok') {
      keyCheck = { at: Date.now(), status: 'ok' };
      return 'ok';
    }
    if (s === 'unknown') sawUnknown = true;
  }
  for (const k of orKeys) {
    const s = await checkOpenRouterKey(k);
    if (s === 'ok') {
      keyCheck = { at: Date.now(), status: 'ok' };
      return 'ok';
    }
    if (s === 'unknown') sawUnknown = true;
  }

  const status: 'invalid' | 'unknown' = sawUnknown ? 'unknown' : 'invalid';
  keyCheck = { at: Date.now(), status };
  return status;
}

export interface KeyInfo {
  mask: string;
  source: 'ui' | 'env';
  status: 'ready' | 'limited' | 'invalid';
  limitedUntil: number | null;
  reason?: string;
}

function buildKeyInfoList(provider: 'groq' | 'openrouter', keys: string[], uiSet: Set<string>, primaryModel: string): KeyInfo[] {
  const now = Date.now();
  return keys.map((key) => {
    const inv = invalidKeys.get(`${provider}:${key}`);
    const lim = exhausted.get(`${provider}:${key}:${primaryModel}`) || 0;
    const isLimited = lim > now;
    return {
      mask: maskKey(key),
      source: uiSet.has(key) ? 'ui' : 'env',
      status: inv ? 'invalid' : isLimited ? 'limited' : 'ready',
      limitedUntil: isLimited ? lim : null,
      ...(inv ? { reason: inv } : {}),
    };
  });
}

/** Safe masked summary of all Groq and OpenRouter keys for the Settings UI. */
export function getAiKeysSummary() {
  const groqKeys = getGroqKeys();
  const orKeys = getOpenRouterKeys();
  const uiGroqSet = new Set(uiGroqKeys);
  const uiOrSet = new Set(uiOpenRouterKeys);

  return {
    groq: {
      count: groqKeys.length,
      uiCount: uiGroqKeys.length,
      envCount: getEnvGroqKeys().length,
      activeIndex: groqKeys.length > 0 ? activeGroqIndex % groqKeys.length : 0,
      keys: buildKeyInfoList('groq', groqKeys, uiGroqSet, GROQ_MODEL),
    },
    openrouter: {
      count: orKeys.length,
      uiCount: uiOpenRouterKeys.length,
      envCount: getEnvOpenRouterKeys().length,
      activeIndex: orKeys.length > 0 ? activeOpenRouterIndex % orKeys.length : 0,
      keys: buildKeyInfoList('openrouter', orKeys, uiOrSet, OPENROUTER_MODEL),
    },
  };
}

/** Actively tests every configured Groq and OpenRouter key and returns the updated summary. */
export async function testAllAiKeys() {
  keyCheck = null;
  const groqKeys = getGroqKeys();
  const orKeys = getOpenRouterKeys();
  await Promise.all([
    ...groqKeys.map((k) => checkGroqKey(k)),
    ...orKeys.map((k) => checkOpenRouterKey(k)),
  ]);
  return getAiKeysSummary();
}

/**
 * Generates raw text completions from AI for generic prompts (e.g. reply monitoring)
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
    logger.error('AI Response generation failed:', err.message);
    return '';
  }
}
