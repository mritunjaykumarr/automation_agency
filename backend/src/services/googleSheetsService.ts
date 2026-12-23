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

/**
 * Runs a Google API call and waits and retries on quota (429) and server errors.
 * Sheets allows about 60 writes per minute per user, so this is expected.
 */
export async function withGoogleRetry<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (err: any) {
      const status = Number(err?.code || err?.status || err?.response?.status);
      const retryable = status === 429 || status >= 500 || ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(err?.code);
      if (!retryable || attempt >= attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.min(30000, 2 ** attempt * 1000) + Math.random() * 500));
    }
  }
}

// In-memory cache to prevent Google Sheets 60 req/min quota exhaustion
interface CacheEntry<T> {
  data: T;
  expiry: number;
}
const leadsCache = new Map<string, CacheEntry<any[]>>();
const campaignsCache = new Map<string, CacheEntry<any[]>>();
// The version of a sheet that leadsCache holds (Google Drive's modifiedTime)
const sheetVersions = new Map<string, string>();
// Which lead a sheet row belongs to, to copy its status to My Leads
const rowEmails = new Map<string, string>();
// Loads in progress, so several screens asking at once cause one load
const campaignLoads = new Map<string, Promise<any[]>>();
let cacheGeneration = 0;

export function invalidateSheetCache(spreadsheetId?: string) {
  cacheGeneration++;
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
        // Named explicitly: accounts in other languages get e.g. "Hoja 1",
        // and every later read and write uses "Sheet1".
        sheets: [{ properties: { title: 'Sheet1', gridProperties: { rowCount: 5000, columnCount: CRM_HEADERS.length, frozenRowCount: 1 } } }],
      },
      fields: 'spreadsheetId,spreadsheetUrl',
    });

    const spreadsheetId = createResponse.data.spreadsheetId;
    const spreadsheetUrl = createResponse.data.spreadsheetUrl;

    if (!spreadsheetId) {
      throw new Error('Failed to retrieve spreadsheet ID from Google Sheets API');
    }

    // Insert headers
    await withGoogleRetry(() =>
      sheets.spreadsheets.values.update({
        spreadsheetId,
        range: 'Sheet1!A1:AL1',
        valueInputOption: 'RAW',
        requestBody: { values: [CRM_HEADERS] },
      }),
    );

    invalidateSheetCache();
    return { spreadsheetId, spreadsheetUrl };
  } catch (err: any) {
    logger.error(`Error creating CRM Sheet: ${err.message}`);
    throw new Error(`Google Sheets integration failed: ${err.message}`);
  }
}

/** Builds the 38 column values of one lead row (see CRM_HEADERS). */
function buildLeadRow(lead: any): (string | number)[] {
  const isEmailSent = lead.email_status === 'Sent';
  const emailSentCol = isEmailSent ? 'Yes' : 'No';

  return [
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
}

/**
 * Writes the leads of one discovery run to its sheet in batches.
 *
 * Leads are queued and written together every few seconds. One request per
 * lead used up Google's write quota, and rows were then silently lost.
 */
export class SheetLeadWriter {
  private queue: any[] = [];
  private nextRow: number;
  private working: Promise<void> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private userId: string,
    private spreadsheetId: string,
    private log: (message: string) => void,
    private flushMs = 4000,
    startRow = 2, // Row 1 is the header.
  ) {
    this.nextRow = startRow;
  }

  public add(lead: any) {
    this.queue.push(lead);
    this.timer ??= setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.flushMs);
  }

  private flush(): Promise<void> {
    this.working = this.working.then(async () => {
      const batch = this.queue.slice(0, 200);
      if (batch.length === 0) return;
      try {
        const auth = await getAuthenticatedClient(this.userId);
        const sheets = google.sheets({ version: 'v4', auth });
        // A fixed range makes a retry overwrite the same rows instead of adding them twice.
        await withGoogleRetry(() =>
          sheets.spreadsheets.values.update({
            spreadsheetId: this.spreadsheetId,
            range: `Sheet1!A${this.nextRow}:AL${this.nextRow + batch.length - 1}`,
            valueInputOption: 'RAW',
            requestBody: { values: batch.map(buildLeadRow) },
          }),
        );
        this.nextRow += batch.length;
        this.queue.splice(0, batch.length);
        invalidateSheetCache(this.spreadsheetId);
      } catch (err: any) {
        // Kept in the queue, and tried again with the next batch.
        this.log(`Google Sheet write failed, will retry: ${err.message}`);
      }
    });
    return this.working;
  }

  /** Writes everything still queued. Returns how many leads could not be written. */
  public async finish(): Promise<number> {
    if (this.timer) clearTimeout(this.timer);
    for (let before = Infinity; this.queue.length > 0 && this.queue.length < before; ) {
      before = this.queue.length;
      await this.flush();
    }
    return this.queue.length;
  }
}

