import { Groq } from 'groq-sdk';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';

dotenv.config();

// The key may be missing on a new install. Leads must still work then, so the
// server starts and only the AI calls fail, with a clear message from Groq.
// maxRetries: the client waits as long as Groq asks when a rate limit is hit.
export const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || 'missing', maxRetries: 6 });
export const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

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
