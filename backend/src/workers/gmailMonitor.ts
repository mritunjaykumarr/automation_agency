import { createReplyDraft } from '../services/replyDrafts';
import { getSendWindow, isOpen, leadZone, nextOpen, timeIn } from '../services/sendWindow';
import { reportProgress } from '../services/progressBoard';
import { filterAllowedUserIds } from '../services/accessList';
import { google } from 'googleapis';
import { getAuthenticatedClient } from '../services/googleAuth';
import { supabase } from '../services/supabase';
import { io } from '../index';
import { generateAIResponse } from '../services/aiEngine';
import { CalendlyService } from '../services/calendlyService';
import { getCampaignSheets, getSheetLeads, updateSheetRowColumns } from '../services/googleSheetsService';
import { accountSendingTracker } from '../services/accountSendingTracker';
import { logger } from '../utils/logger';
import { notify } from '../services/pushService';
import { deliveryQueue } from '../services/deliveryQueue';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { GmailProvider } from '../services/email/GmailProvider';
import {
  classifyReply,
  getBookingUrl,
  getTenantProfile,
  meetingReplyHtml,
  messageText,
  plainReplyHtml,
} from '../services/replyService';

const DAY = 24 * 60 * 60 * 1000;

/** How often waiting follow-ups check whether a lead's working hours have started. */
const FOLLOWUP_WAIT_MS = Number(process.env.SEND_WINDOW_CHECK_MS) || 30_000;

export class GmailMonitor {
  private static isRunning = false;
  // Messages already looked at, so unread personal mail is not fetched again and again
  private static seenMessages = new Map<string, Set<string>>();
  private static activeChecks = new Map<string, Promise<void>>();
  private static lastBookingCheck = new Map<string, number>();
  private static lastFollowupCheck = new Map<string, number>();
  private static activeFollowups = new Set<string>();

  public static async startMonitoring() {
    if (this.isRunning) return;
    this.isRunning = true;
    logger.info('[GmailMonitor] Started Gmail reply monitor background worker (polling every 30s)...');

    // Wait for one round to finish before planning the next, so slow rounds never overlap.
    const loop = async () => {
      try {
        await this.checkAllUsers();
      } catch (err: any) {
        logger.error(`[GmailMonitor] Error in polling cycle: ${err.message}`);
      }
      setTimeout(loop, 30000);
    };
    setTimeout(loop, 10000);
  }

  private static async checkAllUsers() {
    const { data: users, error } = await supabase
      .from('user_tokens')
      .select('user_id')
      .not('google_access_token', 'is', null);

    if (error || !users) return;

    // Accounts whose access was removed are skipped, so their inbox is not read.
    const allowed = await filterAllowedUserIds(users.map((u) => u.user_id));
    for (const userId of allowed) {
      await this.checkRepliesForUser(userId);
      await this.checkBookings(userId);
      await this.runAutomaticFollowups(userId);
    }
  }

  /** Checks for replies and bounces. Two checks for one user never run at the same time. */
  public static checkRepliesForUser(userId: string): Promise<void> {
    const active = this.activeChecks.get(userId);
    if (active) return active;
    const check = this.checkReplies(userId).finally(() => this.activeChecks.delete(userId));
    this.activeChecks.set(userId, check);
    return check;
  }

