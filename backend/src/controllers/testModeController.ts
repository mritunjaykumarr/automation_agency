import { explainAiError } from '../services/aiEngine';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { generateAndQaEmail, researchLead, serializeResearch } from '../services/outreachEngine';
import { messageText } from '../services/replyService';
import { GmailProvider } from '../services/email/GmailProvider';
import {
  createLiveCRMSheet,
  getCampaignSheets,
  appendLeadToSheet,
  updateSheetRowColumns,
  getSheetLeads,
} from '../services/googleSheetsService';
import { GmailMonitor } from '../workers/gmailMonitor';
import { getAuthenticatedClient } from '../services/googleAuth';
import { google } from 'googleapis';
import { io } from '../index';
import { logger } from '../utils/logger';

/**
 * Helper to fetch website text with timeout and clean HTML tags
 */
async function fetchWebsiteText(url: string): Promise<string> {
  let targetUrl = url.trim();
  if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
    targetUrl = `https://${targetUrl}`;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    const res = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      logger.warn(`[TestMode] ${targetUrl} returned status ${res.status}`);
      return '';
    }

    const html = await res.text();
    // Strip scripts, styles, and tags
    const cleaned = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return cleaned.slice(0, 3500);
  } catch (err: any) {
    logger.warn(`[TestMode] Could not read ${targetUrl}: ${err.message}`);
    return '';
  }
}

/**
 * Step 1: Dispatches an end-to-end test cold email to the tester's email
 */
export async function dispatchTestEmail(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const { email, website, businessName, spreadsheetId: inputSpreadsheetId } = req.body;

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Please provide a valid recipient email address.' });
    return;
  }

  if (!website) {
    res.status(400).json({ error: 'Please provide a website URL to analyze.' });
    return;
  }

  const derivedBusinessName =
    businessName?.trim() ||
    website
      .replace(/^(?:https?:\/\/)?(?:www\.)?/i, '')
      .split('.')[0]
      ?.toUpperCase() ||
    'Valued Business';

  try {
    // 1. Determine or create CRM spreadsheet
    let spreadsheetId = inputSpreadsheetId;
    let spreadsheetUrl = '';

    if (!spreadsheetId) {
      const existingCampaigns = await getCampaignSheets(userId);
      if (existingCampaigns && existingCampaigns.length > 0 && existingCampaigns[0]?.id) {
        spreadsheetId = existingCampaigns[0].id;
        spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
      } else {
        const created = await createLiveCRMSheet(userId, 'Test Mode Sandbox');
        spreadsheetId = created.spreadsheetId || '';
        spreadsheetUrl = created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
      }
    } else {
      spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
    }

    if (!spreadsheetId) {
      res.status(500).json({ error: 'Failed to find or create a Google Sheet for test mode.' });
      return;
    }

    logger.info(`[TestMode] Initiating test dispatch for ${email} on ${website}, tracking in ${spreadsheetId}`);

    // 2. Fetch website content and analyze with AI
    const scrapedText = await fetchWebsiteText(website);
    if (!scrapedText) {
      // Without the page there is nothing true to write about.
      res.status(400).json({ error: `${website} could not be read. Check the address or try another website.` });
      return;
    }
    const research = await researchLead(derivedBusinessName, website, scrapedText, { userId });
    if (research.recommendedService === 'none') research.recommendedService = 'website_development';
    research.noStrongOpportunity = false; // a test always needs an email to send
    const analysis = serializeResearch(research);

    // 3. Write the email exactly as a campaign does, so the test shows the real result
    const { subject, body } = await generateAndQaEmail(research, { userId });

    // 4. Record lead in CRM Google Sheet
    const leadData = {
      company_name: derivedBusinessName,
      business_name: derivedBusinessName,
      website: website,
      email: email,
      contact_phone: 'N/A',
      search_keyword: 'Test Mode Sandbox',
      google_query: 'Manual Test Execution',
      country: 'Test Environment',
      status: 'Completed',
      ai_analysis_status: 'Completed',
      email_generation_status: 'Ready',
      email_status: 'Queued',
      delivery_status: 'Queued',
      generated_email_subject: subject,
      generated_email_body: body,
      ai_analysis: analysis,
    };

    const rowIndex = await appendLeadToSheet(userId, spreadsheetId, leadData);

    // 5. Send real email via GmailProvider
    const provider = new GmailProvider();
    const sendResult = await provider.sendEmail({
      userId,
      toEmail: email,
      subject,
      htmlBody: body,
      campaignId: spreadsheetId,
      leadId: `test-lead-${Date.now()}`,
      rowIndex,
    });

    const now = new Date().toISOString();

    if (!sendResult.success) {
      const errorReason = sendResult.error?.userFriendlyReason || 'Gmail dispatch failed';
      await updateSheetRowColumns(userId, spreadsheetId, rowIndex, [
        { range: 'M', values: [['Failed']] },
        { range: 'P', values: [['Failed']] },
        { range: 'AH', values: [[errorReason]] },
        { range: 'AI', values: [[now]] },
      ]);

      res.status(502).json({
        success: false,
        error: errorReason,
        classification: sendResult.error,
        spreadsheetId,
        spreadsheetUrl,
        rowIndex,
      });
      return;
    }

    // 6. Update row to Sent & Delivered in CRM Sheet
    await updateSheetRowColumns(userId, spreadsheetId, rowIndex, [
      { range: 'M', values: [['Sent']] },
      { range: 'N', values: [['Yes']] },
      { range: 'O', values: [[sendResult.sentTime || now]] },
      { range: 'P', values: [['Delivered']] },
      { range: 'Q', values: [[now]] },
      { range: 'AI', values: [[now]] },
    ]);

    // Emit live event
    io.to(userId).emit('email:sent', {
      campaignId: spreadsheetId,
      leadId: `row-${rowIndex}`,
      email,
      subject,
      time: sendResult.sentTime || now,
    });

    res.json({
      success: true,
      messageId: sendResult.messageId,
      sentTime: sendResult.sentTime || now,
      spreadsheetId,
      spreadsheetUrl,
      rowIndex,
      email,
      website,
      businessName: derivedBusinessName,
      subject,
      body,
      analysis,
    });
  } catch (err: any) {
    logger.error(`[TestMode] Error in dispatchTestEmail: ${err.message}`);
    res.status(500).json({
      success: false,
      error: explainAiError(err) || 'Internal server error while processing test email.',
    });
  }
}

