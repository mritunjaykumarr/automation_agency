import { google } from 'googleapis';
import { getAuthenticatedClient } from './googleAuth';
import { supabase } from './supabase';
import { logger } from '../utils/logger';

export const CRM_HEADERS = [
  'Company Name',           // A (0)
  'Business Name',          // B (1)
  'Website',                // C (2)
  'Email',                  // D (3)
  'Phone',                  // E (4)
  'Search Keyword',         // F (5)
  'Google Query',           // G (6)
  'Country',                // H (7)
  'Date Collected',         // I (8)
  'Status',                 // J (9) - Scraping / Overall Status
  'AI Analysis Status',     // K (10) - Pending, Analyzing, Completed, Failed
  'Email Generation Status',// L (11) - Pending, Generating, Ready, Failed
  'Email Status',           // M (12) - Pending, Queued, Sent, Blocked, Failed
  'Email Sent',             // N (13) - Yes / No
  'Sent Time',              // O (14)
  'Delivery Status',        // P (15) - Not Sent, Queued, Delivered, Blocked, Failed
  'Delivered Time',         // Q (16)
  'Open Status',            // R (17) - Unopened, Opened
  'Open Count',             // S (18)
  'First Open Time',        // T (19)
  'Last Open Time',         // U (20)
  'Click Status',           // V (21) - Not Clicked, Clicked
  'Click Count',            // W (22)
  'Reply Status',           // X (23) - No Reply, Reply Received
  'Reply Time',             // Y (24)
  'AI Reply Status',        // Z (25) - Pending, Processing, Replied, Failed
  'Conversation Status',    // AA (26)
  'Follow-up Status',       // AB (27) - Pending, Scheduled, Sent, None
  'Follow-up Count',        // AC (28)
  'Last Follow-up Date',    // AD (29)
  'Meeting Status',         // AE (30) - No Meeting, Meeting Requested, Calendly Booked
  'Calendly Booking',       // AF (31)
  'Campaign ID',            // AG (32)
  'Send Error / Message',   // AH (33)
  'Last Updated',           // AI (34)
  'Generated Email Subject',// AJ (35)
  'Generated Email Body',   // AK (36)
  'AI Website Analysis',    // AL (37)
];

// In-memory cache to prevent Google Sheets 60 req/min quota exhaustion
interface CacheEntry<T> {
  data: T;
  expiry: number;
}
const leadsCache = new Map<string, CacheEntry<any[]>>();
const campaignsCache = new Map<string, CacheEntry<any[]>>();

export function invalidateSheetCache(spreadsheetId?: string) {
  if (spreadsheetId) {
    for (const key of leadsCache.keys()) {
      if (key.includes(spreadsheetId)) {
        leadsCache.delete(key);
      }
    }
  } else {
    leadsCache.clear();
  }
  campaignsCache.clear();
}

/**
 * Creates a new Live CRM Google Sheet with all tracking columns.
 */
export async function createLiveCRMSheet(userId: string, campaignId: string) {
  try {
    const auth = await getAuthenticatedClient(userId);
    const sheets = google.sheets({ version: 'v4', auth });
    const today = new Date().toISOString().split('T')[0];

    const createResponse = await sheets.spreadsheets.create({
      requestBody: {
        properties: {
          title: `Live CRM Tracker - ${campaignId} - ${today}`,
        },
      },
      fields: 'spreadsheetId,spreadsheetUrl',
    });

    const spreadsheetId = createResponse.data.spreadsheetId;
    const spreadsheetUrl = createResponse.data.spreadsheetUrl;

    if (!spreadsheetId) {
      throw new Error('Failed to retrieve spreadsheet ID from Google Sheets API');
    }

    // Insert headers
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: 'Sheet1!A1',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [CRM_HEADERS],
      },
    });

    invalidateSheetCache();
    return { spreadsheetId, spreadsheetUrl };
  } catch (err: any) {
    logger.error('Error creating CRM Sheet:', err);
    throw new Error(`Google Sheets integration failed: ${err.message}`);
  }
}

/**
 * Syncs a full lead row to the Live CRM Google Sheet based on sheet_row_index.
 */