/**
 * The only leads a campaign may email: the text passed quality review, it was
 * not sent before, and the person has not answered or bounced.
 */
export function isReadyToSend(lead: any): boolean {
  return Boolean(
    lead.email &&
      lead.email !== 'N/A' &&
      lead.email_generation_status === 'Ready' &&
      lead.generated_email_subject &&
      lead.generated_email_body &&
      ['', 'Pending', 'Queued', 'Blocked'].includes(lead.email_status || '') &&
      lead.reply_status !== 'Reply Received',
  );
}

/**
 * Retrieves all spreadsheets matching "Live CRM Tracker -" for the user with caching
 */
export function getCampaignSheets(userId: string): Promise<any[]> {
  const active = campaignLoads.get(userId);
  if (active) return active;
  const load = loadCampaignSheets(userId).finally(() => campaignLoads.delete(userId));
  campaignLoads.set(userId, load);
  return load;
}

/** Reads a sheet only when it changed since the last time. */
async function leadsForList(userId: string, file: { id: string; modifiedTime?: string | null }) {
  const key = `${userId}:${file.id}`;
  const cached = leadsCache.get(key);
  if (cached && file.modifiedTime && sheetVersions.get(key) === file.modifiedTime) return cached.data;
  if (cached) cached.expiry = 0;
  // Two attempts only: one busy sheet must not keep the whole list waiting.
  const leads = await getSheetLeads(userId, file.id, 2);
  if (file.modifiedTime) sheetVersions.set(key, file.modifiedTime);
  return leads;
}

