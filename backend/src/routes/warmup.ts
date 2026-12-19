import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { warmupEngine, supabaseWarmupStore, senderIdentity } from '../services/warmup/live';
import { clampMax, dailyStats, dailyTarget } from '../services/warmup/engine';
import { filterAllowedUserIds } from '../services/accessList';
import { SenderNotReadyError } from '../services/senderIdentity';

const router = Router();
const store = supabaseWarmupStore;

/** Settings, the group, today's progress, 14 days of results and recent emails. */
router.get('/', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const now = new Date();
    const settings = await store.getSettings(userId);
    const members = await filterAllowedUserIds(await store.enabledUserIds());
    const rows = await store.sentBy(userId, new Date(now.getTime() - 14 * 86_400_000).toISOString());
    const last24 = rows.filter((r) => now.getTime() - new Date(r.sent_at).getTime() < 86_400_000);
    let address = '';
    let addressProblem = '';
    try {
      address = (await senderIdentity(userId)).fromEmail;
    } catch (err: any) {
      addressProblem = err instanceof SenderNotReadyError ? err.message : 'Could not check your From address.';
    }
    const others = members.filter((id) => id !== userId).length;
    res.json({
      settings,
      address,
      addressProblem,
      group: { members: members.length, others, ready: settings.enabled && others >= 1 },
      today: {
        sent: last24.length,
        target: dailyTarget(settings, now),
        day: settings.startedAt ? Math.floor((now.getTime() - new Date(settings.startedAt).getTime()) / 86_400_000) + 1 : 1,
      },
      days: dailyStats(rows, now),
      recent: rows.slice(0, 25).map((r) => ({
        sent_at: r.sent_at,
        to: r.to_email,
        subject: r.subject,
        status: r.status,
        rescued: r.rescued,
        replied: Boolean(r.replied_at),
      })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** Switch warm-up on or off, and set the daily limit and reply share. */
router.put('/', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const current = await store.getSettings(userId);
    const enabled = req.body?.enabled === undefined ? current.enabled : Boolean(req.body.enabled);
    const next = {
      enabled,
      // The ramp restarts each time warm-up is switched back on.
      startedAt: enabled ? (current.enabled ? current.startedAt : new Date().toISOString()) : current.startedAt,
      maxPerDay: req.body?.maxPerDay === undefined ? current.maxPerDay : clampMax(req.body.maxPerDay),
      replyRate: req.body?.replyRate === undefined ? current.replyRate : Math.min(0.9, Math.max(0.1, Number(req.body.replyRate) || 0.5)),
    };
    await store.saveSettings(userId, next);
    res.json({ settings: next });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** Send one warm-up email now (to try it out), ignoring today's spacing but not the daily limit. */
router.post('/send-now', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const settings = await store.getSettings(userId);
    if (!settings.enabled) return res.status(400).json({ error: 'Switch warm-up on first.' });
    const members = await filterAllowedUserIds(await store.enabledUserIds());
    if (members.filter((id) => id !== userId).length === 0) {
      return res.status(400).json({ error: 'Nobody else has warm-up switched on yet. At least one other account in the app needs to switch it on.' });
    }
    const sentToday = await store.sentBy(userId, new Date(Date.now() - 86_400_000).toISOString());
    if (sentToday.length >= dailyTarget(settings, new Date())) {
      return res.status(400).json({ error: 'Today\u2019s warm-up emails have all been sent. More go out tomorrow.' });
    }
    const sent = await warmupEngine.maybeSend(userId, members, true);
    if (!sent) return res.status(400).json({ error: 'No one to send to. The other accounts may use the same address as you.' });
    res.json({ ok: true });
  } catch (err: any) {
    const message = err instanceof SenderNotReadyError ? err.message : `Could not send: ${err.message}`;
    res.status(400).json({ error: message });
  }
});

export default router;
