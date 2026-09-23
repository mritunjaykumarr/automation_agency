import { google } from 'googleapis';
import { getAuthenticatedClient } from '../services/googleAuth';
import { supabase } from '../services/supabase';
import { io } from '../index';
import { generateAIResponse } from '../services/aiEngine';
import { CalendlyService } from '../services/calendlyService';
import { getCampaignSheets, getSheetLeads, updateSheetRowColumns } from '../services/googleSheetsService';
import { logger } from '../utils/logger';
import { deliveryQueue } from '../services/deliveryQueue';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { GmailProvider } from '../services/email/GmailProvider';

export class GmailMonitor {
  private static isRunning = false;

  public static async startMonitoring() {
    if (this.isRunning) return;
    this.isRunning = true;

    logger.info('[GmailMonitor] Started Gmail reply monitor background worker (polling every 30s)...');

    // Poll every 30 seconds
    setInterval(async () => {
      try {
        await this.checkAllUsers();
      } catch (err: any) {
        logger.error('[GmailMonitor] Error in polling cycle:', err.message);
      }
    }, 30000);
  }

  private static async checkAllUsers() {
    const { data: users, error } = await supabase
      .from('user_tokens')
      .select('user_id')
      .not('google_access_token', 'is', null);

    if (error || !users) return;

    for (const u of users) {
      await this.checkRepliesForUser(u.user_id);
    }
  }

