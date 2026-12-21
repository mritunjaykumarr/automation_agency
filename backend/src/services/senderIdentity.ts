import { google } from 'googleapis';
import { getAuthenticatedClient } from './googleAuth';
import { loadUserSettings, saveUserSettings, updateUserSettings } from './userSettingsStore';
import { supabase } from './supabase';
import { logger } from '../utils/logger';

/**
 * Which address lead emails come from.
 *
 * Each person picks one of the addresses their Gmail is allowed to send as:
 * the account itself, or a "Send mail as" address added in Gmail settings
 * (Settings > Accounts > Send mail as). Gmail only sends from an address it
 * has verified, so the choice is checked against Gmail before every run.
 */

export interface SenderAddress {
  email: string;
  name: string;
  primary: boolean;
  /** Gmail has confirmed this address belongs to the account. */
  verified: boolean;
  /** Gmail's default "From" for new mail. */
  gmailDefault: boolean;
}

export interface SenderChoice {
  /** Empty means "the account's main address". */
  fromEmail: string;
  /** '' = replies go to the From address. */
  replyTo: string;
  /** The person has answered the "which address?" question at least once. */
  chosen: boolean;
}

export class SenderNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SenderNotReadyError';
  }
}

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; list: SenderAddress[] }>();

const norm = (email?: string | null) => String(email || '').trim().toLowerCase();

/** The account's addresses as Gmail reports them. Needs the Gmail read permission. */
export async function listSenderAddresses(userId: string, fresh = false): Promise<SenderAddress[]> {
  const hit = cache.get(userId);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.list;
  const auth = await getAuthenticatedClient(userId);
  const gmail = google.gmail({ version: 'v1', auth });
  const res = await gmail.users.settings.sendAs.list({ userId: 'me' });
  const list: SenderAddress[] = (res.data.sendAs || [])
    .filter((s) => s.sendAsEmail)
    .map((s) => ({
      email: norm(s.sendAsEmail),
      name: (s.displayName || '').trim(),
      primary: Boolean(s.isPrimary),
      verified: Boolean(s.isPrimary) || s.verificationStatus === 'accepted',
      gmailDefault: Boolean(s.isDefault),
    }))
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.email.localeCompare(b.email));
  cache.set(userId, { at: Date.now(), list });
  return list;
}

export function forgetSenderAddresses(userId: string) {
  cache.delete(userId);
}

export async function getSenderChoice(userId: string): Promise<SenderChoice> {
  const settings = (await loadUserSettings(userId)) || {};
  const s = (settings.sender || {}) as Partial<SenderChoice>;
  return { fromEmail: norm(s.fromEmail), replyTo: norm(s.replyTo), chosen: Boolean(s.chosen) };
}

/** Saves a choice after checking both addresses are verified in this Gmail. */
export async function setSenderChoice(userId: string, fromEmail: string, replyTo: string): Promise<SenderChoice> {
  const list = await listSenderAddresses(userId, true);
  const from = norm(fromEmail);
  const reply = norm(replyTo);
  const primary = list.find((a) => a.primary);
  const isPrimary = !from || from === primary?.email;
  if (!isPrimary) {
    const match = list.find((a) => a.email === from);
    if (!match) throw new SenderNotReadyError(`${from} is not one of this Gmail's "Send mail as" addresses. Add it in Gmail first: Settings, Accounts, Send mail as.`);
    if (!match.verified) throw new SenderNotReadyError(`${from} is added in Gmail but not confirmed yet. Open the confirmation email Google sent to that address, then try again.`);
  }
  if (reply && reply !== from && !list.some((a) => a.email === reply && a.verified)) {
    throw new SenderNotReadyError('Replies can only go to one of your own confirmed addresses.');
  }
  const choice: SenderChoice = { fromEmail: isPrimary ? '' : from, replyTo: reply === from ? '' : reply, chosen: true };
  await saveUserSettings(userId, { sender: choice });
  return choice;
}

