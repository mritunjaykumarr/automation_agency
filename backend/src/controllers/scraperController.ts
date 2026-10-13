import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { runAdvancedScraper, activeRuns } from '../services/scraperService';
import { COUNTRY_MAP } from '../services/dorkGenerator';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { isServiceKey } from '../services/serviceKnowledge';
import { supabase } from '../services/supabase';

const DEFAULT_KEYWORDS = ['Toy Store', 'Dentist', 'Plumber', 'Lawyer', 'Marketing Agency'];
const DEFAULT_COUNTRIES = ['United Kingdom', 'United States', 'Canada'];

// Only allow countries that exist in our COUNTRY_MAP
const ALLOWED_COUNTRIES = new Set(Object.keys(COUNTRY_MAP));

export async function triggerScraping(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing in request' });
    return;
  }

  if (activeRuns.has(userId)) {
    res.status(400).json({ error: 'Scraper workflow is already running' });
    return;
  }

  const keywords =
    Array.isArray(req.body.keywords) && req.body.keywords.length > 0
      ? req.body.keywords
      : DEFAULT_KEYWORDS;

  const rawCountries =
    Array.isArray(req.body.countries) && req.body.countries.length > 0
      ? req.body.countries
      : DEFAULT_COUNTRIES;

  // Server-side validation: only allow UK, US, Canada
  const countries = rawCountries.filter((c: string) => ALLOWED_COUNTRIES.has(c));
  if (countries.length === 0) {
    res.status(400).json({ error: 'No valid countries selected. Choose from: United Kingdom, United States, Canada' });
    return;
  }

  const maxPages = typeof req.body.maxPages === 'number' ? Math.min(10, Math.max(1, Math.floor(req.body.maxPages))) : 5;
  const concurrency = typeof req.body.concurrency === 'number' ? Math.min(5, Math.max(1, Math.floor(req.body.concurrency))) : 3;

  // Capture the outreach service directions chosen in the Start Workflow modal.
  // The campaign sheet (and its id) does not exist yet, so persist these as the
  // user's defaults; they attach to the campaign created by this scraping run.
  const selectedServices = Array.isArray(req.body.selectedServices)
    ? req.body.selectedServices.filter(isServiceKey)
    : [];
  const autoRecommend =
    typeof req.body.autoRecommend === 'boolean'
      ? req.body.autoRecommend
      : selectedServices.length === 0;
  const researchDepth = req.body.researchDepth === 'deep' ? 'deep' : 'standard';

  pipelineOrchestrator.setUserOutreachDefaults(userId, {
    selectedServices,
    autoRecommend,
    researchDepth,
  });

  try {
    // Start background scraper
    runAdvancedScraper(userId, keywords, countries, maxPages, concurrency)
      .then(() => {
        console.log(`Scraping complete for user ${userId}.`);
      })
      .catch((err) => {
        console.error(`Background scraper run failed for user ${userId}:`, err);
      });

    res.json({
      message: 'Scraper workflow triggered successfully',
      totalKeywords: keywords.length,
    });
  } catch (err: any) {
    console.error('Error triggering scraping:', err);
    res.status(500).json({ error: 'Failed to initiate scraping workflow' });
  }
}

export function getScraperStatus(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing' });
    return;
  }

  const activeRun = activeRuns.get(userId);
  if (activeRun) {
    res.json(activeRun.progress);
  } else {
    res.json({
      status: 'idle',
      currentKeyword: 'None',
      currentCountry: 'None',
      currentQuery: 'None',
      googlePageNumber: 1,
      keywordsCompleted: 0,
      keywordsRemaining: 0,
      currentWebsite: 'None',
      websitesCrawled: 0,
      emailsFound: 0,
      validEmailsCount: 0,
      duplicateEmailsCount: 0,
      invalidEmailsCount: 0,
      progressPercent: 0,
      estimatedTimeRemaining: '0m 0s',
    });
  }
}

