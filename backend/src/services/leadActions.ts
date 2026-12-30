import { aiLimitMessage, aiLimitResetAt, explainAiError } from './aiEngine';
import { io } from '../index';
import { supabase } from './supabase';
import { logger } from '../utils/logger';
import { accountSendingTracker } from './accountSendingTracker';
import { deliveryQueue } from './deliveryQueue';
import { syncStatuses } from './leadStore';
import { timeIn } from './sendWindow';
import { createLiveCRMSheet, getCampaignSheets, getSheetLeads, isReadyToSend, SheetLeadWriter } from './googleSheetsService';
import { pipelineOrchestrator } from './pipelineOrchestrator';
import { displayName, isDepartmentAddress } from './scraperExtraction';
import { isAIStageActive, runAIAnalysisForCampaign, runEmailGenerationForCampaign, stopAIStage, type StageSelection } from '../workers/aiWorker';

/**
 * Runs the outreach steps for the leads a user picked in My Leads.
 *
 * The steps themselves work on campaign sheets. This finds the sheet row of each
 * picked lead (or adds it to a "My Leads" sheet), then runs the normal step for
 * those rows only. Nothing else in those campaigns is touched or sent.
 */

/** 'all' = analyse, write, then queue the ready emails for sending. */
export type LeadAction = 'analyze' | 'write' | 'send' | 'all';

export interface LeadActionState {
  action: LeadAction;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  message: string;
  done: number;
  total: number;
  /** When queued emails start going out (ISO), if they wait for the leads' morning. */
  nextAt?: string | undefined;
}

interface Target {
  campaignId: string;
  row: any;
}

const states = new Map<string, LeadActionState>();
const stopRequested = new Set<string>();
const SHEET_NAME = 'My Leads';

export const getLeadActionState = (userId: string) => states.get(userId) || null;

function update(userId: string, patch: Partial<LeadActionState>) {
  const state = { ...states.get(userId)!, ...patch };
  states.set(userId, state);
  io.to(userId).emit('leads:action', state);
}

const CONTACTED = ['Sent', 'Sending', 'Bounced', 'Check Manually'];

/** When an address is in several sheets, the row that got furthest counts. */
function progressOf(row: any): number {
  if (CONTACTED.includes(row.email_status) || row.reply_status === 'Reply Received') return 5;
  if (row.email_generation_status === 'Ready') return 4;
  if (['Manual Review', 'Skipped'].includes(row.email_generation_status)) return 3;
  return row.ai_analysis_status === 'Completed' ? 2 : 1;
}

/** Finds the sheet row of each lead. `unreadable` holds leads whose sheet did not answer. */
export async function findRows(userId: string, leads: any[]) {
  const rows = new Map<string, Target>();
  const campaigns = await getCampaignSheets(userId);
  const failed = new Set(campaigns.filter((c) => c.status === 'Sheet Unavailable').map((c) => c.id));
  const wanted = new Set(leads.map((lead) => lead.email));
  const read = async (campaignId: string) => {
    for (const row of await getSheetLeads(userId, campaignId)) {
      const email = String(row.email || '').toLowerCase().trim();
      if (!wanted.has(email)) continue;
      const current = rows.get(email);
      if (!current || progressOf(row) > progressOf(current.row)) rows.set(email, { campaignId, row });
    }
  };
  for (const campaign of campaigns) if (!failed.has(campaign.id)) await read(campaign.id);

  // Leads from sheets too old to be in the campaign list
  const listed = new Set(campaigns.map((c) => c.id));
  const older = new Set(leads.filter((l) => l.spreadsheet_id && !listed.has(l.spreadsheet_id) && !rows.has(l.email)).map((l) => l.spreadsheet_id as string));
  for (const id of older) {
    try {
      await read(id);
    } catch (err: any) {
      const status = Number(err?.code || err?.status || err?.response?.status);
      if (![403, 404].includes(status)) failed.add(id); // a deleted sheet is simply gone
    }
  }
  const unreadable = leads.filter((l) => !rows.has(l.email) && failed.has(l.spreadsheet_id));
  return { rows, unreadable, campaigns };
}

/** Adds leads that are in no sheet yet to the user's "My Leads" sheet. */
async function addToSheet(userId: string, leads: any[], campaigns: any[]) {
  const existing = campaigns.find((c) => c.name === SHEET_NAME && c.status !== 'Sheet Unavailable' && c.total_leads + leads.length < 4500);
  const spreadsheetId: string = existing?.id || (await createLiveCRMSheet(userId, SHEET_NAME)).spreadsheetId;
  if (!existing) pipelineOrchestrator.setCampaignMode(spreadsheetId, 'manual', userId);

  const writer = new SheetLeadWriter(userId, spreadsheetId, (m) => logger.warn(`[LeadActions] ${m}`), 4000, (existing?.total_leads || 0) + 2);
  for (const lead of leads) {
    const name = displayName(lead.business_name, lead.website);
    writer.add({
      ...lead,
      business_name: name,
      company_name: name,
      website: lead.website || '',
      campaign_id: spreadsheetId,
      date_collected: lead.date_collected || lead.created_at,
      timestamp: lead.created_at,
      status: 'Email Found',
      ai_analysis_status: 'Pending',
      email_generation_status: 'Pending',
      email_status: 'Pending',
    });
  }
  if ((await writer.finish()) > 0) throw new Error('Google Sheets did not accept the leads. Please try again in a minute.');
  // A new sheet can be missing from Google's file list for a moment; this finds it anyway.
  for (const lead of leads) lead.spreadsheet_id = spreadsheetId;
  for (let i = 0; i < leads.length; i += 100) {
    await supabase.from('leads').update({ spreadsheet_id: spreadsheetId }).eq('user_id', userId).in('id', leads.slice(i, i + 100).map((l) => l.id));
  }
}