/** RFC 2047 encoding for names with accents or other non-ASCII letters. */
function headerName(name: string): string {
  const clean = name.replace(/[\r\n"]+/g, ' ').trim();
  if (!clean) return '';
  return /^[\x20-\x7e]*$/.test(clean) ? `"${clean}"` : `=?utf-8?B?${Buffer.from(clean, 'utf-8').toString('base64')}?=`;
}

/**
 * The From and Reply-To headers for this person's next email.
 * Returns empty headers when they use their main address (Gmail fills it in).
 * Throws SenderNotReadyError when the chosen address can no longer be used,
 * so nothing goes out from the wrong address.
 */
export async function resolveSenderHeaders(userId: string): Promise<{ from?: string; replyTo?: string; fromEmail?: string }> {
  const choice = await getSenderChoice(userId);
  if (!choice.fromEmail && !choice.replyTo) return {};

  let list: SenderAddress[];
  try {
    list = await listSenderAddresses(userId);
  } catch (err: any) {
    // Cannot check right now (for example an older sign-in without Gmail read
    // permission). Sending from an unchecked address risks Gmail rewriting it,
    // so stop and say what to do.
    logger.warn(`[Sender] Could not read Send mail as addresses for ${userId}: ${err.message}`);
    throw new SenderNotReadyError('Could not check your From address with Gmail. Sign out and sign in again, allowing all Gmail permissions.');
  }

  const headers: { from?: string; replyTo?: string; fromEmail?: string } = {};
  if (choice.fromEmail) {
    const match = list.find((a) => a.email === choice.fromEmail);
    if (!match || !match.verified) {
      forgetSenderAddresses(userId);
      throw new SenderNotReadyError(
        `${choice.fromEmail} is no longer a confirmed "Send mail as" address in your Gmail. Choose another From address in Settings, or set it up again in Gmail.`,
      );
    }
    let name = match.name;
    if (!name) {
      const { data } = await supabase.from('user_profiles').select('display_name').eq('user_id', userId).maybeSingle();
      name = (data?.display_name as string) || '';
    }
    const display = headerName(name);
    headers.from = display ? `${display} <${match.email}>` : match.email;
    headers.fromEmail = match.email;
  }
  if (choice.replyTo && list.some((a) => a.email === choice.replyTo && a.verified)) {
    headers.replyTo = choice.replyTo;
  }
  return headers;
}

export interface SenderUsage {
  /** '' is the account's main address. */
  email: string;
  sent: number;
  lastSentAt: string | null;
}

/**
 * Counts one email sent from this address. Never throws: a failed count must
 * not make a delivered email look failed.
 */
export async function recordSenderUse(userId: string, fromEmail: string): Promise<void> {
  try {
    const { error } = await supabase.rpc('bump_sender_usage', { p_user: userId, p_email: norm(fromEmail) });
    if (error) logger.warn(`[Sender] Could not count the send for ${fromEmail || 'main address'}: ${error.message}. Run supabase/setup.sql.`);
  } catch (err: any) {
    logger.warn(`[Sender] Could not count the send: ${err?.message || err}`);
  }
}

/**
 * Which address each campaign's emails went out from, kept in the user's
 * settings: campaign → address ('' = the Gmail itself) → count and last send.
 */
export function recordCampaignSender(userId: string, campaignId: string | undefined, fromEmail: string): Promise<void> {
  if (!campaignId) return Promise.resolve();
  const email = norm(fromEmail);
  return updateUserSettings(userId, (current) => {
    const all = { ...(current.campaignSenders || {}) } as Record<string, Record<string, { sent: number; lastSentAt: string }>>;
    const campaign = { ...(all[campaignId] || {}) };
    campaign[email] = { sent: (campaign[email]?.sent || 0) + 1, lastSentAt: new Date().toISOString() };
    all[campaignId] = campaign;
    return { campaignSenders: all };
  }).catch((err: any) => {
    logger.warn(`[Sender] Could not note the campaign's address: ${err?.message || err}`);
  });
}

export async function campaignSenders(userId: string): Promise<Record<string, Record<string, { sent: number; lastSentAt: string }>>> {
  return ((await loadUserSettings(userId))?.campaignSenders || {}) as any;
}

/** Emails sent from each address since counting began, plus warm-up emails. */
export async function senderUsage(userId: string): Promise<{ sent: SenderUsage[]; warmup: Record<string, number> }> {
  const sent: SenderUsage[] = [];
  const { data, error } = await supabase.from('sender_usage').select('from_email, sent_count, last_sent_at').eq('user_id', userId);
  if (!error) {
    for (const row of data || []) {
      sent.push({ email: norm(row.from_email as string), sent: Number(row.sent_count) || 0, lastSentAt: (row.last_sent_at as string) || null });
    }
  }
  const warmup: Record<string, number> = {};
  const w = await supabase.from('warmup_messages').select('from_email').eq('sender_user_id', userId);
  if (!w.error) {
    for (const row of w.data || []) {
      const key = norm(row.from_email as string);
      warmup[key] = (warmup[key] || 0) + 1;
    }
  }
  return { sent, warmup };
}
