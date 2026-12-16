import { Router, Response } from 'express';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { countLeads, exportLeads, listLeads } from '../services/leadStore';
import { supabase } from '../services/supabase';
import { logger } from '../utils/logger';

const router = Router();
router.use(requireAuth as any);

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
const filterFrom = (req: AuthenticatedRequest) => ({
  type: text(req.query.type),
  search: text(req.query.search),
  campaignId: text(req.query.campaignId),
});

const handle = (work: (req: AuthenticatedRequest, res: Response, userId: string) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      await work(req, res, req.user!.id);
    } catch (err: any) {
      logger.error(`[Leads] ${err.message}`);
      res.status(500).json({ error: `Could not load leads: ${err.message}` });
    }
  };

// All leads, newest first
router.get('/', handle(async (req, res, userId) => {
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));
  const [{ leads, total }, counts] = await Promise.all([listLeads(userId, filterFrom(req), page, limit), countLeads(userId)]);
  res.json({ leads, total, counts, page, totalPages: Math.ceil(total / limit) || 1 });
}) as any);

// Every lead matching the current filter, as a spreadsheet file
router.get('/export', handle(async (req, res, userId) => {
  const csv = await exportLeads(userId, filterFrom(req));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
}) as any);

// Which parts of the setup are still missing. Reports yes/no only, never values.
router.get('/setup', handle(async (_req, res, userId) => {
  const isSet = (name: string) => Boolean(process.env[name]) && !/^your[_-]/i.test(process.env[name] || '');
  const tableWorks = async (table: string, columns: string) =>
    !(await supabase.from(table).select(columns).limit(1)).error;
  const [leadsTable, settingsTable, emailTable, google] = await Promise.all([
    tableWorks('leads', 'id, contact_phone, address, campaign_id'),
    tableWorks('user_settings', 'user_id'),
    tableWorks('raw_email_records', 'id'),
    supabase.from('user_tokens').select('google_refresh_token').eq('user_id', userId).maybeSingle(),
  ]);
  const checks = [
    { id: 'database', ok: leadsTable && settingsTable && emailTable, needed: 'leads', label: 'Database is set up', fix: 'Run supabase/setup.sql in the Supabase SQL Editor.' },
    { id: 'search', ok: isSet('SERPER_API_KEY'), needed: 'leads', label: 'Search key added', fix: 'Set SERPER_API_KEY in backend/.env (serper.dev).' },
    { id: 'google', ok: Boolean(google.data?.google_refresh_token), needed: 'emails', label: 'Google account connected', fix: 'Sign out, then sign in with Google and allow Gmail and Sheets.' },
    { id: 'ai', ok: isSet('GROQ_API_KEY'), needed: 'emails', label: 'AI key added', fix: 'Set GROQ_API_KEY in backend/.env (console.groq.com).' },
  ];
  res.json({ checks });
}) as any);

export default router;