async function loadCampaignSheets(userId: string): Promise<any[]> {
  const cached = campaignsCache.get(userId);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  try {
    const auth = await getAuthenticatedClient(userId);
    const drive = google.drive({ version: 'v3', auth });

    const generation = cacheGeneration;
    const res = await withGoogleRetry(() => drive.files.list({
      q: "name contains 'Live CRM Tracker - ' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
      fields: 'files(id, name, createdTime, modifiedTime)',
      orderBy: 'createdTime desc',
      pageSize: 30,
    }), 3);

    const files = res.data.files || [];
    const campaigns: any[] = [];

    // Read four sheets at a time. One after another took minutes with many campaigns.
    const loaded = new Map<string, any[] | null>();
    const waiting = files.filter((file) => file.id && file.name);
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let file = waiting.shift(); file; file = waiting.shift()) {
        try {
          loaded.set(file.id!, await leadsForList(userId, { id: file.id!, modifiedTime: file.modifiedTime ?? null }));
        } catch (err: any) {
          logger.warn(`Error reading sheet ${file.id}: ${err.message}`);
          loaded.set(file.id!, null);
        }
      }
    }));

    for (const file of files) {
      if (!file.name || !file.id) continue;

      const parts = file.name.split(' - ');
      let name = file.name;
      if (parts.length >= 3) {
        name = parts.slice(1, parts.length - 1).join(' - ') || parts.slice(1).join(' - ');
      }

      const rows = loaded.get(file.id) || [];
      const errorOccurred = !loaded.get(file.id);

      const count = (test: (lead: any) => unknown) => rows.filter((lead) => test(lead)).length;
      const hasEmail = (lead: any) => lead.email && lead.email !== 'N/A';
      const totalLeads = rows.length;
      const validEmails = count(hasEmail);
      // Only leads with an email are analysed; the rest are skipped and are not counted as analysed.
      const aiCompleted = count((l) => hasEmail(l) && l.ai_analysis_status === 'Completed');
      const aiSkipped = totalLeads - validEmails;
      const emailsGenerated = count((l) => ['Ready', 'Completed'].includes(l.email_generation_status));
      const needsReview = count((l) => l.email_generation_status === 'Manual Review');
      const emailsSent = count((l) => l.email_status === 'Sent' || l.email_status === 'Bounced');
      const emailsToSend = count(isReadyToSend);
      const blocked = rows.filter((l) => l.email_status === 'Blocked');
      const emailsBlocked = blocked.length;
      const sendLimitReached = emailsBlocked > 0;
      const lastErrorMessage = blocked[0]?.error_message || '';
      const repliesReceived = count((l) => l.reply_status === 'Reply Received' || l.reply_status === 'Replied');
      const meetingsScheduled = count((l) => l.meeting_status === 'Calendly Booked');
      const meetingsRequested = count((l) => l.meeting_status === 'Meeting Requested');

      // Work left for each step, counted the way each step picks its leads.
      const contacted = (l: any) => ['Sent', 'Sending', 'Bounced', 'Check Manually'].includes(l.email_status);
      const aiOpen = (l: any) => hasEmail(l) && ['', 'Pending', 'Failed', 'Analyzing'].includes(l.ai_analysis_status || '');
      // Writing counts only analysed leads; the rest are in the analysis count.
      const writeOpen = (l: any) => hasEmail(l) && !contacted(l) && l.ai_analysis_status === 'Completed' && ['', 'Pending', 'Generating', 'Failed'].includes(l.email_generation_status || '');
      const aiTodo = count(aiOpen);
      const aiFailed = count((l) => aiOpen(l) && l.ai_analysis_status === 'Failed');
      const writeTodo = count(writeOpen);
      const writeFailed = count((l) => writeOpen(l) && l.email_generation_status === 'Failed');

      // Compute individual stage statuses. Leads held for review count as
      // written, otherwise a campaign could never move past "Generate Emails".
      const written = emailsGenerated + needsReview;
      const scrapingStatus = totalLeads > 0 ? 'Completed' : 'Pending';
      // A step is done when it has nothing left to do (leads without an email need no AI).
      const aiStatus = totalLeads > 0 && aiTodo === 0 ? 'Completed' : aiCompleted > 0 ? 'In Progress' : 'Pending';
      // Writing is not done while leads with an email still wait for their analysis.
      const emailGenStatus = validEmails > 0 && writeTodo === 0 && aiTodo === 0 ? 'Completed' : written > 0 ? 'In Progress' : 'Pending';
      const emailCampStatus = sendLimitReached ? 'Blocked' : emailsToSend === 0 && emailsSent > 0 ? 'Completed' : emailsSent > 0 ? 'In Progress' : 'Pending';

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
        status: sendLimitReached ? 'Limit Reached' : errorOccurred ? 'Sheet Unavailable' : 'Active',
        spreadsheet_id: file.id,
        total_leads: totalLeads,
        valid_emails: validEmails,
        invalid_emails: 0,
        duplicate_emails: 0,
        ai_pending: Math.max(0, validEmails - aiCompleted),
        ai_skipped: aiSkipped,
        ai_todo: aiTodo,
        ai_failed: aiFailed,
        write_todo: writeTodo,
        write_failed: writeFailed,
        send_todo: emailsToSend,
        needs_review: needsReview,
        ai_completed: aiCompleted,
        emails_generated: emailsGenerated,
        emails_sent: emailsSent,
        emails_blocked: emailsBlocked,
        emails_remaining: emailsToSend,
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

    // Not cached when a row changed during loading, or the old numbers would stay visible.
    if (generation === cacheGeneration) campaignsCache.set(userId, { data: campaigns, expiry: Date.now() + 20000 });
    return campaigns;
  } catch (err: any) {
    logger.error(`Error fetching campaign sheets: ${err.message}`);
    const stale = campaignsCache.get(userId);
    if (stale) return stale.data;
    throw err;
  }
}

