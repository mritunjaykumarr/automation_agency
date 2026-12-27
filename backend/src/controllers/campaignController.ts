import { currentProgress } from '../services/progressBoard';
import { getSendWindow, setSendWindow } from '../services/sendWindow';
import { Request, Response } from 'express';
import { isAIStageActive, needsAnalysis, needsWriting, runAIAnalysisForCampaign, runEmailGenerationForCampaign } from '../workers/aiWorker';
import { getCampaignSheets, getSheetLeads, invalidateSheetCache, isReadyToSend, updateSheetRowColumns } from '../services/googleSheetsService';
import { deliveryQueue } from '../services/deliveryQueue';
import { pipelineOrchestrator, AutomationMode } from '../services/pipelineOrchestrator';
import { GmailMonitor } from '../workers/gmailMonitor';
import { accountSendingTracker } from '../services/accountSendingTracker';
import { isServiceKey } from '../services/serviceKnowledge';
import { logger } from '../utils/logger';
import { deserializeResearch, generateAndQaEmail } from '../services/outreachEngine';
import { explainAiError } from '../services/aiEngine';
import { SERVICE_LABELS } from '../services/serviceKnowledge';

export const getCampaigns = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    await pipelineOrchestrator.ensureLoaded(userId);
    const campaigns = await getCampaignSheets(userId);
    // Attach automation mode and active stage state
    const enriched = campaigns.map((c) => ({
      ...c,
      automation_mode: pipelineOrchestrator.getCampaignMode(c.id, userId),
      active_stage_state: pipelineOrchestrator.getStageState(c.id),
      // What the card showed before the page was left: the step running now, or one that just ended.
      live_progress: currentProgress(c.id),
    }));
    res.json(enriched);
  } catch (error: any) {
    logger.error(`Error in getCampaigns: ${error.message}`);
    const disconnected = error?.code === 'GOOGLE_REAUTH_REQUIRED' || /google.*(token|connect|auth)|invalid_grant|insufficient/i.test(error.message);
    res.status(disconnected ? 424 : 502).json({
      error: disconnected
        ? 'Google is not connected. Sign out, sign in again with Google and allow Sheets, Drive and Gmail.'
        : `Google Sheets did not answer: ${error.message}`,
    });
  }
};

export const getCampaignById = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const campaigns = await getCampaignSheets(userId);
    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    res.json({
      ...campaign,
      automation_mode: pipelineOrchestrator.getCampaignMode(campaign.id, userId),
      active_stage_state: pipelineOrchestrator.getStageState(campaign.id),
      live_progress: currentProgress(campaign.id),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getCampaignLeads = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const page = parseInt(req.query.page as string, 10) || 1;
  const limit = parseInt(req.query.limit as string, 10) || 50;
  const search = req.query.search as string;
  const status = req.query.status as string;

  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    // An error is returned as an error. It used to look like an empty campaign.
    let leads: any[] = await getSheetLeads(userId, id);

    const allLeads = [...leads];
    const stats = {
      total: allLeads.length,
      replies: allLeads.filter(
        (l) =>
          l.reply_status === 'Reply Received' ||
          l.reply_status === 'Replied' ||
          l.meeting_status === 'Calendly Booked' ||
          l.meeting_status === 'Meeting Requested' ||
          (l.conversation_status && l.conversation_status !== 'Pending' && l.conversation_status !== '')
      ).length,
      sent: allLeads.filter((l) => l.email_status === 'Sent').length,
      blocked: allLeads.filter((l) => l.email_status !== 'Sent').length,
      review: allLeads.filter((l) => l.email_generation_status === 'Manual Review').length,
    };

    if (search) {
      const q = search.toLowerCase();
      leads = leads.filter(
        (l) =>
          (l.company_name && l.company_name.toLowerCase().includes(q)) ||
          (l.business_name && l.business_name.toLowerCase().includes(q)) ||
          (l.email && l.email.toLowerCase().includes(q)) ||
          (l.website && l.website.toLowerCase().includes(q)) ||
          (l.conversation_status && l.conversation_status.toLowerCase().includes(q))
      );
    }

    if (status === 'replies') {
      leads = leads.filter(
        (l) =>
          l.reply_status === 'Reply Received' ||
          l.reply_status === 'Replied' ||
          l.meeting_status === 'Calendly Booked' ||
          l.meeting_status === 'Meeting Requested' ||
          (l.conversation_status && l.conversation_status !== 'Pending' && l.conversation_status !== '')
      );
    } else if (status === 'sent') {
      leads = leads.filter((l) => l.email_status === 'Sent');
    } else if (status === 'blocked') {
      leads = leads.filter((l) => l.email_status !== 'Sent');
    } else if (status === 'review') {
      leads = leads.filter((l) => l.email_generation_status === 'Manual Review');
    }

    const count = leads.length;
    const offset = (page - 1) * limit;
    const paginated = leads.slice(offset, offset + limit);

    res.json({
      leads: paginated,
      total: count,
      stats,
      page,
      limit,
      totalPages: Math.ceil(count / limit) || 1,
    });
  } catch (error: any) {
    logger.error('Error in getCampaignLeads:', error);
    res.status(500).json({ error: error.message });
  }
};

