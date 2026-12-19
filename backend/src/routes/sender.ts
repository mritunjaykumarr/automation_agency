import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { getSenderChoice, listSenderAddresses, setSenderChoice, SenderNotReadyError } from '../services/senderIdentity';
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
router.get('/', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const choice = await getSenderChoice(userId);
  try {
    const addresses = await listSenderAddresses(userId, req.query.refresh === '1');
    const primary = addresses.find((a) => a.primary)?.email || req.user?.email || '';
    const current = choice.fromEmail || primary;
    const currentOk = !choice.fromEmail || addresses.some((a) => a.email === choice.fromEmail && a.verified);
    res.json({ addresses, choice, primary, current, currentOk });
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
