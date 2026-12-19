import { Router, Response } from 'express';
import { requireAuth, requireSignedIn, AuthenticatedRequest } from '../middleware/auth';
import { accessIsOpen, addAllowed, isAllowed, isOwner, listAllowed, removeAllowed } from '../services/accessList';

const router = Router();

/** Does the signed-in account have access, and is it an owner? */
router.get('/me', requireSignedIn as any, async (req: AuthenticatedRequest, res: Response) => {
  const email = req.user?.email || '';
  res.json({
    email,
    allowed: await isAllowed(email),
    owner: isOwner(email),
    open: accessIsOpen(),
    contact: 'support@thedevscales.online',
  });
});

function ownerOnly(req: AuthenticatedRequest, res: Response): boolean {
  if (isOwner(req.user?.email)) return true;
  res.status(403).json({ error: 'Only an owner can change who has access.' });
  return false;
}

router.get('/users', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  if (!ownerOnly(req, res)) return;
  try {
    res.json({ users: await listAllowed() });
  } catch (err: any) {
    res.status(500).json({ error: `Could not load the access list: ${err.message}. Run supabase/setup.sql if the table is missing.` });
  }
});

router.post('/users', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  if (!ownerOnly(req, res)) return;
  try {
    const user = await addAllowed(String(req.body?.email || ''), req.user?.email || '', req.body?.note);
    res.json({ user });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/users/:email', requireAuth as any, async (req: AuthenticatedRequest, res: Response) => {
  if (!ownerOnly(req, res)) return;
  try {
    await removeAllowed(decodeURIComponent(String(req.params.email)));
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
