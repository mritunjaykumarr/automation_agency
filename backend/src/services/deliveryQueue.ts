import { io } from '../index';
import { updateSheetRowColumns, getSheetLeads } from './googleSheetsService';
import { getEmailProvider, SendEmailOptions, SendEmailResult } from './email';
import { logger } from '../utils/logger';
import { generateEmailFromAnalysis } from './aiEngine';
import { pipelineOrchestrator } from './pipelineOrchestrator';
import { accountSendingTracker, AccountSendingConfig } from './accountSendingTracker';

interface QueueItem {
  id: string;
  userId: string;
  campaignId: string;
  rowIndex: number;
  email: string;
  subject: string;
  body: string;
  companyName: string;
}

interface UserSendingState {
  isProcessing: boolean;
  isPaused: boolean;
  isStopped: boolean;
  activeCampaignId: string | null;
  queue: QueueItem[];
  sentCount: number;
  blockedCount: number;
  failedCount: number;
  limitReached: boolean;
  limitReason?: string | undefined;
}

class DeliveryQueue {
  // Per-user queue and state isolation
  private userStates = new Map<string, UserSendingState>();

  private getUserState(userId: string): UserSendingState {
    let state = this.userStates.get(userId);
    if (!state) {
      state = {
        isProcessing: false,
        isPaused: false,
        isStopped: false,
        activeCampaignId: null,
        queue: [],
        sentCount: 0,
        blockedCount: 0,
        failedCount: 0,
        limitReached: false,
      };
      this.userStates.set(userId, state);
    }
    return state;
  }

  /**
   * Starts or resumes delivery for a specific campaign
   */
  public async startCampaignDelivery(campaignId: string, userId: string) {
    const userState = this.getUserState(userId);
    const accountConfig = await accountSendingTracker.getAccountConfig(userId);

    // Check 24-hour cooldown / daily limit constraint upfront
    const check = accountSendingTracker.canSend(accountConfig);
    if (!check.allowed) {
      logger.warn(`[DeliveryQueue] Cannot start delivery for user ${userId}: ${check.reason}`);
      io.to(userId).emit('email:limit_reached', {
        campaignId,
        status: 'Daily Limit Reached',
        reason: check.reason,
        sent: accountConfig.emailsSentToday,
        remaining: userState.queue.length,
        nextAvailableTime: accountConfig.nextAvailableTime || 'Tomorrow',
        message: check.reason,
      });
      return;
    }

    // If already processing this campaign, return
    if (userState.isProcessing && userState.activeCampaignId === campaignId && !userState.isPaused) {
      logger.info(`[DeliveryQueue] Campaign ${campaignId} is already actively sending for user ${userId}`);
      return;
    }

    userState.isPaused = false;
    userState.isStopped = false;
    userState.limitReached = false;
    userState.limitReason = undefined;
    userState.activeCampaignId = campaignId;

    try {
      // Fetch latest leads from Google Sheets (source of truth)
      const allLeads = await getSheetLeads(userId, campaignId);

      // Filter strictly for unsent, non-blocked valid email leads
      const pendingLeads = allLeads.filter(
        (l) => l.email && l.email !== 'N/A' && l.email_status !== 'Sent'
      );

      if (pendingLeads.length === 0) {
        logger.info(`[DeliveryQueue] No pending unsent emails for campaign ${campaignId}`);
        io.to(userId).emit('campaign:progress', {
          campaignId,
          stage: 'Email Campaign',
          status: 'Completed',
          total: allLeads.length,
          completed: allLeads.filter((l) => l.email_status === 'Sent').length,
        });
        return;
      }

      logger.info(`[DeliveryQueue] Queuing ${pendingLeads.length} pending leads for campaign ${campaignId}`);

      // Prepare queue items
      const queueItems: QueueItem[] = [];
      for (const lead of pendingLeads) {
        let subject = lead.generated_email_subject;
        let body = lead.generated_email_body;

        // If email was not pre-generated, generate on the fly
        if (!subject || !body) {
          const bName = lead.business_name || lead.company_name || 'Business';
          const emailContent = await generateEmailFromAnalysis(bName, lead.website, lead.ai_analysis || '', lead.id);
          subject = emailContent.subject;
          body = emailContent.body;
        }

        queueItems.push({
          id: lead.id,
          userId,
          campaignId,
          rowIndex: lead.sheet_row_index,
          email: lead.email,
          subject: subject || `Inquiry for ${lead.company_name || 'Business'}`,
          body: body || '<p>Hello,</p>',
          companyName: lead.company_name || lead.business_name || 'Business',
        });
      }

      userState.queue = queueItems;
      userState.sentCount = allLeads.filter((l) => l.email_status === 'Sent').length;
      userState.failedCount = 0;
      userState.blockedCount = 0;

      // Start the paced worker loop
      this.processUserQueue(userId, accountConfig);
    } catch (err: any) {
      logger.error(`[DeliveryQueue] Error starting delivery for campaign ${campaignId}:`, err.message);
      io.to(userId).emit('campaign:error', { campaignId, message: err.message });
    }
  }