export async function syncLeadToSheet(userId: string, lead: any) {
  try {
    if (!lead.spreadsheet_id || !lead.sheet_row_index) {
      return;
    }

    const auth = await getAuthenticatedClient(userId);
    const sheets = google.sheets({ version: 'v4', auth });

    const isEmailSent = lead.email_status === 'Sent';
    const emailSentCol = isEmailSent ? 'Yes' : 'No';

    const rowValues = [
      lead.company_name || 'N/A',                                    // A (0)
      lead.business_name || 'N/A',                                   // B (1)
      lead.website || 'N/A',                                         // C (2)
      lead.email || 'N/A',                                           // D (3)
      lead.contact_phone || 'N/A',                                   // E (4)
      lead.search_keyword || 'N/A',                                  // F (5)
      lead.google_query || 'N/A',                                    // G (6)
      lead.country || 'N/A',                                         // H (7)
      lead.date_collected ? new Date(lead.date_collected).toISOString() : 'N/A', // I (8)
      lead.status || 'Completed',                                    // J (9)
      lead.ai_analysis_status || lead.ai_status || 'Pending',        // K (10)
      lead.email_generation_status || 'Pending',                     // L (11)
      lead.email_status || 'Pending',                                // M (12)
      emailSentCol,                                                  // N (13)
      lead.sent_time ? new Date(lead.sent_time).toISOString() : '',  // O (14)
      lead.delivery_status || 'Not Sent',                            // P (15)
      lead.delivered_time ? new Date(lead.delivered_time).toISOString() : '', // Q (16)
      lead.open_status || 'Unopened',                                // R (17)
      lead.open_count || 0,                                          // S (18)
      lead.first_open_time ? new Date(lead.first_open_time).toISOString() : '', // T (19)
      lead.last_open_time ? new Date(lead.last_open_time).toISOString() : '',   // U (20)
      lead.click_status || 'Not Clicked',                            // V (21)
      lead.click_count || 0,                                         // W (22)
      lead.reply_status || 'No Reply',                               // X (23)
      lead.reply_time ? new Date(lead.reply_time).toISOString() : '', // Y (24)
      lead.ai_reply_status || 'Pending',                             // Z (25)
      lead.conversation_status || 'Pending',                         // AA (26)
      lead.follow_up_status || 'None',                               // AB (27)
      lead.follow_up_count || 0,                                     // AC (28)
      lead.last_follow_up_date ? new Date(lead.last_follow_up_date).toISOString() : '', // AD (29)
      lead.meeting_status || 'No Meeting',                           // AE (30)
      lead.calendly_booking || '',                                   // AF (31)
      lead.campaign_id || '',                                        // AG (32)
      lead.error_message || '',                                      // AH (33)
      new Date().toISOString(),                                      // AI (34)
      lead.generated_email_subject || '',                            // AJ (35)
      lead.generated_email_body || '',                               // AK (36)
      lead.ai_analysis || lead.scraped_text || '',                   // AL (37)
    ];

    const rowIndex = lead.sheet_row_index;
    const range = `Sheet1!A${rowIndex}:AL${rowIndex}`;

    let success = false;
    let attempts = 0;
    while (!success && attempts < 4) {
      try {
        await sheets.spreadsheets.values.update({
          spreadsheetId: lead.spreadsheet_id,
          range,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: [rowValues] },
        });
        success = true;
      } catch (apiErr: any) {
        if (apiErr.code === 429) {
          attempts++;
          const waitTime = Math.pow(2, attempts) * 1000;
          await new Promise((res) => setTimeout(res, waitTime));
        } else {
          throw apiErr;
        }
      }
    }

    invalidateSheetCache(lead.spreadsheet_id);
    logger.info(`Synced lead to Google Sheet ${lead.spreadsheet_id} row ${rowIndex}`);
  } catch (err: any) {
    logger.error(`Error syncing lead to sheet:`, err.message || err);
  }
}

/**
 * Retrieves all spreadsheets matching "Live CRM Tracker -" for the user with caching
 */