  /**
   * Looks through unread inbox mail for replies from leads and for bounces.
   *
   * Only those messages are marked as read. Everything else in the user's inbox
   * is left exactly as it was.
   */
  private static async checkReplies(userId: string) {
    try {
      const auth = await getAuthenticatedClient(userId);
      const gmail = google.gmail({ version: 'v1', auth });
      const list = await gmail.users.messages.list({
        userId: 'me',
        q: 'is:unread newer_than:14d -from:me',
        maxResults: 50,
      });

      const seen = this.seenMessages.get(userId) || new Set<string>();
      this.seenMessages.set(userId, seen);
      const fresh = (list.data.messages || []).filter((m) => m.id && !seen.has(m.id));
      if (fresh.length === 0) return;

      const campaigns = await getCampaignSheets(userId);
      const findLead = async (matches: (lead: any) => boolean) => {
        for (const campaign of campaigns) {
          const lead = (await getSheetLeads(userId, campaign.id)).find(matches);
          if (lead) return { campaign, lead };
        }
        return null;
      };
      const markRead = (id: string) =>
        gmail.users.messages.modify({ userId: 'me', id, requestBody: { removeLabelIds: ['UNREAD'] } });

      for (const message of fresh) {
        const id = message.id!;
        const details = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
        const header = (name: string) =>
          details.data.payload?.headers?.find((h) => h.name?.toLowerCase() === name)?.value || '';
        const from = header('from');
        const fromEmail = (from.match(/<([^>]+)>/)?.[1] || from).toLowerCase().trim();

        if (/^(mailer-daemon|postmaster)@/.test(fromEmail)) {
          const content =
            `${header('x-failed-recipients')} ${header('subject')} ${details.data.snippet || ''} ${messageText(details.data)}`.toLowerCase();
          if (await this.handleDeliveryNotice(userId, content, campaigns, findLead)) await markRead(id);
          seen.add(id);
          continue;
        }

        const match = await findLead((l) => l.email_status === 'Sent' && l.email?.toLowerCase().trim() === fromEmail);
        if (match) {
          await this.handleReply(userId, match.campaign.id, match.lead, {
            text: messageText(details.data),
            subject: header('subject'),
            messageId: header('message-id'),
            threadId: details.data.threadId || undefined,
          });
          await markRead(id);
        }
        seen.add(id);
      }
      // Messages older than 14 days are never listed again, so the set can stay small.
      if (seen.size > 2000) this.seenMessages.set(userId, new Set([...seen].slice(-500)));
    } catch (err: any) {
      if (err?.code === 'GOOGLE_REAUTH_REQUIRED') {
        logger.warn(`[GmailMonitor] Google reconnect required for user ${userId}. (${err.message})`);
      } else {
        logger.error(`[GmailMonitor] Error checking replies for user ${userId}: ${err.message || err}`);
      }
    }
  }

  /** Handles a "could not deliver" message. Returns true when it concerned a campaign. */
  private static async handleDeliveryNotice(
    userId: string,
    content: string,
    campaigns: any[],
    findLead: (matches: (lead: any) => boolean) => Promise<{ campaign: any; lead: any } | null>,
  ): Promise<boolean> {
    if (/reached a limit for sending|daily sending limit|exceeded .{0,20}sending limit/.test(content)) {
      logger.warn(`[GmailMonitor] Gmail sending limit notice for user ${userId}`);
      accountSendingTracker.triggerCooldown(await accountSendingTracker.getAccountConfig(userId));
      for (const campaign of campaigns.filter((c) => c.emails_remaining > 0)) {
        deliveryQueue.pauseCampaign(campaign.id, userId);
        pipelineOrchestrator.onEmailSendingLimitHit(
          userId,
          campaign.id,
          'Gmail has temporarily restricted sending for this account.',
          campaign.emails_sent,
          campaign.emails_remaining,
        );
      }
      return true;
    }

    // An ordinary bounce concerns one address. It used to pause every campaign.
    const bounced = await findLead(
      (l) => l.email_status === 'Sent' && Boolean(l.email) && content.includes(l.email.toLowerCase()),
    );
    if (!bounced) return false;
    await updateSheetRowColumns(userId, bounced.campaign.id, bounced.lead.sheet_row_index, [
      { range: 'M', values: [['Bounced']] },
      { range: 'P', values: [['Bounced']] },
      { range: 'AH', values: [['The address does not exist or refused the email.']] },
      { range: 'AI', values: [[new Date().toISOString()]] },
    ]);
    return true;
  }