  /**
   * Pauses the active sending queue for a user
   */
  public pauseCampaign(campaignId: string, userId: string) {
    const userState = this.getUserState(userId);
    userState.isPaused = true;
    logger.info(`[DeliveryQueue] Paused campaign ${campaignId} for user ${userId}. Remaining queue: ${userState.queue.length}`);
    io.to(userId).emit('campaign:progress', {
      campaignId,
      stage: 'Email Campaign',
      status: 'Paused',
      total: userState.sentCount + userState.queue.length,
      completed: userState.sentCount,
    });
  }

  /**
   * Stops the active sending queue for a user (preserves sent leads, does NOT trigger downstream stages)
   */
  public stopCampaign(campaignId: string, userId: string) {
    const userState = this.getUserState(userId);
    userState.isStopped = true;
    userState.isPaused = false;
    userState.queue = [];
    userState.isProcessing = false;
    userState.activeCampaignId = null;

    logger.info(`[DeliveryQueue] Stopped campaign ${campaignId} for user ${userId}.`);
    io.to(userId).emit('campaign:progress', {
      campaignId,
      stage: 'Email Campaign',
      status: 'Stopped',
      total: userState.sentCount,
      completed: userState.sentCount,
    });
  }

  /**
   * Sequential, paced sender loop for a single user's Gmail account
   */
  private async processUserQueue(userId: string, accountConfig: AccountSendingConfig) {
    const userState = this.getUserState(userId);
    if (userState.isProcessing) return;
    userState.isProcessing = true;

    const emailProvider = getEmailProvider('gmail');
    const campaignId = userState.activeCampaignId || '';

    while (userState.queue.length > 0 && !userState.isPaused && !userState.isStopped) {
      // 1. Check account-level daily limit (Default: 5/day) & 24h cooldown
      const check = accountSendingTracker.canSend(accountConfig);
      if (!check.allowed) {
        logger.warn(`[DeliveryQueue] Daily sending limit or 24-hr cooldown active for user ${userId}: ${check.reason}`);
        userState.limitReached = true;
        userState.limitReason = check.reason;
        userState.isPaused = true;

        pipelineOrchestrator.onEmailSendingLimitHit(
          userId,
          campaignId,
          check.reason || 'Daily sending limit reached (5/day). 24-hour safety cooldown activated.',
          accountConfig.emailsSentToday,
          userState.queue.length
        );
        break;
      }

      const item = userState.queue.shift();
      if (!item) break;

      const totalItems = userState.sentCount + userState.queue.length + 1;

      // Update Sheet row to "Sending"
      await updateSheetRowColumns(item.userId, item.campaignId, item.rowIndex, [
        { range: 'M', values: [['Sending']] },
      ]);

      // Broadcast running progress
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'Email Campaign',
        status: 'Running',
        total: totalItems,
        completed: userState.sentCount,
        currentEmail: item.email,
        dailySent: accountConfig.emailsSentToday,
        dailyLimit: accountConfig.dailyLimit,
      });

      const sendOptions: SendEmailOptions = {
        userId: item.userId,
        campaignId: item.campaignId,
        leadId: item.id,
        rowIndex: item.rowIndex,
        toEmail: item.email,
        subject: item.subject,
        htmlBody: item.body,
      };

      const result: SendEmailResult = await emailProvider.sendEmail(sendOptions);
      const now = new Date().toISOString();

