import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { runAdvancedScraper, activeRuns } from '../services/scraperService';
import { COUNTRY_MAP } from '../services/dorkGenerator';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { isServiceKey } from '../services/serviceKnowledge';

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

  const maxPages = typeof req.body.maxPages === 'number' ? Math.min(10, Math.max(1, Math.floor(req.body.maxPages))) : 3;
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