  /** Records a prospect's reply, and answers it where that is allowed. */
  public static async handleReply(
    userId: string,
    campaignId: string,
    lead: any,
    message: { text: string; subject?: string; messageId?: string; threadId?: string | undefined },
  ): Promise<{ intent: string; bookingUrl: string; replySent: boolean; reply: string }> {
    const row = lead.sheet_row_index;
    const email = lead.email;
    const now = () => new Date().toISOString();
    logger.info(`[GmailMonitor] Reply from ${email} (row ${row}, campaign ${campaignId})`);

    await updateSheetRowColumns(userId, campaignId, row, [
      { range: 'X', values: [['Reply Received']] },
      { range: 'Y', values: [[now()]] },
      { range: 'Z', values: [['Processing']] },
      { range: 'AA', values: [[message.text.slice(0, 2000)]] },
      { range: 'AI', values: [[now()]] },
    ]);
    io.to(userId).emit('lead:replied', { campaignId, leadId: lead.id, email, snippet: message.text.slice(0, 200) });
    notify(userId, { title: `New reply from ${lead.business_name || email}`, body: message.text.replace(/\s+/g, ' ').trim().slice(0, 140) || 'Open the app to read it.', tag: `reply-${email}` });

    const tenant = await getTenantProfile(userId);
    const setStatus = (status: string, extra: { range: string; values: any[][] }[] = []) =>
      updateSheetRowColumns(userId, campaignId, row, [
        { range: 'Z', values: [[status]] },
        { range: 'AI', values: [[now()]] },
        ...extra,
      ]);
    const subject = message.subject ? `Re: ${message.subject.replace(/^(re:\s*)+/i, '')}` : 'Re: your reply';
    const send = async (htmlBody: string) => {
      const result = await new GmailProvider().sendEmail({
        userId,
        campaignId,
        leadId: lead.id,
        rowIndex: row,
        toEmail: email,
        subject,
        htmlBody,
        threadId: message.threadId,
        inReplyTo: message.messageId,
      });
      return result.success;
    };

    // Keeps the reply on the Replies page, with an AI answer to review and send at the right time.
    const keepDraft = (intent: string, draft: string) =>
      createReplyDraft({
        userId,
        campaignId,
        lead,
        theirMessage: message.text,
        ...(message.subject ? { subject: message.subject } : {}),
        ...(message.threadId ? { threadId: message.threadId } : {}),
        ...(message.messageId ? { messageId: message.messageId } : {}),
        intent,
        draft,
      });

    let decision;
    try {
      decision = await classifyReply(message.text, tenant);
    } catch (err: any) {
      logger.warn(`[GmailMonitor] Could not classify the reply from ${email}: ${err.message}`);
      await setStatus('Needs Your Reply');
      await keepDraft('UNKNOWN', '');
      return { intent: 'UNKNOWN', bookingUrl: '', replySent: false, reply: '' };
    }

    if (decision.intent === 'REJECTED') {
      await setStatus('Not Interested');
      return { intent: 'REJECTED', bookingUrl: '', replySent: false, reply: '' };
    }

    if (decision.intent === 'MEETING') {
      const bookingUrl = await getBookingUrl(tenant);
      const replySent = await send(meetingReplyHtml(bookingUrl, tenant));
      if (!replySent) {
        await setStatus('Needs Your Reply');
        await keepDraft('MEETING', `Thank you for your reply. I would be glad to speak with you.\n\nPlease choose a time that suits you: ${bookingUrl}`);
        return { intent: 'MEETING', bookingUrl, replySent, reply: '' };
      }
      await setStatus('Meeting Link Sent', [
        { range: 'AE', values: [['Meeting Requested']] },
        { range: 'AF', values: [[bookingUrl]] },
      ]);
      io.to(userId).emit('lead:meeting_link_sent', {
        campaignId,
        leadId: lead.id,
        email,
        link: bookingUrl,
        status: 'Meeting Requested',
      });
      return { intent: 'MEETING', bookingUrl, replySent, reply: '' };
    }

    // Questions are only answered by the AI when the owner has switched that on.
    await pipelineOrchestrator.ensureLoaded(userId);
    const mayAnswer =
      process.env.AUTO_REPLY_QUESTIONS === 'true' &&
      pipelineOrchestrator.getCampaignMode(campaignId, userId) === 'automatic';
    const replySent = mayAnswer && decision.reply ? await send(plainReplyHtml(decision.reply, tenant)) : false;
    await setStatus(replySent ? 'Replied' : 'Needs Your Reply');
    if (!replySent) await keepDraft('QUESTION', decision.reply);
    return { intent: 'QUESTION', bookingUrl: '', replySent, reply: decision.reply };
  }