      if (result.success) {
        userState.sentCount++;

        // Record send in account tracker and check if daily limit (5) reached
        const { reachedLimit } = accountSendingTracker.recordSend(accountConfig);

        logger.info(
          `[DeliveryQueue] Successfully sent email to ${item.email} (Row ${item.rowIndex}). Account total today: ${accountConfig.emailsSentToday}/${accountConfig.dailyLimit}`
        );

        // Update Google Sheet columns: Email Status=Sent, Email Sent=Yes, Sent Time, Delivery Status=Delivered
        await updateSheetRowColumns(item.userId, item.campaignId, item.rowIndex, [
          { range: 'M', values: [['Sent']] },       // Email Status
          { range: 'N', values: [['Yes']] },        // Email Sent
          { range: 'O', values: [[now]] },          // Sent Time
          { range: 'P', values: [['Delivered']] },  // Delivery Status
          { range: 'Q', values: [[now]] },          // Delivered Time
          { range: 'AH', values: [['']] },          // Clear Error Message
          { range: 'AI', values: [[now]] },         // Last Updated
        ]);

        io.to(item.userId).emit('email:sent', {
          campaignId: item.campaignId,
          email: item.email,
          status: 'Sent',
          sentCount: userState.sentCount,
          dailySent: accountConfig.emailsSentToday,
          dailyLimit: accountConfig.dailyLimit,
        });

        // If client's 5-email daily limit reached, stop immediately and activate 24-hr cooldown!
        if (reachedLimit) {
          logger.warn(
            `[DeliveryQueue] Account ${userId} reached daily sending limit (${accountConfig.dailyLimit} emails). Halting delivery. 24-hr cooldown begins.`
          );
          userState.limitReached = true;
          userState.isPaused = true;

          const remainingCount = userState.queue.length;
          const limitReason = `Daily sending limit reached (${accountConfig.dailyLimit} emails). 24-hour safety cooldown activated. Next available: ${accountConfig.nextAvailableTime}`;

          pipelineOrchestrator.onEmailSendingLimitHit(
            userId,
            campaignId,
            limitReason,
            accountConfig.emailsSentToday,
            remainingCount
          );

          break; // Stop immediately after the 5th email!
        }

        // Apply configurable delay between every email sent (Default: 30 seconds = 30000ms)
        const delayMs = accountConfig.sendDelaySeconds * 1000;
        logger.info(`[DeliveryQueue] Applying configurable delay of ${accountConfig.sendDelaySeconds}s before next email...`);
        await new Promise((res) => setTimeout(res, delayMs));
      } else {
        const error = result.error!;
        logger.error(`[DeliveryQueue] Failed to send email to ${item.email}: [${error.category}] ${error.userFriendlyReason}`);

        // Check if error is an Account Send Limit or API Quota Limit
        if (error.category === 'ACCOUNT_SEND_LIMIT' || error.category === 'API_QUOTA_LIMIT') {
          userState.limitReached = true;
          userState.limitReason = error.userFriendlyReason;
          userState.blockedCount++;

          // Trigger account cooldown
          accountSendingTracker.triggerCooldown(accountConfig);

          // Mark current lead as Blocked / Not Sent with exact Gmail error
          await updateSheetRowColumns(item.userId, item.campaignId, item.rowIndex, [
            { range: 'M', values: [['Blocked']] },   // Email Status
            { range: 'N', values: [['No']] },        // Email Sent = No
            { range: 'P', values: [['Not Sent']] },  // Delivery Status = Not Sent
            { range: 'AH', values: [[`Gmail Limit: ${error.userFriendlyReason}`]] }, // Send Error
            { range: 'AI', values: [[now]] },        // Last Updated
          ]);

          // Stop queue for this user/campaign immediately
          userState.isPaused = true;
          const remainingCount = userState.queue.length;

          pipelineOrchestrator.onEmailSendingLimitHit(
            userId,
            campaignId,
            error.userFriendlyReason,
            accountConfig.emailsSentToday,
            remainingCount
          );

          break;
        } else if (error.category === 'TEMPORARY_RATE_LIMIT' || error.category === 'NETWORK_ERROR') {
          // Temporary rate limit - apply cooldown and retry once
          logger.warn(`[DeliveryQueue] Applying cooldown of ${error.retryDelayMs || 30000}ms before continuing...`);
          await new Promise((res) => setTimeout(res, error.retryDelayMs || 30000));
          if (error.canRetry) {
            userState.queue.unshift(item);
          }
        } else {
          // Individual invalid address
          userState.failedCount++;
          await updateSheetRowColumns(item.userId, item.campaignId, item.rowIndex, [
            { range: 'M', values: [['Failed']] },    // Email Status
            { range: 'N', values: [['No']] },        // Email Sent = No
            { range: 'P', values: [['Failed']] },    // Delivery Status
            { range: 'AH', values: [[error.userFriendlyReason]] }, // Send Error
            { range: 'AI', values: [[now]] },        // Last Updated
          ]);

          io.to(item.userId).emit('email:failed', {
            campaignId: item.campaignId,
            email: item.email,
            error: error.userFriendlyReason,
          });

          await new Promise((res) => setTimeout(res, 3000));
        }
      }
    }

    userState.isProcessing = false;

    // If finished without hitting limit or pause, mark completed
    if (userState.queue.length === 0 && !userState.isPaused && !userState.isStopped && !userState.limitReached) {
      logger.info(`[DeliveryQueue] Campaign ${campaignId} delivery completed! Sent: ${userState.sentCount}`);
      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'Email Campaign',
        status: 'Completed',
        total: userState.sentCount + userState.failedCount,
        completed: userState.sentCount,
      });
    }
  }
}

export const deliveryQueue = new DeliveryQueue();
