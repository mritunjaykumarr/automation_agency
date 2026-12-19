import { io } from '../index';
import { updateSheetRowColumns, getSheetLeads, isReadyToSend } from './googleSheetsService';
import { getEmailProvider } from './email';
import { logger } from '../utils/logger';
import { addTracking } from '../utils/trackingTokens';
import { pipelineOrchestrator } from './pipelineOrchestrator';
import { accountSendingTracker } from './accountSendingTracker';

interface QueueItem {
  id: string;
  campaignId: string;
  rowIndex: number;
  email: string;
  subject: string;
  body: string;
  networkRetries: number;
}

interface UserSendingState {
  queue: QueueItem[];
  // Identifies the sending loop that is allowed to run. Stopping or pausing
  // changes it, so an old loop waking from its delay ends instead of sending.
  activeRun: symbol | null;
  sent: Map<string, number>; // per campaign, in this session
  failed: Map<string, number>;
}

const MAX_NETWORK_RETRIES = 3;

class DeliveryQueue {
  // Per-user queue and state isolation: one Gmail account sends one email at a time
  private userStates = new Map<string, UserSendingState>();

  private getUserState(userId: string): UserSendingState {
    let state = this.userStates.get(userId);
    if (!state) {
      state = { queue: [], activeRun: null, sent: new Map(), failed: new Map() };
      this.userStates.set(userId, state);
    }
    return state;
  }

  public waitingCount(userId: string): number {
    return this.getUserState(userId).queue.length;
  }

  private emitProgress(userId: string, campaignId: string, status: string, extra: Record<string, unknown> = {}) {
    const state = this.getUserState(userId);
    const sent = state.sent.get(campaignId) || 0;
    const failed = state.failed.get(campaignId) || 0;
    const waiting = state.queue.filter((item) => item.campaignId === campaignId).length;
    io.to(userId).emit('campaign:progress', {
      campaignId,
      stage: 'Email Campaign',
      status,
      total: sent + failed + waiting + (extra.currentEmail ? 1 : 0),
      completed: sent,
      failed,
      ...extra,
    });
  }

  /**
   * Starts or resumes delivery for a campaign. If another campaign is already
   * sending, this one is added behind it. `only` limits it to the given rows.
   */
  public async startCampaignDelivery(campaignId: string, userId: string, only?: Set<number>) {
    const state = this.getUserState(userId);
    try {
      const account = await accountSendingTracker.getAccountConfig(userId);
      const check = accountSendingTracker.canSend(account);
      if (!check.allowed) {
        const waiting = (await getSheetLeads(userId, campaignId)).filter(isReadyToSend).length;
        pipelineOrchestrator.onEmailSendingLimitHit(userId, campaignId, check.reason || 'Daily limit reached', account.emailsSentToday, waiting);
        return;
      }

      const leads = await getSheetLeads(userId, campaignId);

      // A row still marked "Sending" was interrupted by a restart. The email may
      // have gone out, so it is never sent again automatically.
      const queuedRows = new Set(state.queue.filter((q) => q.campaignId === campaignId).map((q) => q.rowIndex));
      if (!state.activeRun) {
        for (const lead of leads.filter((l) => l.email_status === 'Sending')) {
          await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
            { range: 'M', values: [['Check Manually']] },
            { range: 'AH', values: [['Interrupted while sending. Check your Gmail Sent folder before sending again.']] },
          ]);
        }
      }

      const ready = leads.filter((lead) => (!only || only.has(lead.sheet_row_index)) && isReadyToSend(lead) && !queuedRows.has(lead.sheet_row_index));
      if (ready.length === 0 && queuedRows.size === 0) {
        const review = leads.filter((l) => l.email_generation_status === 'Manual Review').length;
        this.emitProgress(userId, campaignId, 'Completed', {
          reason: review ? `No approved emails to send. ${review} need your review.` : 'No approved emails to send.',
        });
        return;
      }

