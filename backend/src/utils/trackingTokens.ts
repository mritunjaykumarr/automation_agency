import crypto from 'crypto';
import { logger } from './logger';

const ALGORITHM = 'sha256';
const SEPARATOR = '.';
const INNER_SEPARATOR = '__';

function getSecret(): string {
  const secret = process.env.TRACKING_SECRET;
  if (!secret) {
    throw new Error('TRACKING_SECRET environment variable is not set');
  }
  return secret;
}

/**
 * Generates a signed tracking token from campaign, user, and row identifiers.
 * Format: base64url(campaignId__userId__rowIndex).hmac_signature
 */
export function generateTrackingId(campaignId: string, userId: string, rowIndex: number): string {
  const payload = [campaignId, userId, String(rowIndex)].join(INNER_SEPARATOR);
  const encodedPayload = Buffer.from(payload, 'utf-8').toString('base64url');
  const signature = crypto
    .createHmac(ALGORITHM, getSecret())
    .update(encodedPayload)
    .digest('base64url');

  return `${encodedPayload}${SEPARATOR}${signature}`;
}

/**
 * Verifies a signed tracking token and returns the decoded identifiers.
 * Returns null if the token is invalid or tampered with.
 */
export function verifyTrackingId(token: string): { campaignId: string; userId: string; rowIndex: number } | null {
  try {
    const dotIndex = token.lastIndexOf(SEPARATOR);
    if (dotIndex === -1) return null;

    const encodedPayload = token.substring(0, dotIndex);
    const providedSignature = token.substring(dotIndex + 1);

    // Recompute HMAC
    const expectedSignature = crypto
      .createHmac(ALGORITHM, getSecret())
      .update(encodedPayload)
      .digest('base64url');

    // Constant-time comparison to prevent timing attacks
    if (!crypto.timingSafeEqual(
      Buffer.from(providedSignature, 'utf-8'),
      Buffer.from(expectedSignature, 'utf-8')
    )) {
      return null;
    }

    // Decode payload
    const payload = Buffer.from(encodedPayload, 'base64url').toString('utf-8');
    const parts = payload.split(INNER_SEPARATOR);

    if (parts.length < 3) return null;

    const campaignId = parts[0];
    const userId = parts[1];
    const rowIndexPart = parts[2];

    if (!campaignId || !userId || !rowIndexPart) return null;

    const rowIndex = parseInt(rowIndexPart, 10);

    if (isNaN(rowIndex)) return null;

    return { campaignId, userId, rowIndex };
  } catch (err: any) {
    logger.warn(`[TrackingTokens] Failed to verify tracking token: ${err.message}`);
    return null;
  }
}

function signUrl(token: string, url: string): string {
  return crypto.createHmac(ALGORITHM, getSecret()).update(`click:${token}:${url}`).digest('base64url').slice(0, 32);
}

export function verifyClickUrl(token: string, url: string, signature: string): boolean {
  try {
    const expected = Buffer.from(signUrl(token, url));
    const given = Buffer.from(signature);
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  } catch {
    return false;
  }
}

/**
 * Adds open and click tracking to an email.
 *
 * Does nothing unless BACKEND_URL is a public https address: a tracking link to
 * localhost would be a broken link for the person who receives the email.
 */
export function addTracking(html: string, campaignId?: string, userId?: string, rowIndex?: number): string {
  // EMAIL_TRACKING=false sends links exactly as written and no hidden image.
  // Better for inbox placement of cold email; opens and clicks are then not counted.
  if (/^(false|off|0|no)$/i.test(String(process.env.EMAIL_TRACKING || '').trim())) return html;
  const base = (process.env.BACKEND_URL || '').replace(/\/+$/, '');
  const isPublic = /^https:\/\//i.test(base) && !/localhost|127\.0\.0\.1/i.test(base);
  if (!isPublic || !campaignId || !userId || rowIndex === undefined) return html;
  try {
    const token = generateTrackingId(campaignId, userId, rowIndex);
    const linked = html.replace(/(<a\b[^>]*?\bhref=["'])(https?:\/\/[^"']+)(["'])/gi, (_whole, before, href, after) => {
      const url = href.replace(/&amp;/g, '&');
      return `${before}${base}/api/track/click/${token}?url=${encodeURIComponent(url)}&amp;s=${signUrl(token, url)}${after}`;
    });
    return `${linked}<img src="${base}/api/track/open/${token}" width="1" height="1" style="display:none;" alt="" />`;
  } catch (err: any) {
    logger.warn(`[Tracking] Not added: ${err.message}`);
    return html;
  }
}
