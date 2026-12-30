import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import {
  ReplyDraftError,
  importEarlierReplies,
  describeSendAt,
  dismissDraft,
  listReplyDrafts,
  scheduleDraft,
  unscheduleDraft,
  updateDraftText,
  writeDraftWithAi,
} from '../services/replyDrafts';

/** Replies from leads: read, let the AI write the answer, edit it, send it at the right time. */
const router = Router();
router.use(requireAuth as any);

const handle =
  (work: (req: AuthenticatedRequest, userId: string) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      res.json(await work(req, req.user!.id));
    } catch (err: any) {
      const status = err instanceof ReplyDraftError ? err.status : 500;
      res.status(status).json({ error: err.message || 'Something went wrong.' });
    }
  };

const withTime = (draft: any) => ({ ...draft, send_at_text: describeSendAt(draft) });

router.get('/', handle(async (_req, userId) => {
  // Replies recorded in the sheets before this page existed are brought in (at most every 10 minutes).
  await importEarlierReplies(userId).catch(() => 0);
  return { replies: (await listReplyDrafts(userId)).map(withTime) };
}) as any);
router.post('/import', handle(async (_req, userId) => ({ added: await importEarlierReplies(userId, true) })) as any);
router.put('/:id', handle(async (req, userId) => withTime(await updateDraftText(userId, String(req.params.id), req.body?.draft))) as any);
router.post('/:id/write', handle(async (req, userId) => withTime(await writeDraftWithAi(userId, String(req.params.id), String(req.body?.instruction || '')))) as any);
router.post('/:id/schedule', handle(async (req, userId) => withTime(await scheduleDraft(userId, String(req.params.id), req.body?.when === 'now' ? 'now' : 'best'))) as any);
router.post('/:id/unschedule', handle(async (req, userId) => withTime(await unscheduleDraft(userId, String(req.params.id)))) as any);
router.post('/:id/dismiss', handle(async (req, userId) => withTime(await dismissDraft(userId, String(req.params.id)))) as any);

export default router;
