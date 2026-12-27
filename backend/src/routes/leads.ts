import {
  aiKeyStatus,
  AI_KEY_INVALID_MESSAGE,
  getAiKeysSummary,
  getUiAiKeys,
  parseApiKeys,
  setUiAiKeys,
  testAllAiKeys,
} from '../services/aiEngine';
import { saveUserSettings } from '../services/userSettingsStore';
import { getSerperKeysSummary, getUiSerperKeys, hasSerperKey, setUiSerperKeys, testSerperKeys } from '../services/serperKeys';
import { getSenderChoice } from '../services/senderIdentity';
import { Router, Response } from 'express';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { countLeads, exportLeads, importLeads, leadStats, listLeads, pickLeads, removeLeads, syncStatuses } from '../services/leadStore';
import { getCampaignSheets, getSheetLeads } from '../services/googleSheetsService';
import { isIgnoredWebsite, normalisePhone, registrableDomain } from '../services/scraperExtraction';
import { DEFAULT_PROFILE, getTenantProfile, invalidateProfileCache } from '../utils/tenantConfig';
import { greetingFor, outreachHtml } from '../services/emailTemplate';
import { findRows, getLeadActionState, startLeadAction, stopLeadAction, type LeadAction } from '../services/leadActions';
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

router.get('/stats', handle(async (req, res, userId) => {
  res.json(await leadStats(userId, text(req.query.timeZone) || 'UTC'));
}) as any);

// Brings leads from earlier campaign sheets into My Leads
router.post('/import', handle(async (_req, res, userId) => {
  const value = (cell: unknown) => (cell && cell !== 'N/A' ? String(cell).trim() : '');
  const leads = [];
  const statusRows: any[] = [];
  let unreadable = 0;
  for (const campaign of await getCampaignSheets(userId)) {
    let rows: any[];
    try {
      rows = await getSheetLeads(userId, campaign.id);
    } catch {
      unreadable++;
      continue;
    }
    statusRows.push(...rows);
    for (const row of rows) {
      const website = value(row.website);
      if (row.search_keyword === 'Test Mode Sandbox' || (website && isIgnoredWebsite(website))) continue;
      const name = value(row.business_name) || value(row.company_name) || null;
      leads.push({
        business_name: name,
        company_name: name,
        website,
        domain: website ? registrableDomain(website) : '',
        email: value(row.email).toLowerCase(),
        contact_phone: normalisePhone(value(row.contact_phone)),
        contact_page: null,
        search_keyword: row.search_keyword,
        country: row.country,
        google_query: row.google_query,
        google_page_number: 1,
        status: row.status,
        campaign_id: campaign.id,
        spreadsheet_id: campaign.id,
      });
    }
  }
  const result = await importLeads(userId, leads);
  await syncStatuses(userId, statusRows);
  res.json({ ...result, unreadable });
}) as any);

// ---- Outreach steps for picked leads ----
const idsFrom = (req: AuthenticatedRequest): string[] | null =>
  Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === 'string' && /^[\w-]{1,40}$/.test(id)).slice(0, 500) : null;

router.get('/action', handle(async (_req, res, userId) => {
  res.json({ state: getLeadActionState(userId) });
}) as any);

router.post('/action', handle(async (req, res, userId) => {
  const action = req.body?.action as LeadAction;
  if (!['analyze', 'write', 'send', 'all'].includes(action)) return res.status(400).json({ error: 'Unknown step' });
  const ids = idsFrom(req);
  // "Everything" has to be asked for, so a missing list can never mean all leads.
  if (!ids && req.body?.all !== true) return res.status(400).json({ error: 'Choose at least one lead' });
  const leads = await pickLeads(userId, ids, { type: text(req.body?.type), search: text(req.body?.search) });
  if (leads.length === 0) return res.status(400).json({ error: 'Choose at least one lead' });
  try {
    return res.json({ state: startLeadAction(userId, leads, action) });
  } catch (err: any) {
    return res.status(err.status || 500).json({ error: err.message });
  }
}) as any);

router.post('/action/stop', handle(async (_req, res, userId) => {
  await stopLeadAction(userId);
  res.json({ state: getLeadActionState(userId) });
}) as any);