/**
 * Saves the user's edit of a generated email and approves it for sending.
 * This is the way forward for leads the quality check held for review.
 */
export const approveEmail = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const rowIndex = parseInt(String(req.params.row), 10);
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const lead = (await getSheetLeads(userId, id)).find((l) => l.sheet_row_index === rowIndex);
    if (!lead) return res.status(404).json({ error: 'Lead not found in this campaign' });
    if (['Sent', 'Sending'].includes(lead.email_status)) return res.status(409).json({ error: 'This email was already sent' });
    const subject = String(req.body?.subject ?? lead.generated_email_subject ?? '').trim();
    const body = String(req.body?.body ?? lead.generated_email_body ?? '').trim();
    if (!lead.email || lead.email === 'N/A') return res.status(400).json({ error: 'This lead has no email address' });
    if (!subject || !body) return res.status(400).json({ error: 'Write a subject and a message first' });

    await updateSheetRowColumns(userId, id, rowIndex, [
      { range: 'L', values: [['Ready']] },
      { range: 'M', values: [['Pending']] },
      { range: 'AJ', values: [[subject.slice(0, 300)]] },
      { range: 'AK', values: [[body.slice(0, 45000)]] },
      { range: 'AH', values: [['Approved by you']] },
      { range: 'AI', values: [[new Date().toISOString()]] },
    ]);
    return res.json({ message: 'Approved. It will be sent with the next email campaign run.' });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
};

/**
 * Writes an email for a lead the AI held back (no clear problem found).
 * The draft is saved for review; nothing is approved or sent here.
 */
export const writeAnyway = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const rowIndex = parseInt(String(req.params.row), 10);
  const service = String(req.body?.service || '');
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });
  if (!isServiceKey(service)) return res.status(400).json({ error: 'Choose a service to offer' });

  try {
    const lead = (await getSheetLeads(userId, id)).find((l) => l.sheet_row_index === rowIndex);
    if (!lead) return res.status(404).json({ error: 'Lead not found in this campaign' });
    if (['Sent', 'Sending'].includes(lead.email_status)) return res.status(409).json({ error: 'This email was already sent' });
    const research = deserializeResearch(lead.ai_analysis || '');
    if (!research) return res.status(400).json({ error: 'Run the AI analysis for this lead first.' });

    // No problem was found, so the email offers the service as an idea instead of pointing at a fault.
    const label = SERVICE_LABELS[service];
    const email = await generateAndQaEmail(
      {
        ...research,
        noStrongOpportunity: false,
        recommendedService: service,
        opportunity: `No clear problem was found on their website, so do not claim one. Mention one real fact about their business, then suggest how ${label.toLowerCase()} could help a business like theirs, as an idea for them to consider.`,
      },
      { userId, campaignId: id, rowIndex, contactName: lead.contact_name },
    );
    if (!email.body) return res.status(502).json({ error: 'The AI could not write this email. Try again, or write it yourself.' });

    const note = email.qualityStatus === 'PASS' ? `Written on request (${label}). Read it, then approve.` : `Written on request (${label}). Quality check: ${email.qualityReason}`;
    await updateSheetRowColumns(userId, id, rowIndex, [
      { range: 'L', values: [['Manual Review']] },
      { range: 'AJ', values: [[email.subject]] },
      { range: 'AK', values: [[email.body]] },
      { range: 'AH', values: [[note]] },
      { range: 'AI', values: [[new Date().toISOString()]] },
    ]);
    return res.json({ subject: email.subject, body: email.body, note });
  } catch (error: any) {
    return res.status(500).json({ error: explainAiError(error) });
  }
};