export async function getCampaignSheets(userId: string) {
  const cached = campaignsCache.get(userId);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  try {
    const auth = await getAuthenticatedClient(userId);
    const drive = google.drive({ version: 'v3', auth });

    const res = await drive.files.list({
      q: "name contains 'Live CRM Tracker - ' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
      fields: 'files(id, name, createdTime, modifiedTime)',
      orderBy: 'createdTime desc',
      pageSize: 20,
    });

    const files = res.data.files || [];
    const campaigns: any[] = [];
    const sheets = google.sheets({ version: 'v4', auth });

    for (const file of files) {
      if (!file.name || !file.id) continue;

      const parts = file.name.split(' - ');
      let name = file.name;
      if (parts.length >= 3) {
        name = parts.slice(1, parts.length - 1).join(' - ') || parts.slice(1).join(' - ');
      }

      let totalLeads = 0;
      let validEmails = 0;
      let aiCompleted = 0;
      let emailsGenerated = 0;
      let emailsSent = 0;
      let emailsBlocked = 0;
      let repliesReceived = 0;
      let meetingsScheduled = 0;
      let meetingsRequested = 0;
      let errorOccurred = false;
      let sendLimitReached = false;
      let lastErrorMessage = '';

      // Check cached leads for this sheet first
      const cachedLeads = leadsCache.get(file.id);
      if (cachedLeads && Date.now() < cachedLeads.expiry) {
        const rows = cachedLeads.data;
        totalLeads = rows.length;
        for (const lead of rows) {
          if (lead.email && lead.email !== 'N/A') validEmails++;
          if (lead.ai_status === 'Completed' || lead.ai_analysis_status === 'Completed') aiCompleted++;
          if (lead.email_generation_status === 'Ready' || lead.email_generation_status === 'Completed' || lead.generated_email_subject) emailsGenerated++;
          if (lead.email_status === 'Sent') emailsSent++;
          if (lead.email_status === 'Blocked' || (lead.error_message && lead.error_message.toLowerCase().includes('limit'))) {
            emailsBlocked++;
            sendLimitReached = true;
            lastErrorMessage = lead.error_message;
          }
          if (lead.reply_status === 'Reply Received' || lead.reply_status === 'Replied') repliesReceived++;
          if (lead.meeting_status === 'Calendly Booked') meetingsScheduled++;
          if (lead.meeting_status === 'Meeting Requested') meetingsRequested++;
        }
      } else {
        try {
          const sheetRes = await sheets.spreadsheets.values.get({
            spreadsheetId: file.id,
            range: 'Sheet1!A2:AL',
          });
          const rows = sheetRes.data.values || [];
          totalLeads = rows.length;

          for (const row of rows) {
            const email = row[3];
            const aiStatus = row[10];
            const emailGenStatus = row[11];
            const emailStatus = row[12];
            const replyStatus = row[23];
            const meetingStatus = row[30];
            const errorMsg = row[33] || '';
            const subject = row[35];

            if (email && email !== 'N/A') validEmails++;
            if (aiStatus === 'Completed') aiCompleted++;
            if (emailGenStatus === 'Ready' || emailGenStatus === 'Completed' || subject) emailsGenerated++;
            if (emailStatus === 'Sent') emailsSent++;
            if (emailStatus === 'Blocked' || errorMsg.toLowerCase().includes('limit')) {
              emailsBlocked++;
              sendLimitReached = true;
              lastErrorMessage = errorMsg;
            }
            if (replyStatus === 'Reply Received' || replyStatus === 'Replied') repliesReceived++;
            if (meetingStatus === 'Calendly Booked') meetingsScheduled++;
            if (meetingStatus === 'Meeting Requested') meetingsRequested++;
          }
        } catch (err: any) {
          logger.warn(`Error reading sheet ${file.id}: ${err.message}`);
          errorOccurred = true;
        }
      }

      // Compute individual stage statuses
      const scrapingStatus = totalLeads > 0 ? 'Completed' : 'Pending';
      const aiStatus = aiCompleted >= totalLeads && totalLeads > 0 ? 'Completed' : aiCompleted > 0 ? 'Running' : 'Pending';
      const emailGenStatus = emailsGenerated >= validEmails && validEmails > 0 ? 'Completed' : emailsGenerated > 0 ? 'Running' : 'Pending';
      const emailCampStatus = sendLimitReached ? 'Blocked' : emailsSent >= validEmails && validEmails > 0 ? 'Completed' : emailsSent > 0 ? 'Running' : 'Pending';

      // Dynamic next pending stage determination
      let nextStage = 'AI Analysis';
      let nextActionLabel = 'Run AI Analysis';

      if (scrapingStatus === 'Pending') {
        nextStage = 'Scraping';
        nextActionLabel = 'Start Scraping';
      } else if (aiStatus !== 'Completed') {
        nextStage = 'AI Analysis';
        nextActionLabel = 'Run AI Analysis';
      } else if (emailGenStatus !== 'Completed') {
        nextStage = 'Email Generation';
        nextActionLabel = 'Generate Emails';
      } else if (emailCampStatus !== 'Completed') {
        nextStage = 'Email Campaign';
        nextActionLabel = sendLimitReached ? 'Resume Campaign (Limit Reached)' : 'Run Email Campaign';
      } else if (repliesReceived === 0) {
        nextStage = 'Reply Monitoring';
        nextActionLabel = 'Check Replies';
      } else if (meetingsScheduled > 0) {
        nextStage = 'Completed';
        nextActionLabel = 'Meeting Scheduled';
      } else {
        nextStage = 'Meetings';
        nextActionLabel = meetingsRequested > 0 ? 'Awaiting Client Booking' : 'Check Replies';
      }

      campaigns.push({
        id: file.id,
        name: name,
        country: '',
        keywords: '',
        status: sendLimitReached ? 'Limit Reached' : errorOccurred ? 'Rate Limited' : 'Active',
        spreadsheet_id: file.id,
        total_leads: totalLeads,
        valid_emails: validEmails,
        invalid_emails: 0,
        duplicate_emails: 0,
        ai_pending: Math.max(0, totalLeads - aiCompleted),
        ai_completed: aiCompleted,
        emails_generated: emailsGenerated,
        emails_sent: emailsSent,
        emails_blocked: emailsBlocked,
        emails_remaining: Math.max(0, validEmails - emailsSent),
        replies_received: repliesReceived,
        meetings_scheduled: meetingsScheduled,
        meetings_requested: meetingsRequested,
        scraping_status: scrapingStatus,
        ai_status: aiStatus,
        email_generation_status: emailGenStatus,
        email_campaign_status: emailCampStatus,
        reply_status: repliesReceived > 0 ? 'Replied' : 'Pending',
        meeting_status: meetingsScheduled > 0 ? 'Booked' : meetingsRequested > 0 ? 'Link Sent' : 'Pending',
        next_stage: nextStage,
        next_action_label: nextActionLabel,
        send_limit_reached: sendLimitReached,
        last_error_message: lastErrorMessage,
        created_at: file.createdTime || new Date().toISOString(),
        updated_at: file.modifiedTime || new Date().toISOString(),
      });
    }

    campaignsCache.set(userId, { data: campaigns, expiry: Date.now() + 20000 }); // Cache for 20s
    return campaigns;
  } catch (err: any) {
    logger.error('Error fetching campaign sheets:', err);
    const stale = campaignsCache.get(userId);
    if (stale) return stale.data;
    throw err;
  }
}

