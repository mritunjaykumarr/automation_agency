import { Groq } from 'groq-sdk';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';

dotenv.config();

// The key may be missing on a new install. Leads must still work then, so the
// server starts and only the AI calls fail, with a clear message from Groq.
// maxRetries: the client waits as long as Groq asks when a rate limit is hit.
export const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || 'missing', maxRetries: 6 });
export const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

export const AI_KEY_INVALID_MESSAGE =
  'The AI key on the server was rejected by Groq (it is wrong, expired or was revoked). Create a new key at console.groq.com/keys, put it in GROQ_API_KEY on the backend server, and redeploy.';

/** Turns raw Groq errors into a sentence a person can act on. */
export function explainAiError(err: unknown): string {
  const e = err as { status?: number; message?: string; error?: { code?: string } };
  const text = String(e?.message || err || '');
  if (e?.status === 401 || /invalid_api_key|Invalid API Key/i.test(text)) return AI_KEY_INVALID_MESSAGE;
  if (e?.status === 429 || /rate limit|rate_limit/i.test(text)) return 'The AI service is busy (rate limit reached). Wait a minute and try again.';
  if (e?.status === 404 && /model/i.test(text)) return `The AI model "${GROQ_MODEL}" is not available. Check GROQ_MODEL on the backend server.`;
  return text;
}

let keyCheck: { at: number; status: 'ok' | 'invalid' | 'missing' | 'unknown' } | null = null;

/** Asks Groq whether the key works. Cached for 10 minutes. */
export async function aiKeyStatus(): Promise<'ok' | 'invalid' | 'missing' | 'unknown'> {
  const key = (process.env.GROQ_API_KEY || '').trim();
  if (!key || key === 'your_groq_api_key_here') return 'missing';
  if (keyCheck && Date.now() - keyCheck.at < 10 * 60_000) return keyCheck.status;
  let status: 'ok' | 'invalid' | 'unknown' = 'unknown';
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    status = res.ok ? 'ok' : res.status === 401 || res.status === 403 ? 'invalid' : 'unknown';
  } catch {
    status = 'unknown';
  }
  keyCheck = { at: Date.now(), status };
  return status;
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
