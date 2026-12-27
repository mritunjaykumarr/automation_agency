import { logger } from '../utils/logger';
import { allUserSettings } from './userSettingsStore';
import { parseApiKeys } from './aiEngine';

/**
 * Serper search keys: the ones pasted in Settings first, then SERPER_API_KEY,
 * SERPER_API_KEYS (comma separated) and SERPER_API_KEY_1, _2 ... from the server.
 * When a key runs out of credits or is refused, searches move on to the next one.
 */
let uiKeys: string[] = [];
let activeIndex = 0;
/** key -> why it is not used and until when (ms). */
const blocked = new Map<string, { status: 'empty' | 'invalid' | 'limited'; until: number; reason: string }>();
/** key -> credits left, from the last check. */
const balances = new Map<string, number>();

const OUT_OF_CREDITS_MS = 24 * 3_600_000;
const RATE_LIMIT_MS = 60_000;

function envKeys(): string[] {
  const named = ['SERPER_API_KEY', 'SERPER_API_KEYS'].map((n) => process.env[n] || '');
  const numbered = Object.keys(process.env)
    .filter((k) => /^SERPER_API_KEY_\d+$/i.test(k) && process.env[k])
    .sort((a, b) => Number(/(\d+)$/.exec(a)![1]) - Number(/(\d+)$/.exec(b)![1]))
    .map((k) => process.env[k]!);
  return parseApiKeys([...named, ...numbered].flatMap((v) => v.split(/[\s,;]+/)));
}

export function getSerperKeys(): string[] {
  return parseApiKeys([...uiKeys, ...envKeys()]);
}

export const hasSerperKey = () => getSerperKeys().length > 0;
export const getUiSerperKeys = () => [...uiKeys];

export function setUiSerperKeys(keys: string[]) {
  uiKeys = parseApiKeys(keys);
  for (const key of uiKeys) blocked.delete(key);
  if (activeIndex >= Math.max(1, getSerperKeys().length)) activeIndex = 0;
}

export async function loadSavedSerperKeys(): Promise<void> {
  try {
    const keys: string[] = [];
    for (const row of await allUserSettings()) keys.push(...parseApiKeys(row.settings?.serper_keys));
    if (keys.length) {
      setUiSerperKeys(keys);
      logger.info(`[Serper] Loaded ${uiKeys.length} saved search key(s).`);
    }
  } catch (err: any) {
    logger.warn(`[Serper] Could not load saved search keys: ${err.message}`);
  }
}

const usable = (key: string) => {
  const b = blocked.get(key);
  if (!b) return true;
  if (Date.now() >= b.until) {
    blocked.delete(key);
    return true;
  }
  return false;
};

/** What a failed Serper answer means for the key. Null: not the key's fault. */
export function keyProblem(status: number, message: string): 'empty' | 'invalid' | 'limited' | null {
  if (status === 402 || /not enough credits|credits? (exhausted|left)|insufficient/i.test(message)) return 'empty';
  if (status === 401 || status === 403 || /invalid api key|unauthori[sz]ed/i.test(message)) return 'invalid';
  if (status === 429) return 'limited';
  return null;
}

export class NoSearchKeyError extends Error {}

/**
 * Runs one Serper request with the active key. If the key is out of credits, refused
 * or rate limited, it is set aside and the request is tried with the next key.
 * Throws NoSearchKeyError when no key is left.
 */
export async function withSerperKey<T>(request: (key: string) => Promise<{ status: number; message: string; value?: T }>): Promise<T> {
  const keys = getSerperKeys();
  if (keys.length === 0) throw new NoSearchKeyError('No Serper search key is set. Add one in Settings or set SERPER_API_KEY (serper.dev).');
  let lastReason = '';
  for (let tried = 0; tried < keys.length; tried++) {
    const index = (activeIndex + tried) % keys.length;
    const key = keys[index]!;
    if (!usable(key)) continue;
    const result = await request(key);
    if (result.status < 400) {
      activeIndex = index;
      return result.value as T;
    }
    const problem = keyProblem(result.status, result.message);
    if (!problem) throw new Error(`Serper search failed (${result.status}): ${result.message}`);
    lastReason = result.message;
    blocked.set(key, {
      status: problem,
      until: Date.now() + (problem === 'limited' ? RATE_LIMIT_MS : OUT_OF_CREDITS_MS),
      reason: result.message,
    });
    if (problem === 'empty') balances.set(key, 0);
    const next = keys.length > 1 ? ' Switching to the next key.' : '';
    logger.warn(`[Serper] Key ${mask(key)} ${problem === 'empty' ? 'is out of credits' : problem === 'invalid' ? 'was refused' : 'is rate limited'}.${next}`);
  }
  const total = keys.length;
  throw new NoSearchKeyError(
    total > 1
      ? `All ${total} Serper keys are out of credits or refused${lastReason ? ` (${lastReason})` : ''}. Add a key in Settings.`
      : `Serper key is out of credits or refused${lastReason ? ` (${lastReason})` : ''}. Add another key in Settings.`,
  );
}

const mask = (key: string) => (key.length <= 10 ? `${key.slice(0, 2)}...${key.slice(-2)}` : `${key.slice(0, 4)}...${key.slice(-4)}`);

export function getSerperKeysSummary() {
  const keys = getSerperKeys();
  const ui = new Set(uiKeys);
  return {
    count: keys.length,
    uiCount: uiKeys.length,
    envCount: envKeys().length,
    activeIndex: keys.length ? activeIndex % keys.length : 0,
    keys: keys.map((key) => {
      const b = usable(key) ? null : blocked.get(key)!;
      return {
        mask: mask(key),
        source: ui.has(key) ? 'ui' : 'env',
        status: b ? b.status : 'ready',
        until: b ? b.until : null,
        reason: b?.reason,
        credits: balances.has(key) ? balances.get(key)! : null,
      };
    }),
  };
}

const SERPER_BASE_URL = process.env.SERPER_BASE_URL || 'https://google.serper.dev';

/** Checks every key's credits (this does not use any credits). */
export async function testSerperKeys() {
  await Promise.all(
    getSerperKeys().map(async (key) => {
      try {
        const res = await fetch(`${SERPER_BASE_URL}/account`, { headers: { 'X-API-KEY': key }, signal: AbortSignal.timeout(15000) });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          const problem = keyProblem(res.status, data.message || res.statusText) || 'invalid';
          blocked.set(key, { status: problem, until: Date.now() + (problem === 'limited' ? RATE_LIMIT_MS : OUT_OF_CREDITS_MS), reason: data.message || res.statusText });
          return;
        }
        const credits = Number(data.balance ?? data.credits);
        if (Number.isFinite(credits)) {
          balances.set(key, credits);
          if (credits <= 0) blocked.set(key, { status: 'empty', until: Date.now() + OUT_OF_CREDITS_MS, reason: 'No credits left' });
          else blocked.delete(key);
        } else blocked.delete(key);
      } catch (err: any) {
        logger.warn(`[Serper] Could not check key ${mask(key)}: ${err.message}`);
      }
    }),
  );
  return getSerperKeysSummary();
}

/** Tests only: forget the state. */
export function resetSerperKeys() {
  uiKeys = [];
  activeIndex = 0;
  blocked.clear();
  balances.clear();
}
