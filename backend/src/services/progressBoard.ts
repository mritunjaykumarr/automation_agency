import { io } from '../index';
import { notify } from './pushService';

/** One campaign's latest progress, as the campaign card shows it. */
export interface CampaignProgress {
  campaignId: string;
  stage: string;
  status: string;
  total: number;
  completed: number;
  failed?: number | undefined;
  blocked?: number | undefined;
  reason?: string | undefined;
  currentEmail?: string | undefined;
  nextAt?: string | null;
  updatedAt?: string;
}

const latest = new Map<string, CampaignProgress & { userId: string; updatedAt: string }>();
/** campaignId -> when the last progress notification went out, and at what percent. */
const lastPush = new Map<string, { at: number; percent: number; stage: string; status: string }>();

const ACTIVE = new Set(['running', 'paused', 'blocked_limit', 'scheduled']);
const FINISHED = new Set(['completed', 'failed', 'stopped']);
/** A finished step stays on the card this long after the page is opened again. */
const KEEP_FINISHED_MS = 15 * 60_000;
/** Progress notifications: at most this often, and only after this much change. */
const PUSH_EVERY_MS = 45_000;
const PUSH_STEP_PERCENT = 10;

const norm = (status: string) => status.toLowerCase();

const STAGE_LABEL: Record<string, string> = {
  Scraping: 'Finding leads',
  'AI Analysis': 'AI analysis',
  'Email Generation': 'Writing emails',
  'Email Campaign': 'Sending emails',
  'Follow-ups': 'Follow-ups',
};

/** "▰▰▰▰▱▱▱▱▱▱ 40%": a progress bar that works in any notification. */
export function progressBar(completed: number, total: number): string {
  const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  const filled = Math.round(percent / 10);
  return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} ${percent}%`;
}

function notificationFor(p: CampaignProgress): { title: string; body: string } | null {
  const status = norm(p.status);
  const label = STAGE_LABEL[p.stage] || p.stage;
  const counts = p.total > 0 ? `${p.completed} of ${p.total}` : '';
  if (status === 'running') return { title: `${label} · ${p.campaignId}`, body: `${progressBar(p.completed, p.total)}${counts ? `  (${counts})` : ''}` };
  if (status === 'completed') {
    const done = p.stage === 'Email Generation' ? 'Emails written. Some may need your review before they go out.' : `${label} finished${counts ? `: ${counts}` : ''}.`;
    return { title: `${p.campaignId}`, body: done };
  }
  if (status === 'paused') return { title: `${label} paused · ${p.campaignId}`, body: (p.reason || `${counts} done.`).slice(0, 160) };
  if (status === 'blocked_limit') return { title: `Sending paused · ${p.campaignId}`, body: (p.reason || 'Daily limit reached.').slice(0, 160) };
  if (status === 'failed' || status === 'stopped') return { title: `${label} ${status} · ${p.campaignId}`, body: (p.reason || `${counts} done.`).slice(0, 160) };
  return null;
}

/** Sends the progress notification, replacing the previous one for this campaign. */
function pushProgress(userId: string, p: CampaignProgress) {
  const status = norm(p.status);
  if (status === 'scheduled') return;
  const percent = p.total > 0 ? Math.round((p.completed / p.total) * 100) : 0;
  const prev = lastPush.get(p.campaignId);
  const changedStep = !prev || prev.stage !== p.stage || prev.status !== status;
  if (status === 'running' && !changedStep) {
    // Not every lead: a few updates per step, so the phone isn't flooded.
    if (Date.now() - prev!.at < PUSH_EVERY_MS || Math.abs(percent - prev!.percent) < PUSH_STEP_PERCENT) return;
  }
  if (!changedStep && !FINISHED.has(status) && status !== 'running') return;
  if (FINISHED.has(status) && prev && prev.stage === p.stage && prev.status === status) return;
  const text = notificationFor(p);
  if (!text) return;
  lastPush.set(p.campaignId, { at: Date.now(), percent, stage: p.stage, status });
  notify(userId, {
    ...text,
    tag: `progress-${p.campaignId}`,
    url: '/?source=notification&tab=campaigns',
    // Running updates replace the old one silently; the end of a step makes a sound.
    quiet: status === 'running',
  });
}

/**
 * Every campaign progress update goes through here: it reaches the open pages,
 * is kept so a page opened later shows the same state, and updates the phone notification.
 */
export function reportProgress<T extends CampaignProgress>(userId: string, update: T) {
  const entry = { ...update, userId, updatedAt: update.updatedAt || new Date().toISOString() };
  latest.set(update.campaignId, entry);
  const { userId: _userId, ...sent } = entry;
  io.to(userId).emit('campaign:progress', sent);
  pushProgress(userId, update);
}

/** The progress a campaign card should show now, or undefined. */
export function currentProgress(campaignId: string): CampaignProgress | undefined {
  const p = latest.get(campaignId);
  if (!p) return undefined;
  const status = norm(p.status);
  if (ACTIVE.has(status)) return stripUser(p);
  if (FINISHED.has(status) && Date.now() - Date.parse(p.updatedAt) < KEEP_FINISHED_MS) return stripUser(p);
  return undefined;
}

function stripUser(p: CampaignProgress & { userId: string }): CampaignProgress {
  const { userId: _userId, ...rest } = p;
  return rest;
}

/** Tests only. */
export function resetProgressBoard() {
  latest.clear();
  lastPush.clear();
}