  /** Marks leads as booked once their Calendly meeting exists. Checked every 10 minutes. */
  private static async checkBookings(userId: string) {
    if (!CalendlyService.isConfigured()) return;
    if (Date.now() - (this.lastBookingCheck.get(userId) || 0) < 10 * 60 * 1000) return;
    this.lastBookingCheck.set(userId, Date.now());
    try {
      let userUri = '';
      for (const campaign of await getCampaignSheets(userId)) {
        if (!campaign.meetings_requested) continue;
        const waiting = (await getSheetLeads(userId, campaign.id)).filter((l) => l.meeting_status === 'Meeting Requested');
        for (const lead of waiting) {
          userUri ||= (await CalendlyService.getCurrentUser()).uri;
          if (!(await CalendlyService.hasBooking(userUri, lead.email, lead.reply_time))) continue;
          await updateSheetRowColumns(userId, campaign.id, lead.sheet_row_index, [
            { range: 'AE', values: [['Calendly Booked']] },
            { range: 'Z', values: [['Calendly Booked']] },
            { range: 'AI', values: [[new Date().toISOString()]] },
          ]);
          notify(userId, { title: 'Meeting booked', body: `${lead.business_name || lead.email} booked a call with you.`, tag: `meeting-${lead.email}` });
          io.to(userId).emit('lead:meeting_booked', {
            campaignId: campaign.id,
            leadId: lead.id,
            email: lead.email,
            link: lead.calendly_booking,
          });
        }
      }
    } catch (err: any) {
      logger.warn(`[GmailMonitor] Calendly check failed for ${userId}: ${err.message}`);
    }
  }

  /** Off unless AUTO_FOLLOWUPS=true. Then automatic campaigns are checked every 6 hours. */
  private static async runAutomaticFollowups(userId: string) {
    if (process.env.AUTO_FOLLOWUPS !== 'true') return;
    if (Date.now() - (this.lastFollowupCheck.get(userId) || 0) < 6 * 60 * 60 * 1000) return;
    this.lastFollowupCheck.set(userId, Date.now());
    try {
      await pipelineOrchestrator.ensureLoaded(userId);
      for (const campaign of await getCampaignSheets(userId)) {
        if (campaign.emails_sent > 0 && pipelineOrchestrator.getCampaignMode(campaign.id, userId) === 'automatic') {
          await this.processFollowupsForCampaign(campaign.id, userId);
        }
      }
    } catch (err: any) {
      logger.warn(`[GmailMonitor] Automatic follow-ups failed for ${userId}: ${err.message}`);
    }
  }

  /** A lead may get a follow-up 3 or more days after the last email, at most 3 times. */
  public static needsFollowup(lead: any, now = Date.now()): boolean {
    if (lead.email_status !== 'Sent' || !lead.sent_time) return false;
    if (['Reply Received', 'Replied'].includes(lead.reply_status) || lead.ai_reply_status === 'Not Interested') return false;
    if ((lead.follow_up_count || 0) >= 3) return false;
    const lastContact = new Date(lead.last_follow_up_date || lead.sent_time).getTime();
    return now - lastContact >= 3 * DAY && now - new Date(lead.sent_time).getTime() <= 45 * DAY;
  }

  /**
   * Sends follow-up emails for a campaign. They count towards the same daily
   * limit as first emails. Before, rows were only labelled "Scheduled" and no
   * email was ever sent.
   */
  public static async processFollowupsForCampaign(
    campaignId: string,
    userId: string,
  ): Promise<{ count: number; message: string }> {
    const key = `${userId}:${campaignId}`;
    if (this.activeFollowups.has(key)) return { count: 0, message: 'Follow-ups are already being sent for this campaign.' };
    this.activeFollowups.add(key);
    let started = false;
    try {
      // A reply that just arrived must stop the follow-up.
      await this.checkRepliesForUser(userId);
      const due = (await getSheetLeads(userId, campaignId)).filter((lead) => this.needsFollowup(lead));
      if (due.length === 0) {
        return { count: 0, message: 'No leads need a follow-up yet (3 days without a reply, up to 3 follow-ups).' };
      }
      const account = await accountSendingTracker.getAccountConfig(userId);
      const check = accountSendingTracker.canSend(account);
      if (!check.allowed) return { count: 0, message: check.reason || 'Daily sending limit reached.' };

      const planned = due.slice(0, account.dailyLimit - account.emailsSentToday);
      const later = due.length - planned.length;
      started = true;
      void this.sendFollowups(campaignId, userId, planned)
        .catch((err: any) => {
          logger.error(`[GmailMonitor] Follow-ups stopped for campaign ${campaignId}: ${err.message}`);
          reportProgress(userId, {
            campaignId,
            stage: 'Follow-ups',
            status: 'Failed',
            total: planned.length,
            completed: 0,
            reason: err.message,
          });
        })
        .finally(() => this.activeFollowups.delete(key));
      return {
        count: planned.length,
        message: `Sending ${planned.length} follow-up(s).${later ? ` ${later} more wait for the next 24 hours.` : ''}`,
      };
    } finally {
      if (!started) this.activeFollowups.delete(key);
    }
  }

