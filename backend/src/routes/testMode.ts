import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import {
  dispatchTestEmail,
  checkInboxReply,
  simulateReply,
  confirmMeetingBooking,
  getTestStatus,
} from '../controllers/testModeController';

const router = Router();

router.use(requireAuth as any);

// Send real test cold email based on website analysis
router.post('/dispatch', dispatchTestEmail as any);

// Check Gmail Inbox for incoming prospect reply from test email
router.post('/check-reply', checkInboxReply as any);

// Simulate a prospect reply to verify AI intent & Calendly scheduling flow immediately
router.post('/simulate-reply', simulateReply as any);

// Confirm client completed scheduling on Calendly (updates status to 'Calendly Booked')
router.post('/confirm-booking', confirmMeetingBooking as any);

// Get real-time status of the test lead row from Google Sheets CRM
router.get('/status', getTestStatus as any);

export default router;