export async function getEmailResults(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  const campaignId = String(req.query.campaignId || '');
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
  const status = String(req.query.status || 'all');
  const search = String(req.query.search || '').trim();

  if (!userId) return res.status(400).json({ error: 'User ID missing' });
  if (!campaignId) return res.json({ records: [], total: 0, page, limit, totalPages: 1 });

  const { data: statRows, error: statsError } = await supabase
    .from('raw_email_records')
    .select('validation_status, is_duplicate')
    .eq('user_id', userId)
    .eq('campaign_id', campaignId);
  if (statsError) return res.status(500).json({ error: statsError.message });
  type EmailStatRow = { is_duplicate?: boolean | null; validation_status?: string | null };
  const stats = ((statRows || []) as EmailStatRow[]).reduce(
    (result: { raw: number; valid: number; invalid: number; duplicate: number; withoutEmail: number }, row: EmailStatRow) => {
      const isDup = !!row.is_duplicate;
      const rowStatus = row.validation_status;
      if (rowStatus === 'without_email') {
        result.withoutEmail++;
      } else {
        // Every email-bearing row counts toward raw (All Emails).
        result.raw++;
        if (isDup) {
          result.duplicate++;
        } else if (rowStatus === 'invalid') {
          result.invalid++;
        } else {
          // 'valid' (or legacy rows without an explicit invalid flag)
          result.valid++;
        }
      }
      return result;
    },
    { raw: 0, valid: 0, invalid: 0, duplicate: 0, withoutEmail: 0 },
  );
  let query = supabase
    .from('raw_email_records')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .eq('campaign_id', campaignId)
    .order('discovered_at', { ascending: false });

  // Filter contract (must stay aligned with the dashboard):
  // - all: every stored row (email + without_email), newest first.
  // - valid: non-duplicate rows whose validation_status is 'valid'.
  // - invalid: non-duplicate rows whose validation_status is 'invalid'.
  // - duplicates: every row flagged is_duplicate (whatever its status).
  // - without_email: rows with no discovered email address.
  if (status === 'all') {
    // No extra predicate — every record for this campaign is returned.
  } else if (status === 'valid') query = query.eq('validation_status', 'valid').eq('is_duplicate', false);
  else if (status === 'invalid') query = query.eq('validation_status', 'invalid').eq('is_duplicate', false);
  else if (status === 'duplicate') query = query.eq('is_duplicate', true);
  else query = query.eq('validation_status', status);
  if (search) {
    const safeSearch = search.replace(/[(),]/g, ' ');
    query = query.or(`email.ilike.%${safeSearch}%,source_website.ilike.%${safeSearch}%,business_name.ilike.%${safeSearch}%`);
  }

  const from = (page - 1) * limit;
  const { data, count, error } = await query.range(from, from + limit - 1);
  if (error) return res.status(500).json({ error: error.message });

  return res.json({
    records: ((data || []) as Array<Record<string, unknown>>).map((record) => {
      const validationStatus = record['validation_status'];
      const isDuplicate = record['is_duplicate'];
      // Derive the display status from stored flags so the dashboard can
      // distinguish Valid / Invalid / Duplicates / Without Email.
      // Stored rows are 'valid' | 'invalid' | 'without_email' + is_duplicate.
      if (isDuplicate) return { ...record, validation_status: 'duplicate' };
      if (validationStatus === 'without_email') return record;
      if (validationStatus === 'invalid') return { ...record, validation_status: 'invalid' };
      return { ...record, validation_status: 'valid' };
    }),
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit) || 1,
    stats,
  });
}

export function pauseScraping(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing' });
    return;
  }

  const activeRun = activeRuns.get(userId);
  if (activeRun) {
    activeRun.isPaused = true;
    activeRun.progress.status = 'paused';
    res.json({ message: 'Scraper execution paused' });
  } else {
    res.status(400).json({ error: 'No active scraping run to pause' });
  }
}

export function resumeScraping(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing' });
    return;
  }

  const activeRun = activeRuns.get(userId);
  if (activeRun) {
    activeRun.isPaused = false;
    activeRun.progress.status = 'running';
    res.json({ message: 'Scraper execution resumed' });
  } else {
    res.status(400).json({ error: 'No active scraping run to resume' });
  }
}

export function cancelScraping(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing' });
    return;
  }

  const activeRun = activeRuns.get(userId);
  if (activeRun) {
    activeRun.isCancelled = true;
    activeRun.progress.status = 'idle';

    res.json({ message: 'Scraper cancellation request sent.' });
  } else {
    res.status(400).json({ error: 'No active scraping run to cancel' });
  }
}

export async function restartScraping(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing' });
    return;
  }

  const activeRun = activeRuns.get(userId);
  if (activeRun) {
    activeRun.isCancelled = true;
    // Wait briefly for the previous loop to exit
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  // Trigger new scraping run
  triggerScraping(req, res);
}
