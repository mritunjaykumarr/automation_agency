import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { runDiagnostics, getTestSuiteData } from '../controllers/qaController';

const router = Router();

// Retrieve structured test catalog
router.get('/suite', requireAuth, getTestSuiteData);

// Run live diagnostic tests against system
router.post('/run-suite', requireAuth, runDiagnostics);

export default router;
