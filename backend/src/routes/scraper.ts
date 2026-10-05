import { Router } from 'express';
import {
  triggerScraping,
  getScraperStatus,
  cancelScraping,
  pauseScraping,
  resumeScraping,
  restartScraping,
  getEmailResults,
} from '../controllers/scraperController';
import { requireAuth } from '../middleware/auth';

const router = Router();

// Secure all scraper endpoints
router.use(requireAuth as any);

router.post('/start', triggerScraping as any);
router.get('/status', getScraperStatus as any);
router.get('/email-results', getEmailResults as any);
router.post('/pause', pauseScraping as any);
router.post('/resume', resumeScraping as any);
router.post('/cancel', cancelScraping as any);
router.post('/restart', restartScraping as any);

export default router;