  /**
   * Checks unread inbox messages for replies and mailer-daemon bounce/limit alerts for a specific user
   */
  public static async checkRepliesForUser(userId: string) {
    try {
      const auth = await getAuthenticatedClient(userId);
      const gmail = google.gmail({ version: 'v1', auth });

      const res = await gmail.users.messages.list({
        userId: 'me',
        q: 'is:unread',
        maxResults: 15,
      });

      const messages = res.data.messages;
      if (!messages || messages.length === 0) return;

      // Load user's campaign sheets to match leads
      const campaigns = await getCampaignSheets(userId);

      for (const msg of messages) {
        const msgId = msg.id!;

        const details = await gmail.users.messages.get({
          userId: 'me',
          id: msgId,
          format: 'full',
        });

        // Mark as read so we don't process repeatedly
        await gmail.users.messages.modify({
          userId: 'me',
          id: msgId,
          requestBody: { removeLabelIds: ['UNREAD'] },
        });

        const headers = details.data.payload?.headers || [];
        const subjectHeader = headers.find((h) => h.name?.toLowerCase() === 'subject')?.value || '';
        const fromHeader = headers.find((h) => h.name?.toLowerCase() === 'from')?.value || '';
        const snippet = details.data.snippet || '';

        const emailMatch = fromHeader.match(/<([^>]+)>/);
        const extracted = emailMatch && emailMatch[1] ? emailMatch[1] : fromHeader;
        const fromEmail = (extracted || '').toLowerCase().trim();

        // 1. Check for Mail Delivery Subsystem / Sending Limit Alert
        const isLimitBounce =
          fromEmail.includes('mailer-daemon') ||
          fromEmail.includes('googlemail.com') ||
          subjectHeader.toLowerCase().includes('delivery status notification') ||
          snippet.toLowerCase().includes('reached a limit for sending mail') ||
          snippet.toLowerCase().includes('daily sending limit');

        if (isLimitBounce) {
          logger.warn(`[GmailMonitor] Detected Gmail sending limit bounce email for user ${userId}: "${snippet}"`);
          for (const campaign of campaigns) {
            deliveryQueue.pauseCampaign(campaign.id, userId);
            pipelineOrchestrator.onEmailSendingLimitHit(
              userId,
              campaign.id,
              'Gmail has temporarily restricted sending for this account (bounce notification received).',
              campaign.emails_sent,
              campaign.emails_remaining
            );
          }
          continue;
        }

        // 2. Match with campaign lead rows from Google Sheets
        for (const campaign of campaigns) {
          const leads = await getSheetLeads(userId, campaign.id);
          const matchedLead = leads.find(
            (l) => l.email && l.email.toLowerCase().trim() === fromEmail
          );

          if (matchedLead) {
            logger.info(`[GmailMonitor] Lead reply detected from ${fromEmail} (Row ${matchedLead.sheet_row_index}) in campaign ${campaign.id}`);
            const now = new Date().toISOString();

            // Update Sheet row: Reply Status = Reply Received, Reply Time = now, AI Reply Status = Processing
            await updateSheetRowColumns(userId, campaign.id, matchedLead.sheet_row_index, [
              { range: 'X', values: [['Reply Received']] }, // Reply Status
              { range: 'Y', values: [[now]] },              // Reply Time
              { range: 'Z', values: [['Processing']] },      // AI Reply Status
              { range: 'AA', values: [[snippet]] },         // Conversation Status / Snippet
              { range: 'AI', values: [[now]] },             // Last Updated
            ]);

            io.to(userId).emit('lead:replied', {
              campaignId: campaign.id,
              leadId: matchedLead.id,
              email: fromEmail,
              snippet,
            });

            // Analyze Meeting Intent via AI
            const aiResponse = await generateAIResponse(
              `The prospect (${fromEmail}) replied to our outreach email. Here is their reply: "${snippet}". 
If they express interest in a call, meeting, demo, or discussing further, output exactly "INTENT: MEETING" on the first line, followed by a proposed polite reply. 
If they explicitly decline or say remove/unsubscribe, output "INTENT: REJECTED". 
Otherwise, generate a helpful consultative reply answering their query.`
            );

            if (aiResponse.includes('INTENT: MEETING')) {
              logger.info(`[GmailMonitor] Meeting intent detected for ${fromEmail}! Fetching Calendly link and sending reply...`);
              try {
                const currentUser = await CalendlyService.getCurrentUser();
                const eventTypes = await CalendlyService.getEventTypes(currentUser.uri);
                let bookingUrl = 'https://calendly.com/mritunjaydevv/30min';
                if (eventTypes.length > 0 && eventTypes[0]?.uri) {
                  bookingUrl = await CalendlyService.createSingleUseSchedulingLink(eventTypes[0].uri);
                }

                // Send email back to prospect with the Calendly booking link
                const replyHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; font-size: 15px;">
  <p style="margin-bottom: 14px;">Hi,</p>
  <p style="margin-bottom: 14px;">
    Thank you for getting back to me! I would be delighted to walk you through the free 10-minute video audit and share recommendations for your website.
  </p>
  <p style="margin-bottom: 14px;">
    Please choose a convenient time directly on my calendar below:
  </p>
  <div style="margin: 18px 0 22px;">
    <a href="${bookingUrl}" style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px; box-shadow: 0 2px 4px rgba(79, 70, 229, 0.2);">
      📅 Schedule Your 10-Minute Call &rarr;
    </a>
  </div>
  <p style="margin-bottom: 14px; font-size: 13px; color: #6b7280;">
    Direct booking link: <a href="${bookingUrl}" style="color: #4f46e5;">${bookingUrl}</a>
  </p>
  <p style="margin-bottom: 14px;">
    Feel free to review my recent case studies at <a href="https://mritify.online" style="color: #4f46e5; font-weight: 600;">mritify.online</a> before our call.
  </p>
  <div style="margin-top: 20px; padding-top: 14px; border-top: 1px solid #e5e7eb;">
    <strong style="color: #111827; font-size: 15px;">Mrityy Dev</strong><br/>
    <span style="color: #6b7280; font-size: 13px;">Founder & Lead Developer</span><br/>
    <a href="https://mritify.online" style="color: #4f46e5; text-decoration: none; font-size: 13px; font-weight: 600;">mritify.online</a>
  </div>
</div>
`.trim();

                try {
                  const provider = new GmailProvider();
                  await provider.sendEmail({
                    userId,
                    toEmail: fromEmail,
                    subject: 'Re: Quick call regarding your website audit',
                    htmlBody: replyHtml,
                    campaignId: campaign.id,
                    leadId: matchedLead.id,
                    rowIndex: matchedLead.sheet_row_index,
                  });
                  logger.info(`[GmailMonitor] Sent meeting scheduling reply email to ${fromEmail}`);
                } catch (sendErr: any) {
                  logger.warn(`[GmailMonitor] Failed to send meeting reply email: ${sendErr.message}`);
                }

                const now2 = new Date().toISOString();

                await updateSheetRowColumns(userId, campaign.id, matchedLead.sheet_row_index, [
                  { range: 'AE', values: [['Meeting Requested']] }, // Meeting Status: link sent to client
                  { range: 'AF', values: [[bookingUrl]] },         // Calendly Booking
                  { range: 'Z', values: [['Meeting Link Sent']] },  // AI Reply Status
                  { range: 'AI', values: [[now2]] },               // Last Updated
                ]);

                io.to(userId).emit('lead:meeting_link_sent', {
                  campaignId: campaign.id,
                  leadId: matchedLead.id,
                  email: fromEmail,
                  link: bookingUrl,
                  status: 'Meeting Requested',
                });
              } catch (calendlyError: any) {
                logger.warn(`[GmailMonitor] Calendly link generation error: ${calendlyError.message}`);
              }
            } else if (aiResponse.includes('INTENT: REJECTED')) {
              await updateSheetRowColumns(userId, campaign.id, matchedLead.sheet_row_index, [
                { range: 'Z', values: [['Not Interested']] },
                { range: 'AI', values: [[now]] },
              ]);
            } else {
              await updateSheetRowColumns(userId, campaign.id, matchedLead.sheet_row_index, [
                { range: 'Z', values: [['Replied']] },
                { range: 'AI', values: [[now]] },
              ]);
            }
          }
        }
      }
    } catch (err: any) {
      if (err?.code === 'GOOGLE_REAUTH_REQUIRED') {
        // Token is dead and has been cleared; the user is now excluded from
        // checkAllUsers' query, so this won't spam. Log once at warn level.
        logger.warn(
          `[GmailMonitor] Google reconnect required for user ${userId}; pausing checks until re-auth. (${err.message})`
        );
      } else {
        logger.error(`[GmailMonitor] Error checking replies for user ${userId}: ${err.message || err}`);
      }
    }
  }

  /**
   * Check and schedule follow-ups for leads in a campaign whose email was sent > N days ago without reply
   */
  public static async processFollowupsForCampaign(campaignId: string, userId: string) {
    try {
      const leads = await getSheetLeads(userId, campaignId);
      const now = new Date();
      const eligibleForFollowup = leads.filter((l) => {
        if (l.email_status !== 'Sent' || l.reply_status === 'Reply Received') return false;
        if (!l.sent_time) return false;
        const sentDate = new Date(l.sent_time);
        const daysSinceSent = (now.getTime() - sentDate.getTime()) / (1000 * 60 * 60 * 24);
        return daysSinceSent >= 2 && (l.follow_up_count || 0) < 3; // Follow-up after 2 days, max 3
      });

      logger.info(`[GmailMonitor] Found ${eligibleForFollowup.length} leads eligible for follow-up in campaign ${campaignId}`);

      for (const lead of eligibleForFollowup) {
        const count = (lead.follow_up_count || 0) + 1;
        const nowDate = new Date().toISOString();

        await updateSheetRowColumns(userId, campaignId, lead.sheet_row_index, [
          { range: 'AB', values: [['Scheduled']] }, // Follow-up Status
          { range: 'AC', values: [[count]] },       // Follow-up Count
          { range: 'AD', values: [[nowDate]] },     // Last Follow-up Date
          { range: 'AI', values: [[nowDate]] },     // Last Updated
        ]);
      }

      io.to(userId).emit('campaign:progress', {
        campaignId,
        stage: 'Follow-ups',
        status: 'Completed',
        total: eligibleForFollowup.length,
        completed: eligibleForFollowup.length,
      });

      return { count: eligibleForFollowup.length };
    } catch (err: any) {
      logger.error(`[GmailMonitor] Error processing followups for campaign ${campaignId}:`, err.message);
      throw err;
    }
  }
}
