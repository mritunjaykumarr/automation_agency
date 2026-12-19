import { firstName, warmupEmail, warmupReply, Rng } from './content';

/**
 * Email warm-up among the app's own members.
 *
 * Every member who switches warm-up on joins one group. On each round:
 *  1. Send: each member sends a few everyday emails a day, from the address
 *     they chose in Settings, to other members. The number starts small and
 *     grows by one a day up to their limit.
 *  2. Receive: each member's Gmail looks for the warm-up emails sent to it
 *     (only those, found by their exact Message-ID). If one landed in spam it
 *     is moved to the inbox; each is marked read and some as important.
 *  3. Reply: about half get a short reply in the same thread after a delay.
 *  4. The sender's Gmail does the same for those replies.
 * The result for each email (inbox or spam) is recorded, which doubles as a
 * daily inbox-placement test.
 */

export interface WarmupSettings {
  enabled: boolean;
  startedAt: string | null;
  maxPerDay: number;
  replyRate: number;
}

export const DEFAULT_SETTINGS: WarmupSettings = { enabled: false, startedAt: null, maxPerDay: 12, replyRate: 0.5 };
export const MAX_PER_DAY_LIMIT = 40;

export type WarmupStatus = 'sent' | 'inbox' | 'spam' | 'missing' | 'failed';

export interface WarmupMessage {
  id: string;
  sender_user_id: string;
  recipient_user_id: string;
  from_email: string;
  to_email: string;
  subject: string;
  rfc_message_id: string;
  status: WarmupStatus;
  rescued: boolean;
  sent_at: string;
  checked_at: string | null;
  recipient_thread_id: string | null;
  reply_due_at: string | null;
  replied_at: string | null;
  reply_rfc_id: string | null;
  reply_status: 'inbox' | 'spam' | 'missing' | null;
}

export interface WarmupStore {
  getSettings(userId: string): Promise<WarmupSettings>;
  saveSettings(userId: string, settings: WarmupSettings): Promise<void>;
  enabledUserIds(): Promise<string[]>;
  accountEmail(userId: string): Promise<string>;
  insert(row: Omit<WarmupMessage, 'id'>): Promise<void>;
  update(id: string, patch: Partial<WarmupMessage>): Promise<void>;
  /** Rows sent by this user since the given time. */
  sentBy(userId: string, sinceIso: string): Promise<WarmupMessage[]>;
  /** Rows waiting for this user's mailbox: unchecked, due replies. */
  waitingFor(userId: string): Promise<WarmupMessage[]>;
  /** Rows sent by this user whose reply has not been checked yet. */
  repliesToCheck(userId: string): Promise<WarmupMessage[]>;
}

export interface SenderIdentity {
  /** Full From header, or undefined to let Gmail use the account address. */
  fromHeader?: string | undefined;
  fromEmail: string;
  name: string;
}

export interface FoundMessage {
  id: string;
  threadId: string;
  labelIds: string[];
}

export interface MailApi {
  send(raw: string, threadId?: string): Promise<{ id: string; threadId: string }>;
  messageIdHeader(id: string): Promise<string>;
  findByMessageId(rfcId: string): Promise<FoundMessage | null>;
  modify(id: string, add: string[], remove: string[]): Promise<void>;
}