/**
 * Retrieves leads from a specific spreadsheet with smart caching
 */
export async function getSheetLeads(userId: string, spreadsheetId: string, attempts = 5) {
  // Keyed by user as well: a cached sheet must never be served to someone else.
  const cacheKey = `${userId}:${spreadsheetId}`;
  const cached = leadsCache.get(cacheKey);
  if (cached && Date.now() < cached.expiry) {
    return cached.data;
  }

  try {
    const auth = await getAuthenticatedClient(userId);
    const sheets = google.sheets({ version: 'v4', auth });

    const res = await withGoogleRetry(() =>
      sheets.spreadsheets.values.get({ spreadsheetId, range: 'Sheet1!A2:AL' }),
      attempts,
    );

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

    for (const lead of leads) {
      if (lead.email.includes('@')) rowEmails.set(`${cacheKey}:${lead.sheet_row_index}`, lead.email.toLowerCase().trim());
    }
    leadsCache.set(cacheKey, { data: leads, expiry: Date.now() + 30000 }); // Cache for 30s
    return leads;
  } catch (err: any) {
    logger.error(`Error fetching sheet leads: ${err.message}`);
    const stale = leadsCache.get(cacheKey);
    if (stale) {
      logger.warn(`Serving stale cache for sheet ${spreadsheetId}`);
      return stale.data;
    }
    throw err;
  }
}

const STATUS_COLUMNS: Record<string, string> = {
  K: 'ai_analysis_status', L: 'email_generation_status', M: 'email_status', O: 'sent_time',
  X: 'reply_status', Z: 'ai_reply_status', AE: 'meeting_status', AH: 'error_message',
};

/** Keeps the status in My Leads equal to the sheet. A failure here never stops a step. */
async function copyStatusToLead(userId: string, email: string | undefined, updates: { range: string; values: any[][] }[]) {
  if (!email) return;
  const patch: Record<string, unknown> = {};
  for (const { range, values } of updates) {
    const column = STATUS_COLUMNS[range];
    if (column) patch[column] = values[0]?.[0] || null;
  }
  if (Object.keys(patch).length === 0) return;
  try {
    // Case is ignored: an address saved as "Info@Site.com" is the same lead.
    const { error } = await supabase.from('leads').update(patch).eq('user_id', userId).ilike('email', email.trim().replace(/[\\%_]/g, (c) => `\\${c}`));
    if (error) logger.warn(`[LeadStatus] ${error.message}`);
  } catch (err: any) {
    logger.warn(`[LeadStatus] ${err.message}`);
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

    await withGoogleRetry(() =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        // RAW stores values exactly as given. With USER_ENTERED, "+44 20..." became
        // a number and scraped text starting with "=" ran as a formula.
        requestBody: { valueInputOption: 'RAW', data },
      }),
    );

    invalidateSheetCache(spreadsheetId);
    await copyStatusToLead(userId, rowEmails.get(`${userId}:${spreadsheetId}:${rowIndex}`), updates);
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
    valueInputOption: 'RAW',
    requestBody: {
      values: [rowValues],
    },
  });

  invalidateSheetCache(spreadsheetId);
  logger.info(`[GoogleSheetsService] Appended test lead to sheet ${spreadsheetId} at row ${rowIndex}`);
  return rowIndex;
}
