import { Router } from 'express';
import {
  getCampaigns,
  getCampaignById,
  getCampaignLeads,
  updateCampaignMode,
  approveEmail,
  writeAnyway,
  skipLead,
  runAIAnalysis,
  setOutreachSettings,
  generateEmails,
  runEmailCampaign,
  checkReplies,
  runFollowups,
  pauseStage,
  stopStage,
  resumeStage,
  getSendingSettings,
  updateSendingSettings,
  resetCooldown,
} from '../controllers/campaignController';
import { requireAuth } from '../middleware/auth';

const router = Router();

router.use(requireAuth as any);

// Settings routes
router.get('/sending-settings', getSendingSettings as any);
router.put('/sending-settings', updateSendingSettings as any);
router.post('/reset-cooldown', resetCooldown as any);

router.get('/', getCampaigns as any);
router.get('/:id', getCampaignById as any);
router.get('/:id/leads', getCampaignLeads as any);
router.put('/:id/mode', updateCampaignMode as any);
router.post('/:id/leads/:row/approve', approveEmail as any);
router.post('/:id/leads/:row/write', writeAnyway as any);
router.post('/:id/leads/:row/skip', skipLead as any);

// Workflow service selection (research directions)
router.post('/:id/outreach-settings', setOutreachSettings as any);

// Manual stage execution
router.post('/:id/analyze', runAIAnalysis as any);
router.post('/:id/generate-emails', generateEmails as any);
router.post('/:id/run-campaign', runEmailCampaign as any);
router.post('/:id/check-replies', checkReplies as any);
router.post('/:id/run-followups', runFollowups as any);

// Stage lifecycle controls
router.post('/:id/pause-stage', pauseStage as any);
router.post('/:id/stop-stage', stopStage as any);
router.post('/:id/resume-stage', resumeStage as any);

export default router;