export interface WarmupDeps {
  store: WarmupStore;
  mail(userId: string): Promise<MailApi>;
  identity(userId: string): Promise<SenderIdentity>;
  allowed(userIds: string[]): Promise<string[]>;
  now(): Date;
  rng: Rng;
  log(message: string): void;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Sending is spread over this many hours of the day. */
const ACTIVE_HOURS = 14;
/** How long to look for an email before calling it missing. */
const MISSING_AFTER = 6 * HOUR;

/** Day 1: 3 emails, then one more each day up to the limit. */
export function dailyTarget(settings: WarmupSettings, now: Date): number {
  if (!settings.enabled) return 0;
  const started = settings.startedAt ? new Date(settings.startedAt).getTime() : now.getTime();
  const days = Math.max(0, Math.floor((now.getTime() - started) / DAY));
  return Math.max(1, Math.min(clampMax(settings.maxPerDay), 3 + days));
}

export function clampMax(n: number): number {
  return Math.min(MAX_PER_DAY_LIMIT, Math.max(2, Math.round(Number(n) || DEFAULT_SETTINGS.maxPerDay)));
}

function encodeHeader(text: string): string {
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?utf-8?B?${Buffer.from(text, 'utf-8').toString('base64')}?=`;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

export function buildRaw(opts: { from?: string | undefined; to: string; subject: string; text: string; inReplyTo?: string | undefined }): string {
  const html = `<div>${opts.text
    .split('\n')
    .map((l) => (l ? l.replace(/&/g, '&amp;').replace(/</g, '&lt;') : '<br>'))
    .join('<br>')}</div>`;
  const boundary = `b${Math.random().toString(36).slice(2)}`;
  const lines = [
    opts.from ? `From: ${oneLine(opts.from)}` : '',
    `To: ${oneLine(opts.to)}`,
    `Subject: ${encodeHeader(oneLine(opts.subject))}`,
    opts.inReplyTo ? `In-Reply-To: ${opts.inReplyTo}` : '',
    opts.inReplyTo ? `References: ${opts.inReplyTo}` : '',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(opts.text, 'utf-8').toString('base64'),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html, 'utf-8').toString('base64'),
    `--${boundary}--`,
  ].filter((l, i) => l !== '' || i > 5);
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

/** Moves a found message out of spam and promotions, marks it read, sometimes important. */
async function tidy(api: MailApi, found: FoundMessage, important: boolean) {
  const inSpam = found.labelIds.includes('SPAM');
  const add = ['INBOX'];
  if (important) add.push('IMPORTANT');
  if (found.labelIds.some((l) => l.startsWith('CATEGORY_') && l !== 'CATEGORY_PERSONAL')) add.push('CATEGORY_PERSONAL');
  const remove = ['UNREAD', 'SPAM', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'].filter(
    (l) => l === 'UNREAD' || found.labelIds.includes(l),
  );
  await api.modify(found.id, add, remove);
  return inSpam;
}

export class WarmupEngine {
  constructor(private deps: WarmupDeps) {}

  /** One full round: send, receive, reply, check replies. Safe to call often. */
  async round(): Promise<void> {
    const { store, allowed } = this.deps;
    const members = await allowed(await store.enabledUserIds());
    for (const userId of members) {
      await this.safely(`receive for ${userId}`, () => this.receive(userId));
      await this.safely(`replies for ${userId}`, () => this.checkReplies(userId));
    }
    if (members.length < 2) return;
    for (const userId of members) {
      await this.safely(`send for ${userId}`, () => this.maybeSend(userId, members));
    }
  }

  private async safely(what: string, job: () => Promise<unknown>) {
    try {
      await job();
    } catch (err: any) {
      this.deps.log(`[Warmup] ${what} failed: ${err?.message || err}`);
    }
  }

  /** Sends one warm-up email if this member is due one. Returns true if sent. */
  async maybeSend(senderId: string, members: string[], force = false): Promise<boolean> {
    const { store, now, rng } = this.deps;
    const settings = await store.getSettings(senderId);
    if (!settings.enabled) return false;
    const at = now();
    const sentToday = await store.sentBy(senderId, new Date(at.getTime() - DAY).toISOString());
    const target = dailyTarget(settings, at);
    if (!force) {
      if (sentToday.length >= target) return false;
      const last = sentToday.reduce((m, r) => Math.max(m, new Date(r.sent_at).getTime()), 0);
      const gap = ((ACTIVE_HOURS * HOUR) / target) * (0.6 + rng() * 0.8);
      if (last && at.getTime() - last < gap) return false;
    }
    return this.sendTo(senderId, members, sentToday);
  }

  private async sendTo(senderId: string, members: string[], recent: WarmupMessage[]): Promise<boolean> {
    const { store, rng } = this.deps;
    const me = await this.deps.identity(senderId);
    const candidates: { id: string; email: string; count: number }[] = [];
    for (const id of members) {
      if (id === senderId) continue;
      const email = (await store.accountEmail(id)).toLowerCase();
      if (!email || email === me.fromEmail.toLowerCase()) continue;
      candidates.push({ id, email, count: recent.filter((r) => r.recipient_user_id === id).length });
    }
    if (candidates.length === 0) return false;
    // Spread evenly: whoever got the fewest today, random among equals.
    const fewest = Math.min(...candidates.map((c) => c.count));
    const pool = candidates.filter((c) => c.count === fewest);
    const to = pool[Math.floor(rng() * pool.length) % pool.length]!;

    const email = warmupEmail(rng, firstName(to.email), firstName(me.name || me.fromEmail));
    const api = await this.deps.mail(senderId);
    const sent = await api.send(buildRaw({ from: me.fromHeader, to: to.email, subject: email.subject, text: email.text }));
    const rfcId = await api.messageIdHeader(sent.id);
    await store.insert({
      sender_user_id: senderId,
      recipient_user_id: to.id,
      from_email: me.fromEmail,
      to_email: to.email,
      subject: email.subject,
      rfc_message_id: rfcId,
      status: 'sent',
      rescued: false,
      sent_at: this.deps.now().toISOString(),
      checked_at: null,
      recipient_thread_id: null,
      reply_due_at: null,
      replied_at: null,
      reply_rfc_id: null,
      reply_status: null,
    });
    this.deps.log(`[Warmup] ${me.fromEmail} -> ${to.email}: "${email.subject}"`);
    return true;
  }

  /** Finds warm-up emails in this member's mailbox, rescues them, and sends due replies. */
  async receive(userId: string): Promise<void> {
    const { store, now, rng } = this.deps;
    const rows = await store.waitingFor(userId);
    if (rows.length === 0) return;
    const api = await this.deps.mail(userId);
    const at = now();

    for (const row of rows) {
      if (row.status === 'sent') {
        if (at.getTime() - new Date(row.sent_at).getTime() < 60_000) continue; // give Gmail a moment
        const found = await api.findByMessageId(row.rfc_message_id);
        if (!found) {
          if (at.getTime() - new Date(row.sent_at).getTime() > MISSING_AFTER) {
            await store.update(row.id, { status: 'missing', checked_at: at.toISOString() });
          }
          continue;
        }
        const wasSpam = await tidy(api, found, rng() < 0.35);
        const sender = await store.getSettings(row.sender_user_id);
        const willReply = rng() < (sender.replyRate ?? DEFAULT_SETTINGS.replyRate);
        await store.update(row.id, {
          status: wasSpam ? 'spam' : 'inbox',
          rescued: wasSpam,
          checked_at: at.toISOString(),
          recipient_thread_id: found.threadId,
          reply_due_at: willReply ? new Date(at.getTime() + (15 + rng() * 105) * 60_000).toISOString() : null,
        });
        continue;
      }

      if (row.reply_due_at && !row.replied_at && row.recipient_thread_id && new Date(row.reply_due_at).getTime() <= at.getTime()) {
        const me = await store.accountEmail(userId);
        const text = warmupReply(rng, firstName(row.from_email), firstName(me));
        const sent = await api.send(
          buildRaw({ to: row.from_email, subject: `Re: ${row.subject}`, text, inReplyTo: row.rfc_message_id }),
          row.recipient_thread_id,
        );
        const replyId = await api.messageIdHeader(sent.id);
        await store.update(row.id, { replied_at: at.toISOString(), reply_rfc_id: replyId });
      }
    }
  }

  /** The original sender's mailbox: rescue and read the replies it received. */
  async checkReplies(userId: string): Promise<void> {
    const { store, now } = this.deps;
    const rows = await store.repliesToCheck(userId);
    if (rows.length === 0) return;
    const api = await this.deps.mail(userId);
    const at = now();
    for (const row of rows) {
      if (!row.reply_rfc_id || !row.replied_at) continue;
      if (at.getTime() - new Date(row.replied_at).getTime() < 60_000) continue;
      const found = await api.findByMessageId(row.reply_rfc_id);
      if (!found) {
        if (at.getTime() - new Date(row.replied_at).getTime() > MISSING_AFTER) await store.update(row.id, { reply_status: 'missing' });
        continue;
      }
      const wasSpam = await tidy(api, found, false);
      await store.update(row.id, { reply_status: wasSpam ? 'spam' : 'inbox' });
    }
  }
}

export interface DayStats { date: string; sent: number; inbox: number; spam: number; missing: number; replied: number }

/** Per-day results for one sender, newest first. */
export function dailyStats(rows: WarmupMessage[], now: Date, days = 14): DayStats[] {
  const out: DayStats[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(now.getTime() - i * DAY).toISOString().slice(0, 10);
    const today = rows.filter((r) => r.sent_at.slice(0, 10) === date);
    out.push({
      date,
      sent: today.length,
      inbox: today.filter((r) => r.status === 'inbox').length,
      spam: today.filter((r) => r.status === 'spam').length,
      missing: today.filter((r) => r.status === 'missing' || r.status === 'failed').length,
      replied: today.filter((r) => r.replied_at).length,
    });
  }
  return out;
}