/** Leaves a lead out: it is never written to or sent, and no longer waits for review. */
export const skipLead = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const rowIndex = parseInt(String(req.params.row), 10);
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const lead = (await getSheetLeads(userId, id)).find((l) => l.sheet_row_index === rowIndex);
    if (!lead) return res.status(404).json({ error: 'Lead not found in this campaign' });
    if (['Sent', 'Sending'].includes(lead.email_status)) return res.status(409).json({ error: 'This email was already sent' });
    await updateSheetRowColumns(userId, id, rowIndex, [
      { range: 'L', values: [['Skipped']] },
      { range: 'AH', values: [['Skipped by you']] },
      { range: 'AI', values: [[new Date().toISOString()]] },
    ]);
    return res.json({ message: 'Skipped. This lead will not be emailed.' });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
};

/** Starts the first step of a campaign that still has work. Returns its name, or null. */
async function startNeededStep(campaignId: string, userId: string): Promise<string | null> {
  if (isAIStageActive(campaignId) || deliveryQueue.isCampaignQueued(userId, campaignId)) return null;
  const leads = await getSheetLeads(userId, campaignId);
  if (leads.some((l) => needsAnalysis(l, false))) {
    void runAIAnalysisForCampaign(campaignId, userId);
    return 'AI analysis';
  }
  if (leads.some((l) => needsWriting(l) && l.ai_analysis_status === 'Completed')) {
    void runEmailGenerationForCampaign(campaignId, userId);
    return 'writing emails';
  }
  if (leads.some(isReadyToSend)) {
    await deliveryQueue.startCampaignDelivery(campaignId, userId);
    return 'sending emails';
  }
  return null;
}

export const updateCampaignMode = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const { automation_mode, is_global } = req.body;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  await pipelineOrchestrator.ensureLoaded(userId);
  const mode: AutomationMode = automation_mode === 'manual' ? 'manual' : 'automatic';

  if (is_global) {
    pipelineOrchestrator.setUserMode(userId, mode);
  }
  if (id && id !== 'global') {
    pipelineOrchestrator.setCampaignMode(id, mode, userId);
  }

  // Turning Auto mode on starts the first step that still has work; the rest follow by themselves.
  let started: string | null = null;
  const startFor = (campaignId: string) =>
    startNeededStep(campaignId, userId).catch((err) => {
      logger.warn(`[Campaign] Could not start the next step for ${campaignId}: ${err.message}`);
      return null;
    });
  if (mode === 'automatic' && id && id !== 'global') {
    started = await startFor(id);
  } else if (mode === 'automatic' && is_global) {
    // Every campaign that now runs automatically starts its next step.
    const names: string[] = [];
    for (const c of await getCampaignSheets(userId).catch(() => [] as any[])) {
      if (pipelineOrchestrator.getCampaignMode(c.id, userId) !== 'automatic') continue;
      const step = await startFor(c.id);
      if (step) names.push(`${c.name}: ${step}`);
    }
    started = names.length ? names.join('; ') : null;
  }

  res.json({
    message: started ? `Auto mode is on. Started: ${started}.` : `Automation mode updated to ${mode}`,
    automation_mode: mode,
    started,
  });
};

/**
 * Persists the service-selection settings chosen in the "Start Workflow" modal.
 * These are research directions, not mandatory pitches.
 */
export const setOutreachSettings = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const { selectedServices, autoRecommend, researchDepth } = req.body || {};
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  const services: string[] = Array.isArray(selectedServices)
    ? selectedServices.filter((s) => isServiceKey(s))
    : [];

  pipelineOrchestrator.setCampaignOutreachSettings(id, {
    selectedServices: services as any,
    autoRecommend: autoRecommend !== false,
    researchDepth: researchDepth === 'deep' ? 'deep' : 'standard',
  });

  res.json({
    message: 'Outreach settings saved',
    settings: pipelineOrchestrator.getCampaignOutreachSettings(id),
  });
};