/**
 * Retrieves leads from a specific spreadsheet with smart caching
 */
export async function getSheetLeads(userId: string, spreadsheetId: string) {
  const cached = leadsCache.get(spreadsheetId);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  try {
    const auth = await getAuthenticatedClient(userId);
    const sheets = google.sheets({ version: 'v4', auth });

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Sheet1!A2:AL',
    });

    const rows = res.data.values || [];
    const leads = rows.map((row, idx) => {
      const rowIndex = idx + 2;
      return {
        id: `row-${rowIndex}`,
        sheet_row_index: rowIndex,
        company_name: row[0] || '',
        business_name: row[1] || '',
        website: row[2] || '',
        email: row[3] || '',
        contact_phone: row[4] || '',
        search_keyword: row[5] || '',
        google_query: row[6] || '',
        country: row[7] || '',
        date_collected: row[8] || '',
        status: row[9] || 'Completed',
        ai_analysis_status: row[10] || 'Pending',
        ai_status: row[10] || 'Pending',
        email_generation_status: row[11] || (row[35] ? 'Ready' : 'Pending'),
        email_status: row[12] || 'Pending',
        email_sent: row[13] || 'No',
        sent_time: row[14] || '',
        delivery_status: row[15] || 'Not Sent',
        delivered_time: row[16] || '',
        open_status: row[17] || 'Unopened',
        open_count: parseInt(row[18] || '0', 10),
        first_open_time: row[19] || '',
        last_open_time: row[20] || '',
        click_status: row[21] || 'Not Clicked',
        click_count: parseInt(row[22] || '0', 10),
        reply_status: row[23] || 'No Reply',
        reply_time: row[24] || '',
        ai_reply_status: row[25] || 'Pending',
        conversation_status: row[26] || 'Pending',
        follow_up_status: row[27] || 'None',
        follow_up_count: parseInt(row[28] || '0', 10),
        last_follow_up_date: row[29] || '',
        meeting_status: row[30] || 'No Meeting',
        calendly_booking: row[31] || '',
        campaign_id: row[32] || spreadsheetId,
        error_message: row[33] || '',
        last_updated: row[34] || '',
        generated_email_subject: row[35] || '',
        generated_email_body: row[36] || '',
        ai_analysis: row[37] || '',
      };
    });

    leadsCache.set(spreadsheetId, { data: leads, expiry: Date.now() + 30000 }); // Cache for 30s
    return leads;
  } catch (err: any) {
    logger.error('Error fetching sheet leads:', err.message);
    const stale = leadsCache.get(spreadsheetId);
    if (stale) {
      logger.warn(`Serving stale cache for sheet ${spreadsheetId}`);
      return stale.data;
    }
    throw err;
  }
}

