import { reportProgress } from './progressBoard';
import { io } from '../index';
import { updateSheetRowColumns, getSheetLeads, isReadyToSend } from './googleSheetsService';
import { getEmailProvider } from './email';
import { logger } from '../utils/logger';
import { addTracking } from '../utils/trackingTokens';
import { pipelineOrchestrator } from './pipelineOrchestrator';
import { accountSendingTracker } from './accountSendingTracker';
import { getSendWindow, isOpen, leadZone, nextOpen, inHolidayBreak, timeIn, LeadZone, SendWindowSettings } from './sendWindow';
import { updateUserSettings } from './userSettingsStore';

interface QueueItem {
  id: string;
  campaignId: string;
  rowIndex: number;
  email: string;
  subject: string;
  body: string;
  networkRetries: number;
  /** Where the lead is, for the send window. */
  zone: LeadZone;
}

export interface CampaignSchedule {
  waiting: number;
  /** When the next email of this campaign can go out (ISO), or null when one can go now. */
  nextAt: string | null;
  place: string;
  reason: string;
}

const TERMINAL = new Set(['Completed', 'Stopped', 'Paused', 'Failed']);

/**
 * Campaigns with emails waiting are written to the user's settings, so they
 * carry on after a restart. `rows` null means every approved email of the campaign.
 */
function markDelivery(userId: string, campaignId: string, only?: Set<number>) {
  return updateUserSettings(userId, (current) => {
    const all = { ...(current.deliveries || {}) } as Record<string, { rows: number[] | null; since: string }>;
    const before = all[campaignId];
    const rows = !only || (before && before.rows === null) ? null : [...new Set([...(before?.rows || []), ...only])];
    all[campaignId] = { rows, since: before?.since || new Date().toISOString() };
    return { deliveries: all };
  });
}

function unmarkDelivery(userId: string, campaignId: string) {
  return updateUserSettings(userId, (current) => {
    if (!current.deliveries?.[campaignId]) return {};
    const all = { ...current.deliveries };
    delete all[campaignId];
    return { deliveries: all };
  });
}

interface UserSendingState {
  queue: QueueItem[];
  // Identifies the sending loop that is allowed to run. Stopping or pausing
  // changes it, so an old loop waking from its delay ends instead of sending.
  activeRun: symbol | null;
  sent: Map<string, number>; // per campaign, in this session
  failed: Map<string, number>;
  /** Last "waiting for the send window" message per campaign. */
  schedule: Map<string, CampaignSchedule>;
}

const MAX_NETWORK_RETRIES = 3;
/** How often a queue that waits for a send window looks again. */
const WAIT_CHECK_MS = Number(process.env.SEND_WINDOW_CHECK_MS) || 30_000;

class DeliveryQueue {
  // Per-user queue and state isolation: one Gmail account sends one email at a time
  private userStates = new Map<string, UserSendingState>();

  private getUserState(userId: string): UserSendingState {
    let state = this.userStates.get(userId);
    if (!state) {
      state = { queue: [], activeRun: null, sent: new Map(), failed: new Map(), schedule: new Map() };
      this.userStates.set(userId, state);
    }
    return state;
  }

  /** Whether this campaign has emails waiting or being sent now. */
  public isCampaignQueued(userId: string, campaignId: string): boolean {
    return this.getUserState(userId).queue.some((q) => q.campaignId === campaignId);
  }

  public waitingCount(userId: string): number {
    return this.getUserState(userId).queue.length;
  }

  /** Campaigns waiting for their leads' send window. */
  public getSchedule(userId: string): Record<string, CampaignSchedule> {
    return Object.fromEntries(this.getUserState(userId).schedule);
  }

  /** When the first waiting email can go out, for messages. Null when the queue is empty. */
  public async nextSend(userId: string): Promise<{ at: Date; place: string; zone: string } | null> {
    const state = this.getUserState(userId);
    if (state.queue.length === 0) return null;
    const settings = await getSendWindow(userId);
    const now = new Date();
    let best: { at: Date; place: string; zone: string } | null = null;
    for (const zone of new Map(state.queue.map((q) => [q.zone.zone, q.zone])).values()) {
      const at = nextOpen(zone.zone, now, settings);
      if (at && (!best || at < best.at)) best = { at, place: zone.place, zone: zone.zone };
    }
    return best;
  }