const group = (targets: Target[]) => {
  const campaigns = new Map<string, Set<number>>();
  for (const { campaignId, row } of targets) {
    if (!campaigns.has(campaignId)) campaigns.set(campaignId, new Set());
    campaigns.get(campaignId)!.add(row.sheet_row_index);
  }
  return campaigns;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Starts a step and returns at once. Progress is sent as "leads:action". */
export function startLeadAction(userId: string, leads: any[], action: LeadAction): LeadActionState {
  if (states.get(userId)?.status === 'running') throw Object.assign(new Error('Another step is still running. Wait for it or stop it first.'), { status: 409 });
  stopRequested.delete(userId);
  states.set(userId, { action, status: 'running', message: 'Preparing your leads', done: 0, total: leads.length });
  update(userId, {});
  void run(userId, leads, action).catch((err: any) => {
    logger.error(`[LeadActions] ${action} failed for ${userId}: ${err.message}`);
    update(userId, { status: 'failed', message: explainAiError(err) });
  });
  return states.get(userId)!;
}

export async function stopLeadAction(userId: string) {
  if (states.get(userId)?.status !== 'running') return;
  stopRequested.add(userId);
  for (const id of activeCampaigns.get(userId) || []) stopAIStage(id);
  update(userId, { message: 'Stopping after the current lead' });
}
const activeCampaigns = new Map<string, string[]>();

async function run(userId: string, selected: any[], action: LeadAction) {
  const notes: string[] = [];
  const withEmail = selected.filter((l) => l.email).map((l) => ({ ...l, email: String(l.email).toLowerCase().trim() }));
  if (withEmail.length < selected.length) notes.push(`${selected.length - withEmail.length} have no email address.`);

  // A press office or recruitment team cannot answer a business offer.
  const usable = action === 'send' ? withEmail : withEmail.filter((l) => !isDepartmentAddress(l.email));
  if (usable.length < withEmail.length) notes.push(`${withEmail.length - usable.length} skipped: the address belongs to a press, jobs or legal team.`);

  let { rows, unreadable, campaigns } = await findRows(userId, usable);
  if (unreadable.length) notes.push(`${unreadable.length} skipped: their Google Sheet could not be read.`);
  const contacted = usable.filter((l) => {
    const found = rows.get(l.email);
    return found ? progressOf(found.row) === 5 : CONTACTED.includes(l.email_status);
  });
  if (contacted.length) notes.push(`${contacted.length} were already emailed.`);
  const open = usable.filter((l) => !contacted.includes(l) && !unreadable.includes(l));

  if (action === 'send') {
    const sent = await queueSend(userId, open, rows, notes);
    return update(userId, { status: sent.stopped ? 'stopped' : 'completed', done: sent.queued, total: sent.queued, nextAt: sent.nextAt, message: [sent.message, ...notes].join(' ') });
  }

  const missing = open.filter((l) => !rows.has(l.email));
  if (missing.length && !stopRequested.has(userId)) {
    update(userId, { message: `Adding ${plural(missing.length, 'lead', 'leads')} to your "My Leads" sheet` });
    await addToSheet(userId, missing, campaigns);
    ({ rows } = await findRows(userId, open));
  }

  const targets = open.map((l) => rows.get(l.email)).filter((t): t is Target => Boolean(t));
  const toAnalyse = targets.filter((t) => t.row.ai_analysis_status !== 'Completed');
  const writes = action === 'write' || action === 'all';
  const toWrite = writes ? targets.filter((t) => progressOf(t.row) < 3) : [];
  const doneBefore = writes ? targets.length - toWrite.length : targets.length - toAnalyse.length;
  if (doneBefore) notes.push(`${doneBefore} were ${writes ? 'written' : 'analysed'} before.`);

  const step = async (label: string, work: Target[], job: (campaignId: string, userId: string, selection?: StageSelection) => Promise<unknown>) => {
    if (work.length === 0 || stopRequested.has(userId)) return;
    const campaignsToRun = group(work);
    activeCampaigns.set(userId, [...campaignsToRun.keys()]);
    let done = 0;
    update(userId, { message: label, done, total: work.length });
    for (const [campaignId, only] of campaignsToRun) {
      if (stopRequested.has(userId)) break;
      if (isAIStageActive(campaignId)) {
        notes.push('One campaign is busy with the same step in Collected Data, so its leads were left out.');
        continue;
      }
      await job(campaignId, userId, { rows: only, onLead: () => update(userId, { done: ++done }) });
    }
    activeCampaigns.delete(userId);
  };

  await step('Analysing websites', writes ? toAnalyse.filter((t) => toWrite.includes(t)) : toAnalyse, runAIAnalysisForCampaign);
  if (writes) await step('Writing emails', toWrite, runEmailGenerationForCampaign);

  // Count from the sheets what really happened.
  const after = (await findRows(userId, open)).rows;
  const result = (writes ? toWrite : toAnalyse).map((t) => after.get(String(t.row.email).toLowerCase().trim())?.row).filter(Boolean);
  // My leads shows the status from its own table: copy it once more for every lead handled.
  await syncStatuses(userId, result).catch((err: any) => logger.warn(`[LeadActions] Status copy failed: ${err.message}`));
  const count = (test: (row: any) => boolean) => result.filter(test).length;
  const summary: string[] = [];
  if (action === 'analyze') {
    summary.push(`${plural(count((r) => r.ai_analysis_status === 'Completed'), 'lead', 'leads')} analysed.`);
  } else {
    const review = count((r) => r.email_generation_status === 'Manual Review');
    summary.push(`${plural(count((r) => r.email_generation_status === 'Ready'), 'email is', 'emails are')} ready to send.`);
    if (review) summary.push(`${review} need your review.`);
  }
  const failures = result.filter((r) => r.ai_analysis_status === 'Failed' || r.email_generation_status === 'Failed');
  if (failures.length) summary.push(`${failures.length} failed and can be tried again (${String(failures[0].error_message).replace(/^(AI Error|Generation Error|Writing failed): /, '').slice(0, 160)}).`);
  const limitAt = aiLimitResetAt();
  if (limitAt) {
    const waiting = result.filter((r) => (writes ? !['Ready', 'Manual Review', 'Failed'].includes(r.email_generation_status) : r.ai_analysis_status !== 'Completed' && r.ai_analysis_status !== 'Failed')).length;
    summary.push(`${waiting ? `${plural(waiting, 'lead was', 'leads were')} not done yet. ` : ''}${aiLimitMessage(limitAt)}`);
  }
  const stopped = stopRequested.has(userId);
  if (action === 'all' && !stopped) {
    const sent = await queueSend(userId, open, after, [], true);
    return update(userId, { status: sent.stopped ? 'stopped' : 'completed', done: sent.queued, total: sent.queued, nextAt: sent.nextAt, message: [...summary, sent.message, ...new Set(notes)].join(' ') });
  }
  update(userId, { status: stopped ? 'stopped' : 'completed', message: [...(stopped ? ['Stopped.'] : []), ...summary, ...new Set(notes)].join(' ') });
}

/**
 * Queues the ready emails of these leads. They go out one by one, each in its
 * lead's send window. Only as many as the daily limit allows are queued, so
 * nothing is sent later unasked.
 */
async function queueSend(userId: string, open: any[], rows: Map<string, Target>, notes: string[], afterWriting = false) {
  const ready = open.map((l) => rows.get(l.email)).filter((t): t is Target => Boolean(t && isReadyToSend(t.row)));
  if (!afterWriting && ready.length < open.length) notes.push(`${open.length - ready.length} have no approved email yet. Write or review it first.`);
  if (ready.length === 0) return { queued: 0, stopped: false, nextAt: undefined, message: afterWriting ? 'Nothing to send.' : 'Nothing to send.' };

  const account = await accountSendingTracker.getAccountConfig(userId);
  const check = accountSendingTracker.canSend(account);
  if (!check.allowed) {
    if (afterWriting) return { queued: 0, stopped: false, nextAt: undefined, message: `Nothing was sent: ${check.reason || 'your daily sending limit is reached.'} The emails stay ready to send.` };
    throw new Error(check.reason || 'Your daily sending limit is reached.');
  }
  const room = Math.max(0, account.dailyLimit - account.emailsSentToday - deliveryQueue.waitingCount(userId));
  const batch = ready.slice(0, room);
  if (ready.length > batch.length) notes.unshift(`${ready.length - batch.length} are over your limit of ${account.dailyLimit} in 24 hours. They stay ready: send them tomorrow.`);
  if (stopRequested.has(userId)) return { queued: 0, stopped: true, nextAt: undefined, message: 'Stopped. Nothing was sent.' };
  for (const [campaignId, only] of group(batch)) await deliveryQueue.startCampaignDelivery(campaignId, userId, only);

  let message = batch.length ? `Sending ${plural(batch.length, 'email', 'emails')}, one every ${account.sendDelaySeconds} seconds.` : 'No email was sent.';
  const next = batch.length ? await deliveryQueue.nextSend(userId) : null;
  let nextAt: string | undefined;
  if (next && next.at.getTime() > Date.now() + 60_000) {
    nextAt = next.at.toISOString();
    message = `${plural(batch.length, 'email is', 'emails are')} queued and will go out in each lead's working hours, their time. The first goes ${timeIn(next.zone, next.at)} ${next.place} time.`;
  }
  return { queued: batch.length, stopped: false, nextAt, message };
}
