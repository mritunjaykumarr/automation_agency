import { Request, Response, NextFunction } from 'express';
import { supabase } from '../services/supabase';
import { isAllowed } from '../services/accessList';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email?: string;
    [key: string]: any;
  };
}

export const NO_ACCESS_MESSAGE =
  'This Google account does not have access. Ask support@thedevscales.online to add it.';

async function readUser(req: AuthenticatedRequest, res: Response) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No authorization token provided' });
    return null;
  }
  const token = authHeader.split(' ')[1];
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);
  if (error || !user) {
    res.status(401).json({ error: 'Invalid or expired authorization token' });
    return null;
  }
  return user;
}

/** Signed in AND on the access list. Use this for every normal route. */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const user = await readUser(req, res);
    if (!user) return;
    if (!(await isAllowed(user.email))) {
      res.status(403).json({ error: NO_ACCESS_MESSAGE, code: 'NO_ACCESS' });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(500).json({ error: 'Internal server authentication error' });
  }
}

/** Signed in only. Used just to tell the app whether this account has access. */
export async function requireSignedIn(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const user = await readUser(req, res);
    if (!user) return;
    req.user = user;
    next();
  } catch {
    res.status(500).json({ error: 'Internal server authentication error' });
  }
}