/**
 * Step 2A: Checks Gmail Inbox for actual replies from the tester's email
 */
export async function checkInboxReply(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const { email, spreadsheetId, rowIndex } = req.body;
  if (!email || !spreadsheetId || !rowIndex) {
    res.status(400).json({ error: 'Missing required parameters: email, spreadsheetId, rowIndex' });
    return;
  }

  try {
    // 1. The normal monitor handles the reply (and answers it) like a real one
    await GmailMonitor.checkRepliesForUser(userId);
    const before = (await getSheetLeads(userId, spreadsheetId)).find((l) => l.sheet_row_index === Number(rowIndex));

    // 2. The tester may have opened the reply already, so it is no longer unread.
    //    Look for it directly, but only once and only after the test was sent.
    if (before?.sent_time && before.reply_status !== 'Reply Received') {
      const auth = await getAuthenticatedClient(userId);
      const gmail = google.gmail({ version: 'v1', auth });
      const after = Math.floor(new Date(before.sent_time).getTime() / 1000);
      const found = await gmail.users.messages.list({ userId: 'me', q: `from:${before.email} after:${after} in:inbox`, maxResults: 1 });
      const id = found.data.messages?.[0]?.id;
      if (id) {
        const details = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
        const header = (name: string) =>
          details.data.payload?.headers?.find((h) => h.name?.toLowerCase() === name)?.value || '';
        const text = messageText(details.data);
        const outcome = await GmailMonitor.handleReply(userId, spreadsheetId, before, {
          text,
          subject: header('subject'),
          messageId: header('message-id'),
          threadId: details.data.threadId || undefined,
        });
        res.json({
          success: true,
          replied: true,
          snippet: text,
          intent: outcome.intent,
          meetingStatus: outcome.replySent && outcome.intent === 'MEETING' ? 'Meeting Requested' : 'No Meeting',
          calendlyUrl: outcome.bookingUrl,
          replyEmailSent: outcome.replySent,
          aiResponse: outcome.reply,
        });
        return;
      }
    }

    // 3. Report what is in the CRM sheet
    const leads = await getSheetLeads(userId, spreadsheetId);
    const rowLead = leads.find((l) => l.sheet_row_index === Number(rowIndex));

    const isReplied = rowLead?.reply_status === 'Reply Received';
    const isMeetingBooked = rowLead?.meeting_status === 'Calendly Booked';
    const isMeetingRequested = rowLead?.meeting_status === 'Meeting Requested';

    res.json({
      success: true,
      replied: isReplied,
      snippet: isReplied ? rowLead?.conversation_status : undefined,
      intent: isMeetingBooked || isMeetingRequested ? 'MEETING' : isReplied ? 'REPLIED' : 'NONE',
      calendlyUrl: rowLead?.calendly_booking || '',
      replyStatus: rowLead?.reply_status || 'No Reply',
      meetingStatus: rowLead?.meeting_status || 'No Meeting',
      message: isReplied
        ? 'Reply is already tracked in Google Sheets.'
        : 'No reply detected from this email in your Gmail inbox yet.',
    });
  } catch (err: any) {
    logger.error(`[TestMode] Error in checkInboxReply: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Step 2B: Instant Reply Simulation (One-Click Testing for Meetings, Queries, Declines)
 */
export async function simulateReply(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const { email, replyText, spreadsheetId, rowIndex } = req.body;
  if (!email || !replyText || !spreadsheetId || !rowIndex) {
    res.status(400).json({ error: 'Missing required parameters: email, replyText, spreadsheetId, rowIndex' });
    return;
  }

  try {
    logger.info(`[TestMode] Simulating prospect reply for ${email}`);
    const lead = (await getSheetLeads(userId, spreadsheetId)).find((l) => l.sheet_row_index === Number(rowIndex));
    if (!lead) {
      res.status(404).json({ error: 'Test lead row not found in sheet' });
      return;
    }
    const outcome = await GmailMonitor.handleReply(userId, spreadsheetId, lead, { text: String(replyText) });

    res.json({
      success: true,
      replied: true,
      intent: outcome.intent,
      replyText,
      calendlyUrl: outcome.bookingUrl,
      meetingStatus: outcome.replySent && outcome.intent === 'MEETING' ? 'Meeting Requested' : 'No Meeting',
      replyEmailSent: outcome.replySent,
      aiResponse: outcome.reply,
      spreadsheetId,
      rowIndex: Number(rowIndex),
    });
  } catch (err: any) {
    logger.error(`[TestMode] Error in simulateReply: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Step 2C: Confirm client completed booking on Calendly (transitions to 'Calendly Booked')
 */
export async function confirmMeetingBooking(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const { spreadsheetId, rowIndex, email } = req.body;
  if (!spreadsheetId || !rowIndex) {
    res.status(400).json({ error: 'Missing required parameters: spreadsheetId, rowIndex' });
    return;
  }

  try {
    const now = new Date().toISOString();
    logger.info(`[TestMode] Confirming meeting booking for ${email} on row ${rowIndex}`);

    await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
      { range: 'AE', values: [['Calendly Booked']] },
      { range: 'Z', values: [['Calendly Booked']] },
      { range: 'AI', values: [[now]] },
    ]);

    io.to(userId).emit('lead:meeting_booked', {
      campaignId: spreadsheetId,
      leadId: `row-${rowIndex}`,
      email,
    });

    res.json({
      success: true,
      meetingStatus: 'Calendly Booked',
      message: 'Meeting status successfully updated to Calendly Booked in CRM Google Sheet.',
    });
  } catch (err: any) {
    logger.error(`[TestMode] Error in confirmMeetingBooking: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Step 3: Fetch latest CRM row status for the test lead
 */
export async function getTestStatus(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const { spreadsheetId, rowIndex } = req.query;
  if (!spreadsheetId || !rowIndex) {
    res.status(400).json({ error: 'Missing spreadsheetId or rowIndex' });
    return;
  }

  try {
    const leads = await getSheetLeads(userId, String(spreadsheetId));
    const targetLead = leads.find((l) => l.sheet_row_index === Number(rowIndex));

    if (!targetLead) {
      res.status(404).json({ error: 'Test lead row not found in sheet' });
      return;
    }

    res.json({
      success: true,
      lead: targetLead,
    });
  } catch (err: any) {
    logger.error(`[TestMode] Error in getTestStatus: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}