      // One email per address, even when a sheet lists it twice.
      const addresses = new Set(state.queue.map((item) => item.email));
      for (const lead of ready) {
        const email = lead.email.trim().toLowerCase();
        if (addresses.has(email)) continue;
        addresses.add(email);
        state.queue.push({
          id: lead.id,
          campaignId,
          rowIndex: lead.sheet_row_index,
          email,
          subject: lead.generated_email_subject,
          body: lead.generated_email_body,
          networkRetries: 0,
        });
      }
      if (!state.activeRun) {
        state.sent.clear();
        state.failed.clear();
      }
      logger.info(`[DeliveryQueue] ${ready.length} approved emails queued for campaign ${campaignId}`);
      this.emitProgress(userId, campaignId, 'Running');
      void this.run(userId);
    } catch (err: any) {
      logger.error(`[DeliveryQueue] Error starting delivery for campaign ${campaignId}: ${err.message}`);
      this.emitProgress(userId, campaignId, 'Failed', { reason: err.message });
    }
  }

  /** Pauses sending. Unsent emails stay approved in the sheet, so resuming picks them up. */
  public pauseCampaign(campaignId: string, userId: string) {
    this.halt(campaignId, userId);
    this.emitProgress(userId, campaignId, 'Paused');
  }

  /** Stops sending for this campaign. Already sent leads are kept, nothing else is started. */
  public stopCampaign(campaignId: string, userId: string) {
    this.halt(campaignId, userId);
    this.emitProgress(userId, campaignId, 'Stopped');
  }

  private halt(campaignId: string, userId: string) {
    const state = this.getUserState(userId);
    state.queue = state.queue.filter((item) => item.campaignId !== campaignId);
    if (state.queue.length === 0) state.activeRun = null;
  }

  private async run(userId: string) {
    const state = this.getUserState(userId);
    if (state.activeRun) return;
    const runId = Symbol('run');
    state.activeRun = runId;
    try {
      await this.sendLoop(userId, state, () => state.activeRun === runId);
    } catch (err: any) {
      // Never let this reach the process: an unhandled rejection stops the server.
      logger.error(`[DeliveryQueue] Sending stopped for user ${userId}: ${err.message}`);
      const campaigns = new Set(state.queue.map((item) => item.campaignId));
      state.queue = [];
      for (const id of campaigns) this.emitProgress(userId, id, 'Failed', { reason: err.message });
    } finally {
      if (state.activeRun === runId) state.activeRun = null;
    }
  }

  /** Puts every waiting email on hold (limit reached or Gmail disconnected). */
  private hold(userId: string, state: UserSendingState, campaignId: string, reason: string, sentToday: number) {
    const waiting = new Map<string, number>([[campaignId, 0]]);
    for (const item of state.queue) waiting.set(item.campaignId, (waiting.get(item.campaignId) || 0) + 1);
    state.queue = [];
    state.activeRun = null;
    for (const [id, count] of waiting) pipelineOrchestrator.onEmailSendingLimitHit(userId, id, reason, sentToday, count);
  }

  private async sendLoop(userId: string, state: UserSendingState, isCurrent: () => boolean) {
    const account = await accountSendingTracker.getAccountConfig(userId);
    const provider = getEmailProvider('gmail');

    while (isCurrent() && state.queue.length > 0) {
      const next = state.queue[0]!;
      const check = accountSendingTracker.canSend(account);
      if (!check.allowed) {
        this.hold(userId, state, next.campaignId, check.reason || 'Daily sending limit reached.', account.emailsSentToday);
        return;
      }

      const item = state.queue.shift()!;
      const { campaignId, rowIndex } = item;
      await updateSheetRowColumns(userId, campaignId, rowIndex, [{ range: 'M', values: [['Sending']] }]);
      this.emitProgress(userId, campaignId, 'Running', {
        currentEmail: item.email,
        dailySent: account.emailsSentToday,
        dailyLimit: account.dailyLimit,
      });

      const result = await provider.sendEmail({
        userId,
        campaignId,
        leadId: item.id,
        rowIndex,
        toEmail: item.email,
        subject: item.subject,
        htmlBody: addTracking(item.body, campaignId, userId, rowIndex),
      });
      const now = new Date().toISOString();

      if (result.success) {
        state.sent.set(campaignId, (state.sent.get(campaignId) || 0) + 1);
        accountSendingTracker.recordSend(account);
        logger.info(`[DeliveryQueue] Sent to ${item.email} (${account.emailsSentToday}/${account.dailyLimit} in 24h)`);
        // If this fails the row stays "Sending", which is never sent twice.
        await updateSheetRowColumns(userId, campaignId, rowIndex, [
          { range: 'M', values: [['Sent']] },
          { range: 'N', values: [['Yes']] },
          { range: 'O', values: [[now]] },
          { range: 'P', values: [['Delivered']] },
          { range: 'Q', values: [[now]] },
          { range: 'AH', values: [['']] },
          { range: 'AI', values: [[now]] },
        ]);
        io.to(userId).emit('email:sent', { campaignId, email: item.email, status: 'Sent', dailySent: account.emailsSentToday, dailyLimit: account.dailyLimit });
        if (isCurrent() && state.queue.length > 0 && accountSendingTracker.canSend(account).allowed) {
          await new Promise((res) => setTimeout(res, account.sendDelaySeconds * 1000));
        }
      } else {
        const error = result.error!;
        const setRow = (status: string, delivery: string) =>
          updateSheetRowColumns(userId, campaignId, rowIndex, [
            { range: 'M', values: [[status]] },
            { range: 'N', values: [['No']] },
            { range: 'P', values: [[delivery]] },
            { range: 'AH', values: [[error.userFriendlyReason]] },
            { range: 'AI', values: [[now]] },
          ]);

        if (error.category === 'ACCOUNT_SEND_LIMIT' || error.category === 'API_QUOTA_LIMIT') {
          await setRow('Blocked', 'Not Sent');
          accountSendingTracker.triggerCooldown(account);
          this.hold(userId, state, campaignId, error.userFriendlyReason, account.emailsSentToday);
          return;
        }
        if (error.category === 'SENDER_NOT_READY') {
          // The chosen From address can't be used: stop before anything goes out from the wrong address.
          await setRow('Pending', 'Not Sent');
          const campaigns = new Set([campaignId, ...state.queue.map((q) => q.campaignId)]);
          state.queue = [];
          state.activeRun = null;
          for (const id of campaigns) this.emitProgress(userId, id, 'Failed', { reason: error.userFriendlyReason });
          io.to(userId).emit('sender:not_ready', { message: error.userFriendlyReason });
          return;
        }
        if (error.isFatalForAccount) {
          // Gmail is disconnected: stop now. This used to mark every remaining lead "Failed".
          await setRow('Pending', 'Not Sent');
          const campaigns = new Set([campaignId, ...state.queue.map((q) => q.campaignId)]);
          state.queue = [];
          state.activeRun = null;
          for (const id of campaigns) this.emitProgress(userId, id, 'Failed', { reason: error.userFriendlyReason });
          io.to(userId).emit('auth:google_reconnect_required', { userId, message: error.userFriendlyReason });
          return;
        }
        if (error.canRetry && item.networkRetries < MAX_NETWORK_RETRIES) {
          item.networkRetries++;
          await setRow('Pending', 'Not Sent');
          await new Promise((res) => setTimeout(res, error.retryDelayMs || 30000));
          if (isCurrent()) state.queue.unshift(item);
          continue;
        }
        state.failed.set(campaignId, (state.failed.get(campaignId) || 0) + 1);
        await setRow('Failed', 'Failed');
        io.to(userId).emit('email:failed', { campaignId, email: item.email, error: error.userFriendlyReason });
        await new Promise((res) => setTimeout(res, 3000));
      }

      if (isCurrent() && !state.queue.some((q) => q.campaignId === campaignId)) {
        this.emitProgress(userId, campaignId, 'Completed');
      }
    }
  }
}

export const deliveryQueue = new DeliveryQueue();
