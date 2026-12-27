import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { pushPublicKey, removeSubscription, saveSubscription, sendPush, subscriptionCount } from '../services/pushService';

const router = Router();

// The key a browser needs to sign up for notifications from this server.
router.get('/key', async (_req, res: Response) => {
  try {
    res.json({ publicKey: await pushPublicKey() });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/status', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  res.json({ devices: await subscriptionCount(req.user!.id) });
});

router.post('/subscribe', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await saveSubscription(req.user!.id, req.body?.subscription, String(req.headers['user-agent'] || ''));
    res.json({ ok: true, devices: await subscriptionCount(req.user!.id) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/unsubscribe', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  await removeSubscription(req.user!.id, String(req.body?.endpoint || ''));
  res.json({ ok: true, devices: await subscriptionCount(req.user!.id) });
});

router.post('/test', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const sent = await sendPush(req.user!.id, { title: 'Notifications are on', body: 'You will hear from The Dev Scales when a lead replies or a campaign needs you.', tag: 'test' });
  res.json({ sent });
});

export default router;
