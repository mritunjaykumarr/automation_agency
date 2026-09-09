import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { analyzeWebsite, generateEmailFromAnalysis, generateAIResponse } from '../services/aiEngine';
import { GmailProvider } from '../services/email/GmailProvider';
import { CalendlyService } from '../services/calendlyService';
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
      return `Website ${targetUrl} returned status ${res.status}. Business digital presence under evaluation.`;
    }

    const html = await res.text();
    // Strip scripts, styles, and tags
    const cleaned = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return cleaned.slice(0, 3500) || `Website content retrieved for ${targetUrl}.`;
  } catch (err: any) {
    logger.warn(`[TestMode] Fast fetch failed for ${targetUrl}: ${err.message}. Using fallback.`);
    return `Website content for ${targetUrl}. Business offering digital services and products.`;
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
    const analysis = await analyzeWebsite(derivedBusinessName, website, scrapedText);

    // 3. Generate high-converting cold email (incorporates Founder Mrityy Dev & mritify.online)
    const { subject, body } = await generateEmailFromAnalysis(derivedBusinessName, website, analysis);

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
    logger.error('[TestMode] Error in dispatchTestEmail:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Internal server error while processing test email.',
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
    // 1. Run global user reply check
    await GmailMonitor.checkRepliesForUser(userId);

    // 2. Explicitly query Gmail for any unread/recent message from this specific email address
    const auth = await getAuthenticatedClient(userId);
    const gmail = google.gmail({ version: 'v1', auth });

    const searchRes = await gmail.users.messages.list({
      userId: 'me',
      q: `from:${email}`,
      maxResults: 5,
    });

    const messages = searchRes.data.messages || [];
    let detectedReply: { snippet: string; messageId: string } | null = null;

    if (messages.length > 0 && messages[0]?.id) {
      // Fetch latest message details using valid Gmail API format 'full'
      const msgDetails = await gmail.users.messages.get({
        userId: 'me',
        id: messages[0].id,
        format: 'full',
      });

      let extractedText = msgDetails.data.snippet || '';

      // Try to extract plaintext body if present
      if (msgDetails.data.payload?.parts) {
        for (const part of msgDetails.data.payload.parts) {
          if (part.mimeType === 'text/plain' && part.body?.data) {
            const decoded = Buffer.from(part.body.data, 'base64').toString('utf-8');
            if (decoded.trim()) {
              const splitArr = decoded.split(/\r?\nOn .* wrote:/i);
              extractedText = (splitArr[0] || decoded).trim();
              break;
            }
          }
        }
      } else if (msgDetails.data.payload?.body?.data) {
        const decoded = Buffer.from(msgDetails.data.payload.body.data, 'base64').toString('utf-8');
        if (decoded.trim()) {
          const splitArr = decoded.split(/\r?\nOn .* wrote:/i);
          extractedText = (splitArr[0] || decoded).trim();
        }
      }

      detectedReply = {
        snippet: extractedText || msgDetails.data.snippet || '',
        messageId: messages[0]?.id || '',
      };
    }

    // 3. If a reply was found directly via search, ensure it's evaluated for Calendly meeting intent
    if (detectedReply && detectedReply.snippet) {
      const now = new Date().toISOString();
      const snippet = detectedReply.snippet;

      // Analyze intent via Groq AI
      const aiResponse = await generateAIResponse(
        `The prospect (${email}) replied to our outreach email. Here is their reply: "${snippet}". 
If they express interest in a call, meeting, demo, or discussing further, output exactly "INTENT: MEETING" on the first line, followed by a proposed polite reply. 
If they explicitly decline or say remove/unsubscribe, output "INTENT: REJECTED". 
Otherwise, generate a helpful consultative reply answering their query.`
      );

      let bookingUrl = '';
      let meetingBooked = false;

      if (aiResponse.includes('INTENT: MEETING')) {
        try {
          const currentUser = await CalendlyService.getCurrentUser();
          const eventTypes = await CalendlyService.getEventTypes(currentUser.uri);
          if (eventTypes && eventTypes.length > 0 && eventTypes[0]?.uri) {
            bookingUrl = await CalendlyService.createSingleUseSchedulingLink(eventTypes[0].uri);
          } else {
            bookingUrl = 'https://calendly.com/mritunjaydevv/30min';
          }
        } catch (calErr: any) {
          logger.warn(`[TestMode] Calendly error, fallback to default link: ${calErr.message}`);
          bookingUrl = 'https://calendly.com/mritunjaydevv/30min';
        }

        // Send meeting scheduling reply email to the client/prospect
        const replyHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; font-size: 15px;">
  <p style="margin-bottom: 14px;">Hi,</p>
  <p style="margin-bottom: 14px;">
    Thank you for getting back to me! I would be delighted to walk you through the free 10-minute video audit and share our redesign recommendations for your website.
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

        let replySent = false;
        try {
          const provider = new GmailProvider();
          const sendRes = await provider.sendEmail({
            userId,
            toEmail: email,
            subject: 'Re: Quick call regarding your website audit',
            htmlBody: replyHtml,
            campaignId: spreadsheetId,
            leadId: `test-lead-${rowIndex}`,
            rowIndex: Number(rowIndex),
          });
          replySent = sendRes.success;
          logger.info(`[TestMode] Sent meeting scheduling reply email to ${email}: success=${sendRes.success}`);
        } catch (sendErr: any) {
          logger.warn(`[TestMode] Failed to send meeting reply email: ${sendErr.message}`);
        }

        // Set status to Meeting Requested (waiting for client to book on Calendly)
        await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
          { range: 'X', values: [['Reply Received']] },
          { range: 'Y', values: [[now]] },
          { range: 'Z', values: [['Meeting Link Sent']] },
          { range: 'AE', values: [['Meeting Requested']] },
          { range: 'AF', values: [[bookingUrl]] },
          { range: 'AI', values: [[now]] },
        ]);

        meetingBooked = true;

        io.to(userId).emit('lead:meeting_link_sent', {
          campaignId: spreadsheetId,
          leadId: `row-${rowIndex}`,
          email,
          link: bookingUrl,
          status: 'Meeting Requested',
        });
      } else if (aiResponse.includes('INTENT: REJECTED')) {
        await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
          { range: 'X', values: [['Reply Received']] },
          { range: 'Y', values: [[now]] },
          { range: 'Z', values: [['Not Interested']] },
          { range: 'AE', values: [['No Meeting']] },
          { range: 'AI', values: [[now]] },
        ]);
      } else {
        await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
          { range: 'X', values: [['Reply Received']] },
          { range: 'Y', values: [[now]] },
          { range: 'Z', values: [['Replied']] },
          { range: 'AI', values: [[now]] },
        ]);
      }

      res.json({
        success: true,
        replied: true,
        snippet,
        intent: meetingBooked ? 'MEETING' : aiResponse.includes('INTENT: REJECTED') ? 'REJECTED' : 'QUESTION',
        meetingStatus: meetingBooked ? 'Meeting Requested' : 'No Meeting',
        calendlyUrl: bookingUrl,
        replyEmailSent: true,
        aiResponse,
      });
      return;
    }

    // 4. If no new message was detected in this call, check current CRM Sheet row status
    const leads = await getSheetLeads(userId, spreadsheetId);
    const rowLead = leads.find((l) => l.sheet_row_index === Number(rowIndex));

    const isReplied = rowLead?.reply_status === 'Reply Received';
    const isMeetingBooked = rowLead?.meeting_status === 'Calendly Booked';
    const isMeetingRequested = rowLead?.meeting_status === 'Meeting Requested';

    res.json({
      success: true,
      replied: isReplied,
      intent: isMeetingBooked || isMeetingRequested ? 'MEETING' : isReplied ? 'REPLIED' : 'NONE',
      calendlyUrl: rowLead?.calendly_booking || '',
      replyStatus: rowLead?.reply_status || 'No Reply',
      meetingStatus: rowLead?.meeting_status || 'No Meeting',
      message: isReplied
        ? 'Reply is already tracked in Google Sheets.'
        : 'No reply detected from this email in your Gmail inbox yet.',
    });
  } catch (err: any) {
    logger.error('[TestMode] Error in checkInboxReply:', err);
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
    const now = new Date().toISOString();
    logger.info(`[TestMode] Simulating prospect reply for ${email}: "${replyText}"`);

    // 1. Update Sheet row to Reply Received
    await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
      { range: 'X', values: [['Reply Received']] },
      { range: 'Y', values: [[now]] },
      { range: 'Z', values: [['Processing']] },
      { range: 'AI', values: [[now]] },
    ]);

    io.to(userId).emit('lead:replied', {
      campaignId: spreadsheetId,
      leadId: `row-${rowIndex}`,
      email,
      snippet: replyText,
    });

    // 2. Analyze intent with Groq AI
    const aiResponse = await generateAIResponse(
      `The prospect (${email}) replied to our outreach email. Here is their reply: "${replyText}". 
If they express interest in a call, meeting, demo, or discussing further, output exactly "INTENT: MEETING" on the first line, followed by a proposed polite reply. 
If they explicitly decline or say remove/unsubscribe, output "INTENT: REJECTED". 
Otherwise, generate a helpful consultative reply answering their query.`
    );

    let bookingUrl = '';
    let intent = 'QUESTION';

    if (aiResponse.includes('INTENT: MEETING')) {
      intent = 'MEETING';
      try {
        const currentUser = await CalendlyService.getCurrentUser();
        const eventTypes = await CalendlyService.getEventTypes(currentUser.uri);
        if (eventTypes && eventTypes.length > 0 && eventTypes[0]?.uri) {
          bookingUrl = await CalendlyService.createSingleUseSchedulingLink(eventTypes[0].uri);
        } else {
          bookingUrl = 'https://calendly.com/mritunjaydevv/30min';
        }
      } catch (calErr: any) {
        logger.warn(`[TestMode] Calendly generation fallback: ${calErr.message}`);
        bookingUrl = 'https://calendly.com/mritunjaydevv/30min';
      }

      // Send email to the prospect with the booking link
      const replyHtml = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; font-size: 15px;">
  <p style="margin-bottom: 14px;">Hi,</p>
  <p style="margin-bottom: 14px;">
    Thank you for getting back to me! I would be delighted to walk you through the free 10-minute video audit and share our redesign recommendations for your website.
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
          toEmail: email,
          subject: 'Re: Quick call regarding your website audit',
          htmlBody: replyHtml,
          campaignId: spreadsheetId,
          leadId: `test-lead-${rowIndex}`,
          rowIndex: Number(rowIndex),
        });
      } catch (sendErr: any) {
        logger.warn(`[TestMode] Failed to send simulated meeting reply email: ${sendErr.message}`);
      }

      await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
        { range: 'AE', values: [['Meeting Requested']] },
        { range: 'AF', values: [[bookingUrl]] },
        { range: 'Z', values: [['Meeting Link Sent']] },
        { range: 'AI', values: [[new Date().toISOString()]] },
      ]);

      io.to(userId).emit('lead:meeting_link_sent', {
        campaignId: spreadsheetId,
        leadId: `row-${rowIndex}`,
        email,
        link: bookingUrl,
        status: 'Meeting Requested',
      });
    } else if (aiResponse.includes('INTENT: REJECTED')) {
      intent = 'REJECTED';
      await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
        { range: 'Z', values: [['Not Interested']] },
        { range: 'AE', values: [['No Meeting']] },
        { range: 'AI', values: [[new Date().toISOString()]] },
      ]);
    } else {
      intent = 'QUESTION';
      await updateSheetRowColumns(userId, spreadsheetId, Number(rowIndex), [
        { range: 'Z', values: [['Replied']] },
        { range: 'AI', values: [[new Date().toISOString()]] },
      ]);
    }

    res.json({
      success: true,
      intent,
      replyText,
      calendlyUrl: bookingUrl,
      meetingStatus: intent === 'MEETING' ? 'Meeting Requested' : 'No Meeting',
      replyEmailSent: intent === 'MEETING',
      aiResponse,
      spreadsheetId,
      rowIndex: Number(rowIndex),
    });
  } catch (err: any) {
    logger.error('[TestMode] Error in simulateReply:', err);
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
    logger.error('[TestMode] Error in confirmMeetingBooking:', err);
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
    logger.error('[TestMode] Error in getTestStatus:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}