/**
 * Updates specific columns for a row in a spreadsheet and invalidates cache
 */
export async function updateSheetRowColumns(
  userId: string,
  spreadsheetId: string,
  rowIndex: number,
  updates: { range: string; values: any[][] }[],
) {
  try {
    const auth = await getAuthenticatedClient(userId);
    const sheets = google.sheets({ version: 'v4', auth });

    const data = updates.map((u) => ({
      range: `Sheet1!${u.range}${rowIndex}`,
      values: u.values,
    }));

    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data,
      },
    });

    invalidateSheetCache(spreadsheetId);
  } catch (err: any) {
    logger.error(`Error updating sheet ${spreadsheetId} row ${rowIndex}:`, err.message);
    throw err;
  }
}

/**
 * Appends a new lead record to the end of a spreadsheet and returns the new row index
 */
export async function appendLeadToSheet(
  userId: string,
  spreadsheetId: string,
  leadData: any
): Promise<number> {
  const auth = await getAuthenticatedClient(userId);
  const sheets = google.sheets({ version: 'v4', auth });

  // Read existing rows in Column A to determine the next row index
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Sheet1!A:A',
  });
  const rowCount = res.data.values ? res.data.values.length : 1;
  const rowIndex = rowCount + 1;

  const isEmailSent = leadData.email_status === 'Sent';
  const emailSentCol = isEmailSent ? 'Yes' : 'No';

  const rowValues = [
    leadData.company_name || 'N/A',                                    // A (0)
    leadData.business_name || 'N/A',                                   // B (1)
    leadData.website || 'N/A',                                         // C (2)
    leadData.email || 'N/A',                                           // D (3)
    leadData.contact_phone || 'N/A',                                   // E (4)
    leadData.search_keyword || 'Test Mode',                            // F (5)
    leadData.google_query || 'Test Mode Query',                        // G (6)
    leadData.country || 'Test Region',                                 // H (7)
    new Date().toISOString(),                                          // I (8)
    leadData.status || 'Completed',                                    // J (9)
    leadData.ai_analysis_status || 'Completed',                        // K (10)
    leadData.email_generation_status || 'Ready',                       // L (11)
    leadData.email_status || 'Sent',                                   // M (12)
    emailSentCol,                                                      // N (13)
    leadData.sent_time || new Date().toISOString(),                    // O (14)
    leadData.delivery_status || 'Delivered',                           // P (15)
    new Date().toISOString(),                                          // Q (16)
    leadData.open_status || 'Unopened',                                // R (17)
    0,                                                                 // S (18)
    '',                                                                // T (19)
    '',                                                                // U (20)
    leadData.click_status || 'Not Clicked',                            // V (21)
    0,                                                                 // W (22)
    leadData.reply_status || 'No Reply',                               // X (23)
    leadData.reply_time || '',                                         // Y (24)
    leadData.ai_reply_status || 'Pending',                             // Z (25)
    leadData.conversation_status || 'Pending',                         // AA (26)
    leadData.follow_up_status || 'None',                               // AB (27)
    0,                                                                 // AC (28)
    '',                                                                // AD (29)
    leadData.meeting_status || 'No Meeting',                           // AE (30)
    leadData.calendly_booking || '',                                   // AF (31)
    spreadsheetId,                                                     // AG (32)
    '',                                                                // AH (33)
    new Date().toISOString(),                                          // AI (34)
    leadData.generated_email_subject || '',                            // AJ (35)
    leadData.generated_email_body || '',                               // AK (36)
    leadData.ai_analysis || '',                                        // AL (37)
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'Sheet1!A:AL',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [rowValues],
    },
  });

  invalidateSheetCache(spreadsheetId);
  logger.info(`[GoogleSheetsService] Appended test lead to sheet ${spreadsheetId} at row ${rowIndex}`);
  return rowIndex;
}