export const runAIAnalysis = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    // Allow the workflow-start payload to set service directions in one call.
    const { selectedServices, autoRecommend, researchDepth } = req.body || {};
    if (selectedServices !== undefined || autoRecommend !== undefined || researchDepth !== undefined) {
      const services: string[] = Array.isArray(selectedServices)
        ? selectedServices.filter((s: string) => isServiceKey(s))
        : [];
      pipelineOrchestrator.setCampaignOutreachSettings(id, {
        selectedServices: services as any,
        autoRecommend: autoRecommend !== false,
        researchDepth: researchDepth === 'deep' ? 'deep' : 'standard',
      });
    }

    runAIAnalysisForCampaign(id, userId);
    res.json({ message: 'AI Analysis started for pending leads' });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const generateEmails = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const started = await runEmailGenerationForCampaign(id, userId, undefined, { prepare: true });
    const message = started && started.waitingForAnalysis
      ? 'The AI analysis is still running. The emails are written as soon as it finishes.'
      : started && started.analysingFirst
      ? `${started.analysingFirst} ${started.analysingFirst === 1 ? 'lead needs' : 'leads need'} AI analysis first. It runs now, and the emails are written right after.`
      : 'Writing emails for the leads that need one.';
    res.json({ message, analysingFirst: started ? started.analysingFirst : 0 });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const runEmailCampaign = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    deliveryQueue.startCampaignDelivery(id, userId);
    res.json({ message: 'Email Campaign delivery started' });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const checkReplies = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    await GmailMonitor.checkRepliesForUser(userId);
    invalidateSheetCache(id);
    const leads = await getSheetLeads(userId, id);
    const repliedLeads = leads.filter(
      (l) =>
        l.reply_status === 'Reply Received' ||
        l.reply_status === 'Replied' ||
        l.meeting_status === 'Calendly Booked' ||
        l.meeting_status === 'Meeting Requested' ||
        (l.conversation_status && l.conversation_status !== 'Pending' && l.conversation_status !== '')
    );
    const bookedCount = leads.filter((l) => l.meeting_status === 'Calendly Booked').length;

    res.json({
      success: true,
      message:
        repliedLeads.length > 0
          ? `Found ${repliedLeads.length} prospect replies (${bookedCount} booked meetings)!`
          : 'Inbox checked. No new prospect replies detected yet.',
      repliedCount: repliedLeads.length,
      bookedCount,
      repliedLeads: repliedLeads.map((l) => ({
        id: l.id,
        sheet_row_index: l.sheet_row_index,
        company: l.company_name || l.business_name,
        email: l.email,
        replyStatus: l.reply_status,
        meetingStatus: l.meeting_status,
        calendlyBooking: l.calendly_booking,
        snippet: l.conversation_status,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const runFollowups = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const result = await GmailMonitor.processFollowupsForCampaign(id, userId);
    res.json({ message: result.message });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const pauseStage = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const { stage } = req.body;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const result = await pipelineOrchestrator.pauseStage(id, stage, userId);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const stopStage = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const { stage } = req.body;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const result = await pipelineOrchestrator.stopStage(id, stage, userId);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const resumeStage = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const id = (req.params.id || '') as string;
  const { stage, force, scheduleLater } = req.body;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const result = await pipelineOrchestrator.resumeStage(id, stage, userId, { force, scheduleLater });
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const resetCooldown = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    await accountSendingTracker.getAccountConfig(userId);
    const updated = accountSendingTracker.resetCooldown(userId);
    res.json({
      success: true,
      message: 'Daily sending limit and 24-hour cooldown reset successfully.',
      config: {
        emailsSentToday: updated.emailsSentToday,
        dailyLimit: updated.dailyLimit,
        isCooldownActive: updated.isCooldownActive,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getSendingSettings = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const config = await accountSendingTracker.getAccountConfig(userId);
    res.json({
      gmailAccount: config.gmailEmail || 'Authenticated Gmail Account',
      emailsSentToday: config.emailsSentToday,
      dailyLimit: config.dailyLimit,
      remainingDailyLimit: Math.max(0, config.dailyLimit - config.emailsSentToday),
      sendDelaySeconds: config.sendDelaySeconds,
      cooldownStatus: config.isCooldownActive ? 'Active' : 'Inactive',
      cooldownStartTime: config.cooldownStartTime || null,
      nextAvailableTime: config.nextAvailableTime || 'Available Now',
      isCooldownActive: config.isCooldownActive,
      currentSendingStatus: config.currentSendingStatus,
      sendWindow: await getSendWindow(userId),
      schedule: deliveryQueue.getSchedule(userId),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateSendingSettings = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string;
  const { dailyLimit, sendDelaySeconds, cooldownHours, sendWindow } = req.body;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    await accountSendingTracker.getAccountConfig(userId); // load saved values first
    const window = sendWindow !== undefined ? await setSendWindow(userId, sendWindow) : await getSendWindow(userId);
    const updated = accountSendingTracker.updateSettings(userId, {
      dailyLimit: typeof dailyLimit === 'number' ? dailyLimit : undefined,
      sendDelaySeconds: typeof sendDelaySeconds === 'number' ? sendDelaySeconds : undefined,
      cooldownHours: typeof cooldownHours === 'number' ? cooldownHours : undefined,
    });
    res.json({
      message: 'Sending settings updated successfully',
      config: {
        dailyLimit: updated.dailyLimit,
        sendDelaySeconds: updated.sendDelaySeconds,
        cooldownHours: updated.cooldownHours,
        sendWindow: window,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
