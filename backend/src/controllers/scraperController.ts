import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { runAdvancedScraper, activeRuns, lastRuns } from '../services/scraperService';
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

  const requestedKeywords: string[] = Array.isArray(req.body.keywords)
    ? req.body.keywords
        .filter((k: unknown): k is string => typeof k === 'string')
        .map((k: string) => k.replace(/["\s]+/g, ' ').trim().slice(0, 80))
        .filter(Boolean)
    : [];
  const keywords = requestedKeywords.length > 0 ? [...new Set(requestedKeywords)].slice(0, 200) : DEFAULT_KEYWORDS;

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

  const maxPages = typeof req.body.maxPages === 'number' ? Math.min(10, Math.max(1, Math.floor(req.body.maxPages))) : 2;
  const maxLeads = Math.min(500, Math.max(5, Math.floor(Number(req.body.maxLeads)) || 50));
  const automationMode =
    req.body.automationMode === 'manual' || req.body.automationMode === 'automatic' ? req.body.automationMode : undefined;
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
    runAdvancedScraper(userId, keywords, countries, maxPages, concurrency, { maxLeads, automationMode })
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
  } else if (lastRuns.has(userId)) {
    res.json(lastRuns.get(userId));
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

  // Counted by the database: fetching the rows stopped at 1000 and gave wrong totals.
  const countRows = async (apply: (q: any) => any) => {
    const { count: n, error } = await apply(
      supabase
        .from('raw_email_records')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('campaign_id', campaignId),
    );
    if (error) throw new Error(error.message || 'Could not count email records');
    return n || 0;
  };
  let stats;
  try {
    const [valid, invalid, duplicate, withoutEmail] = await Promise.all([
      countRows((q) => q.eq('validation_status', 'valid').eq('is_duplicate', false)),
      countRows((q) => q.eq('validation_status', 'invalid').eq('is_duplicate', false)),
      countRows((q) => q.eq('is_duplicate', true)),
      countRows((q) => q.eq('validation_status', 'without_email')),
    ]);
    stats = { raw: valid + invalid + duplicate, valid, invalid, duplicate, withoutEmail };
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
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
    const safeSearch = search.replace(/[(),"\\%*:]/g, ' ').trim();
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
    // Pages being loaded have to finish first, which can take a while.
    for (let waited = 0; activeRuns.has(userId) && waited < 45; waited++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (activeRuns.has(userId)) {
      res.status(409).json({ error: 'The previous run is still stopping. Please try again in a moment.' });
      return;
    }
  }

  // Trigger new scraping run
  await triggerScraping(req, res);
}
