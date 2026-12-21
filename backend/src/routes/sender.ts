import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { campaignSenders, getSenderChoice, listSenderAddresses, setSenderChoice, SenderNotReadyError, senderUsage } from '../services/senderIdentity';
import { logger } from '../utils/logger';

const router = Router();

function explain(err: any): string {
  const msg = String(err?.message || '');
  if (/insufficient|scope|permission/i.test(msg)) {
    return 'The app is not allowed to read your Gmail addresses. Sign out, sign in again with Google, and allow all Gmail permissions.';
  }
  if (/GOOGLE_REAUTH_REQUIRED|invalid_grant|No Google tokens|refresh token/i.test(msg)) {
    return 'Your Google connection has expired. Sign out and sign in again with Google.';
  }
  return 'Could not read your Gmail addresses right now. Try again in a minute.';
}

/** The addresses this Gmail can send as, and the current choice. */
// Which address each campaign's emails went out from. '' is the Gmail itself.
router.get('/campaigns', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ campaigns: await campaignSenders(req.user!.id) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const choice = await getSenderChoice(userId);
  try {
    const addresses = await listSenderAddresses(userId, req.query.refresh === '1');
    const primary = addresses.find((a) => a.primary)?.email || req.user?.email || '';
    const current = choice.fromEmail || primary;
    const currentOk = !choice.fromEmail || addresses.some((a) => a.email === choice.fromEmail && a.verified);
    // How many emails went out from each address ('' in the store = the main address).
    const usage = await senderUsage(userId).catch(() => ({ sent: [], warmup: {} as Record<string, number> }));
    const counts: Record<string, { sent: number; warmup: number; lastSentAt: string | null }> = {};
    for (const a of addresses) counts[a.email] = { sent: 0, warmup: 0, lastSentAt: null };
    for (const u of usage.sent) {
      const key = u.email || primary;
      const c = (counts[key] ||= { sent: 0, warmup: 0, lastSentAt: null });
      c.sent += u.sent;
      if (u.lastSentAt && (!c.lastSentAt || u.lastSentAt > c.lastSentAt)) c.lastSentAt = u.lastSentAt;
    }
    for (const [email, n] of Object.entries(usage.warmup)) {
      const c = (counts[email] ||= { sent: 0, warmup: 0, lastSentAt: null });
      c.warmup += n;
    }
    res.json({ addresses, choice, primary, current, currentOk, counts });
  } catch (err: any) {
    logger.warn(`[Sender] Listing addresses failed for ${userId}: ${err.message}`);
    res.status(409).json({ error: explain(err), choice });
  }
});

/** Saves the From address (and where replies go). Checked against Gmail first. */
router.put('/', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const choice = await setSenderChoice(userId, String(req.body?.fromEmail || ''), String(req.body?.replyTo || ''));
    res.json({ choice });
  } catch (err: any) {
    if (err instanceof SenderNotReadyError) return res.status(400).json({ error: err.message });
    res.status(409).json({ error: explain(err) });
  }
});

export default router;