router.post('/remove', handle(async (req, res, userId) => {
  const ids = idsFrom(req) || [];
  if (ids.length === 0) return res.status(400).json({ error: 'Choose at least one lead' });
  await removeLeads(userId, ids);
  return res.json({ removed: ids.length });
}) as any);

// The written email of one lead, for reading and editing
router.get('/:id/email', handle(async (req, res, userId) => {
  const [lead] = await pickLeads(userId, [String(req.params.id)], {});
  if (!lead?.email) return res.status(400).json({ error: 'This lead has no email address' });
  const email = String(lead.email).toLowerCase();
  const found = (await findRows(userId, [{ ...lead, email }])).rows.get(email);
  if (!found) return res.status(409).json({ error: 'The Google Sheet with this email could not be read. Try again in a minute.' });
  return res.json({ campaignId: found.campaignId, lead: found.row });
}) as any);

// ---- The sender details shown in every email ----
const PROFILE_FIELDS = {
  display_name: 80, title: 80, agency_name: 80, portfolio_url: 200, calendly_url: 200, email: 120, phone: 30, postal_address: 200,
} as const;

router.get('/profile', handle(async (_req, res, userId) => {
  const p = await getTenantProfile(userId);
  res.json({
    display_name: p.name, title: p.title, agency_name: p.agencyName, portfolio_url: p.portfolioUrl,
    calendly_url: p.calendlyFallbackUrl, email: p.email || '', phone: p.phone || '', postal_address: p.postalAddress || '',
    defaults: {
      title: DEFAULT_PROFILE.title, agency_name: DEFAULT_PROFILE.agencyName, portfolio_url: DEFAULT_PROFILE.portfolioUrl,
      calendly_url: DEFAULT_PROFILE.calendlyFallbackUrl, email: DEFAULT_PROFILE.email || '', phone: DEFAULT_PROFILE.phone || '',
      postal_address: DEFAULT_PROFILE.postalAddress || '',
    },
  });
}) as any);