  private emitProgress(userId: string, campaignId: string, status: string, extra: Record<string, unknown> = {}) {
    const state = this.getUserState(userId);
    if (TERMINAL.has(status)) {
      state.schedule.delete(campaignId);
      void unmarkDelivery(userId, campaignId);
    }
    const sent = state.sent.get(campaignId) || 0;
    const failed = state.failed.get(campaignId) || 0;
    const waiting = state.queue.filter((item) => item.campaignId === campaignId).length;
    reportProgress(userId, {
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
          zone: leadZone(lead),
        });
      }
      if (!state.activeRun) {
        state.sent.clear();
        state.failed.clear();
      }
      await markDelivery(userId, campaignId, only);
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
    for (const [id, count] of waiting) {
      state.schedule.delete(id);
      // Only automatic campaigns carry on by themselves after the limit.
      if (count === 0 || pipelineOrchestrator.getCampaignMode(id, userId) !== 'automatic') void unmarkDelivery(userId, id);
      pipelineOrchestrator.onEmailSendingLimitHit(userId, id, reason, sentToday, count);
    }
  }

  /** Tells each waiting campaign when its next email goes out. Only sends an update when that time changes. */
  private announceWait(userId: string, state: UserSendingState, settings: SendWindowSettings) {
    const now = new Date();
    const zoneNext = new Map<string, Date | null>();
    const byCampaign = new Map<string, { waiting: number; at: Date | null; zone: LeadZone }>();
    for (const item of state.queue) {
      if (!zoneNext.has(item.zone.zone)) zoneNext.set(item.zone.zone, nextOpen(item.zone.zone, now, settings));
      const at = zoneNext.get(item.zone.zone)!;
      const entry = byCampaign.get(item.campaignId);
      if (!entry) byCampaign.set(item.campaignId, { waiting: 1, at, zone: item.zone });
      else {
        entry.waiting++;
        if (at && (!entry.at || at < entry.at)) Object.assign(entry, { at, zone: item.zone });
      }
    }
    for (const [campaignId, { waiting, at, zone }] of byCampaign) {
      const nextAt = at ? at.toISOString() : null;
      const before = state.schedule.get(campaignId);
      if (before && before.nextAt === nextAt && before.waiting === waiting) continue;
      const holiday = inHolidayBreak(zone.zone, now, settings);
      const reason = at
        ? holiday
          ? `Paused for the holiday break (24 Dec – 2 Jan). The next email goes out ${timeIn(zone.zone, at)} ${zone.place} time. To send now, turn off the holiday pause in Settings, Send times.`
          : `Waiting for the right time to send. The next email goes out ${timeIn(zone.zone, at)} ${zone.place} time.`
        : 'Waiting for the right time to send. Check the sending days in Settings.';
      const entry: CampaignSchedule = { waiting, nextAt, place: zone.place, reason };
      state.schedule.set(campaignId, entry);
      this.emitProgress(userId, campaignId, 'Scheduled', { reason, nextAt });
    }
  }

  private async sendLoop(userId: string, state: UserSendingState, isCurrent: () => boolean) {
    const account = await accountSendingTracker.getAccountConfig(userId);
    const provider = getEmailProvider('gmail');

    while (isCurrent() && state.queue.length > 0) {
      // Only emails whose lead is in its send window go now; the rest wait their turn.
      const windowSettings = await getSendWindow(userId);
      const openAt = state.queue.findIndex((q) => isOpen(q.zone.zone, new Date(), windowSettings));
      if (openAt < 0) {
        this.announceWait(userId, state, windowSettings);
        await new Promise((res) => setTimeout(res, WAIT_CHECK_MS));
        continue;
      }

      const next = state.queue[openAt]!;
      const check = accountSendingTracker.canSend(account);
      if (!check.allowed) {
        this.hold(userId, state, next.campaignId, check.reason || 'Daily sending limit reached.', account.emailsSentToday);
        return;
      }

      const item = state.queue.splice(openAt, 1)[0]!;
      const { campaignId, rowIndex } = item;
      if (state.schedule.delete(campaignId)) this.emitProgress(userId, campaignId, 'Running');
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
          if (isCurrent()) state.queue.splice(openAt, 0, item);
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

