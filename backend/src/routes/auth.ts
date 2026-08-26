import { Router } from 'express';
import { storeTokens } from '../controllers/authController';
import { requireAuth } from '../middleware/auth';

const router = Router();

// Apply requireAuth middleware to store-tokens route
router.post('/store-tokens', requireAuth as any, storeTokens as any);

export default router;