router.put('/profile', handle(async (req, res, userId) => {
  const profile: Record<string, string> = {};
  for (const [field, max] of Object.entries(PROFILE_FIELDS)) {
    profile[field] = String(req.body?.[field] ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  }
  if (!profile.display_name || !profile.agency_name) return res.status(400).json({ error: 'Your name and agency name are required.' });
  for (const field of ['portfolio_url', 'calendly_url']) {
    if (profile[field] && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(profile[field]!)) {
      return res.status(400).json({ error: 'Links must start with https://' });
    }
  }
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return res.status(400).json({ error: 'The email address is not valid.' });
  const { error } = await supabase.from('user_profiles').upsert({ user_id: userId, ...profile }, { onConflict: 'user_id' });
  if (error) throw new Error(`${error.message}. Run supabase/setup.sql in the Supabase SQL Editor`);
  invalidateProfileCache(userId);
  return res.json({ message: 'Saved. New emails will use these details.' });
}) as any);

// What an email looks like with the saved details
router.get('/profile/preview', handle(async (_req, res, userId) => {
  const tenant = await getTenantProfile(userId);
  res.json({
    subject: 'Booking appointments on the Hillview Vets site',
    html: outreachHtml(greetingFor('Hillview Vets'), [
      'I was looking at the Hillview Vets website and saw that you offer same-day appointments in Reading. On a phone, though, the only way to book is to call during opening hours.',
      `People who look for a vet in the evening may go to a practice where they can book straight away. At ${tenant.agencyName} I build booking pages for small practices, so requests can reach you at any time without extra work for your reception.`,
      'Would a 10-minute call next week be useful, so I can explain how this could work for you?',
    ], tenant),
  });
}) as any);

// Which parts of the setup are still missing. Reports yes/no only, never values.
router.get('/setup', handle(async (_req, res, userId) => {
  const isSet = (name: string) => Boolean(process.env[name]) && !/^your[_-]/i.test(process.env[name] || '');
  const tableWorks = async (table: string, columns: string) =>
    !(await supabase.from(table).select(columns).limit(1)).error;
  const [leadsTable, settingsTable, emailTable, profileTable, google] = await Promise.all([
    tableWorks('leads', 'id, contact_phone, address, campaign_id'),
    tableWorks('user_settings', 'user_id'),
    tableWorks('raw_email_records', 'id'),
    tableWorks('user_profiles', 'phone, postal_address'),
    supabase.from('user_tokens').select('google_refresh_token').eq('user_id', userId).maybeSingle(),
  ]);
  const sender = await getSenderChoice(userId);
  const aiKey = await aiKeyStatus();
  const checks = [
    { id: 'database', ok: leadsTable && settingsTable && emailTable && profileTable, needed: 'leads', label: 'Database is set up', fix: 'Run supabase/setup.sql in the Supabase SQL Editor.' },
    { id: 'search', ok: hasSerperKey(), needed: 'leads', label: 'Search key added', fix: 'Add a Serper key in Settings, or set SERPER_API_KEY on the server (serper.dev).' },
    { id: 'google', ok: Boolean(google.data?.google_refresh_token), needed: 'emails', label: 'Google account connected', fix: 'Sign out, then sign in with Google and allow Gmail and Sheets.' },
    {
      id: 'ai',
      ok: aiKey === 'ok' || aiKey === 'unknown',
      needed: 'emails',
      label: aiKey === 'invalid' ? 'AI key rejected' : 'AI key added',
      fix: aiKey === 'invalid' ? AI_KEY_INVALID_MESSAGE : 'Open Settings and paste Groq or OpenRouter API keys (or set GROQ_API_KEY in backend/.env).',
    },
    { id: 'sender', ok: sender.chosen, needed: 'emails', label: 'From address chosen', fix: 'Open Settings and pick which address your emails come from.' },
  ];
  res.json({ checks });
}) as any);

// ---- AI API keys (multiple Groq & OpenRouter keys with automatic rotation) ----
router.get('/ai-keys', handle(async (_req, res) => {
  res.json(getAiKeysSummary());
}) as any);

router.put('/ai-keys', handle(async (req, res, userId) => {
  const mode = req.body?.mode === 'append' ? 'append' : 'replace';
  const current = getUiAiKeys();

  const nextGroq = req.body?.groqKeys !== undefined
    ? parseApiKeys(mode === 'append' ? [...current.groqKeys, ...parseApiKeys(req.body.groqKeys)] : req.body.groqKeys)
    : current.groqKeys;

  const nextOpenRouter = req.body?.openrouterKeys !== undefined
    ? parseApiKeys(mode === 'append' ? [...current.openrouterKeys, ...parseApiKeys(req.body.openrouterKeys)] : req.body.openrouterKeys)
    : current.openrouterKeys;

  setUiAiKeys(nextGroq, nextOpenRouter);
  await saveUserSettings(userId, {
    ai_keys: { groqKeys: nextGroq, openrouterKeys: nextOpenRouter },
  });

  res.json({
    message: `Saved ${nextGroq.length} Groq key(s) and ${nextOpenRouter.length} OpenRouter key(s).`,
    summary: getAiKeysSummary(),
  });
}) as any);

router.post('/ai-keys/test', handle(async (_req, res) => {
  const summary = await testAllAiKeys();
  res.json({ summary });
}) as any);

// ---- Serper search keys (several keys; the next is used when one runs out of credits) ----
router.get('/serper-keys', handle(async (_req, res) => {
  res.json(getSerperKeysSummary());
}) as any);

router.put('/serper-keys', handle(async (req, res, userId) => {
  const append = req.body?.mode === 'append';
  const incoming = parseApiKeys(req.body?.keys);
  const next = parseApiKeys(append ? [...getUiSerperKeys(), ...incoming] : incoming);
  setUiSerperKeys(next);
  await saveUserSettings(userId, { serper_keys: next });
  res.json({ message: `Saved ${next.length} Serper key${next.length === 1 ? '' : 's'}.`, summary: getSerperKeysSummary() });
}) as any);

router.post('/serper-keys/test', handle(async (_req, res) => {
  res.json({ summary: await testSerperKeys() });
}) as any);

export default router;