  private static async sendFollowups(campaignId: string, userId: string, leads: any[]) {
    const account = await accountSendingTracker.getAccountConfig(userId);
    const tenant = await getTenantProfile(userId);
    const provider = new GmailProvider();
    const emit = (status: string, completed: number, extra: { reason?: string; nextAt?: string | null } = {}) =>
      reportProgress(userId, { campaignId, stage: 'Follow-ups', status, total: leads.length, completed, ...extra });
    let sent = 0;
    // Each follow-up waits for its lead's working hours, like first emails.
    let waiting = leads.map((lead) => ({ lead, zone: leadZone(lead) }));
    let waited = false;

    while (waiting.length > 0) {
      if (!accountSendingTracker.canSend(account).allowed) break;
      const settings = await getSendWindow(userId);
      const moment = new Date();
      const openIndex = waiting.findIndex((w) => isOpen(w.zone.zone, moment, settings));
      if (openIndex < 0) {
        const soonest = waiting
          .map((w) => ({ w, at: nextOpen(w.zone.zone, moment, settings) }))
          .filter((x) => x.at)
          .sort((a, b) => a.at!.getTime() - b.at!.getTime())[0];
        emit('Scheduled', sent, {
          reason: soonest
            ? `Follow-ups wait for the lead's working hours. The next goes out ${timeIn(soonest.w.zone.zone, soonest.at!)} ${soonest.w.zone.place} time.`
            : 'Follow-ups wait for the sending days in Settings.',
          nextAt: soonest?.at?.toISOString() ?? null,
        });
        waited = true;
        await new Promise((res) => setTimeout(res, FOLLOWUP_WAIT_MS));
        continue;
      }
      if (waited) {
        // Time has passed: drop anyone who replied or no longer needs a follow-up.
        waited = false;
        await this.checkRepliesForUser(userId);
        const fresh = new Map((await getSheetLeads(userId, campaignId)).map((l: any) => [l.sheet_row_index, l]));
        waiting = waiting
          .map((w) => ({ ...w, lead: fresh.get(w.lead.sheet_row_index) || w.lead }))
          .filter((w) => fresh.has(w.lead.sheet_row_index) && this.needsFollowup(w.lead));
        continue;
      }
      const { lead } = waiting.splice(openIndex, 1)[0]!;
      const number = (lead.follow_up_count || 0) + 1;
      const original = String(lead.generated_email_body || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .slice(0, 1500);
      const text = await generateAIResponse(
        [
          `Write follow-up number ${number} to a business that has not answered this email:`,
          `<email>${original}</email>`,
          "Plain text, 2 or 3 short sentences, friendly, no pressure, no new facts, no subject line, no person's name, no signature.",
          number === 3 ? 'Say that this is the last note.' : '',
        ].join('\n'),
      );
      if (!text.trim()) throw new Error('The AI could not write the follow-up. Check GROQ_API_KEY.');

      const result = await provider.sendEmail({
        userId,
        campaignId,
        leadId: lead.id,
        rowIndex: lead.sheet_row_index,
        toEmail: lead.email,
        subject: `Re: ${lead.generated_email_subject || 'my earlier email'}`,
        htmlBody: plainReplyHtml(`${text.trim()}\n\nNot relevant? Just reply "no" and I will not write again.`, tenant),
      });
      if (!result.success) {
        if (result.error?.isFatalForAccount) throw new Error(result.error.userFriendlyReason);
        logger.warn(`[GmailMonitor] Follow-up to ${lead.email} failed: ${result.error?.userFriendlyReason}`);
        continue;
      }

      sent++;
      accountSendingTracker.recordSend(account);
      const now = new Date().toISOString();
      await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
        { range: 'AB', values: [['Sent']] },
        { range: 'AC', values: [[number]] },
        { range: 'AD', values: [[now]] },
        { range: 'AI', values: [[now]] },
      ]);
      emit('Running', sent);
      if (waiting.length > 0) await new Promise((res) => setTimeout(res, account.sendDelaySeconds * 1000));
    }
    emit('Completed', sent);
  }
}
