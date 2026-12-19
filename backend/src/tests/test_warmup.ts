/**
 * Warm-up engine: three members with fake Gmail mailboxes and an in-memory store.
 * Checks the ramp, spacing, spreading, spam rescue, replies in the thread,
 * reply checks on the sender's side, "missing" emails and the access filter.
 */
import assert from 'node:assert/strict';
import {
  WarmupEngine, WarmupMessage, WarmupSettings, WarmupStore, MailApi, FoundMessage, dailyTarget, buildRaw, dailyStats,
} from '../services/warmup/engine';
import { firstName, warmupEmail } from '../services/warmup/content';

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (err) {
    console.log(`[FAIL] ${name}`);
    throw err;
  }
}

// ---------- fake Gmail: one mailbox per account, aliases deliver to their owner ----------
interface Msg { id: string; threadId: string; rfc: string; labels: string[]; to: string; from: string; subject: string; text: string; inReplyTo?: string | undefined }
const boxes = new Map<string, Msg[]>(); // userId -> messages
const addressOwner = new Map<string, string>(); // email -> userId
let counter = 0;
/** Decides where an email lands in the recipient's mailbox. */
let landing: (to: string) => string[] = () => ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'];
let dropNext = false;

function parse(raw: string) {
  const text = Buffer.from(raw, 'base64url').toString();
  const head = text.split('\r\n\r\n')[0]!;
  const h = (n: string) => head.match(new RegExp(`^${n}: (.+)$`, 'mi'))?.[1]?.trim();
  const subjectRaw = h('Subject') || '';
  const subject = subjectRaw.startsWith('=?utf-8?B?') ? Buffer.from(subjectRaw.slice(10, -2), 'base64').toString() : subjectRaw;
  const parts = text.split(/--b[a-z0-9]+/);
  const plain = Buffer.from(parts[1]!.split('\r\n\r\n')[1]!.trim(), 'base64').toString();
  return { from: h('From'), to: h('To')!, subject, inReplyTo: h('In-Reply-To'), text: plain };
}

function fakeMail(userId: string, primary: string): MailApi {
  return {
    async send(raw, threadId) {
      const p = parse(raw);
      const rfc = `<w${++counter}@mail.fake>`;
      const own = boxes.get(userId)!;
      own.push({ id: `s${counter}`, threadId: threadId || `t${counter}`, rfc, labels: ['SENT'], to: p.to, from: p.from || primary, subject: p.subject, text: p.text });
      const owner = addressOwner.get(p.to.toLowerCase());
      if (owner && !dropNext) {
        const theirs = boxes.get(owner)!;
        const parent = p.inReplyTo ? theirs.find((m) => m.rfc === p.inReplyTo) : undefined;
        theirs.push({ id: `r${counter}`, threadId: parent?.threadId || `rt${counter}`, rfc, labels: landing(p.to), to: p.to, from: p.from || primary, subject: p.subject, text: p.text, inReplyTo: p.inReplyTo });
      }
      dropNext = false;
      return { id: `s${counter}`, threadId: threadId || `t${counter}` };
    },
    async messageIdHeader(id) {
      return boxes.get(userId)!.find((m) => m.id === id)!.rfc;
    },
    async findByMessageId(rfc): Promise<FoundMessage | null> {
      const m = boxes.get(userId)!.find((x) => x.rfc === rfc && !x.labels.includes('SENT'));
      return m ? { id: m.id, threadId: m.threadId, labelIds: [...m.labels] } : null;
    },
    async modify(id, add, remove) {
      const m = boxes.get(userId)!.find((x) => x.id === id)!;
      m.labels = [...new Set([...m.labels.filter((l) => !remove.includes(l)), ...add])];
    },
  };
}

// ---------- in-memory store ----------
const settings = new Map<string, WarmupSettings>();
const accountEmails = new Map<string, string>();
let rows: WarmupMessage[] = [];
const store: WarmupStore = {
  async getSettings(id) { return settings.get(id) || { enabled: false, startedAt: null, maxPerDay: 12, replyRate: 0.5 }; },
  async saveSettings(id, s) { settings.set(id, s); },
  async enabledUserIds() { return [...settings].filter(([, s]) => s.enabled).map(([id]) => id); },
  async accountEmail(id) { return accountEmails.get(id) || ''; },
  async insert(row) { rows.push({ ...row, id: `m${rows.length + 1}` }); },
  async update(id, patch) { Object.assign(rows.find((r) => r.id === id)!, patch); },
  async sentBy(id, since) { return rows.filter((r) => r.sender_user_id === id && r.sent_at >= since).sort((a, b) => b.sent_at.localeCompare(a.sent_at)); },
  async waitingFor(id) { return rows.filter((r) => r.recipient_user_id === id && (r.status === 'sent' || (r.reply_due_at && !r.replied_at))); },
  async repliesToCheck(id) { return rows.filter((r) => r.sender_user_id === id && r.replied_at && !r.reply_status); },
};

// ---------- members: A sends from a domain alias (forwarded to A's Gmail), B and C use Gmail ----------
const people = {
  A: { primary: 'japjyot.singh@gmail.example', alias: 'support@thedevscales.example', name: 'Japjyot Singh' },
  B: { primary: 'priya.k@gmail.example', alias: '', name: '' },
  C: { primary: 'dev.team@gmail.example', alias: '', name: '' },
};
for (const [id, p] of Object.entries(people)) {
  boxes.set(id, []);
  accountEmails.set(id, p.primary);
  addressOwner.set(p.primary, id);
  if (p.alias) addressOwner.set(p.alias, id);
}

let clock = new Date('2026-12-21T08:00:00Z').getTime();
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
let allowedIds: string[] | null = null;
const logs: string[] = [];
const engine = new WarmupEngine({
  store,
  mail: async (id) => fakeMail(id, people[id as keyof typeof people].primary),
  identity: async (id) => {
    const p = people[id as keyof typeof people];
    return p.alias ? { fromHeader: `"${p.name}" <${p.alias}>`, fromEmail: p.alias, name: p.name } : { fromEmail: p.primary, name: p.name };
  },
  allowed: async (ids) => (allowedIds ? ids.filter((i) => allowedIds!.includes(i)) : ids),
  now: () => new Date(clock),
  rng,
  log: (m) => logs.push(m),
});
const minutes = (n: number) => { clock += n * 60_000; };
const on = (id: string, extra: Partial<WarmupSettings> = {}) =>
  settings.set(id, { enabled: true, startedAt: new Date(clock).toISOString(), maxPerDay: 12, replyRate: 0.5, ...extra });

(async () => {
  console.log('=== WARM-UP TESTS ===');

  await test('the daily number starts at 3 and grows by one a day up to the limit', () => {
    const s: WarmupSettings = { enabled: true, startedAt: '2026-12-01T00:00:00Z', maxPerDay: 10, replyRate: 0.5 };
    assert.equal(dailyTarget(s, new Date('2026-12-01T12:00:00Z')), 3);
    assert.equal(dailyTarget(s, new Date('2026-12-06T12:00:00Z')), 8);
    assert.equal(dailyTarget(s, new Date('2026-12-30T12:00:00Z')), 10);
    assert.equal(dailyTarget({ ...s, enabled: false }, new Date()), 0);
  });

  await test('warm-up emails read like normal mail: no links, real first names', () => {
    for (let i = 0; i < 200; i++) {
      const e = warmupEmail(rng, 'Priya', 'Japjyot');
      assert.ok(!/https?:|www\.|\{|\}|unsubscribe|offer|discount|free (trial|gift)|guarantee/i.test(e.subject + e.text), e.text);
      assert.ok(e.text.length < 600);
    }
    assert.equal(firstName('priya.k@gmail.com'), 'Priya');
    assert.equal(firstName('Japjyot Singh'), 'Japjyot');
    assert.equal(firstName('support@thedevscales.online'), '');
    const raw = parse(buildRaw({ from: '"Ünal" <a@b.c>', to: 'x@y.z', subject: 'Café plans', text: 'Hi <there> & you' }));
    assert.equal(raw.subject, 'Café plans');
    assert.equal(raw.text, 'Hi <there> & you');
  });

  await test('nothing is sent while only one member has warm-up on', async () => {
    on('A');
    await engine.round();
    assert.equal(rows.length, 0);
  });

  await test('with three members, each sends one, from the chosen address, spread across the others', async () => {
    on('B');
    on('C');
    await engine.round();
    assert.equal(rows.length, 3);
    const fromA = rows.find((r) => r.sender_user_id === 'A')!;
    assert.equal(fromA.from_email, 'support@thedevscales.example');
    assert.ok(['B', 'C'].includes(fromA.recipient_user_id));
    assert.equal(boxes.get('A')!.find((m) => m.labels.includes('SENT'))!.from, '"Japjyot Singh" <support@thedevscales.example>');
    for (const r of rows) assert.notEqual(r.sender_user_id, r.recipient_user_id);
  });

  await test('emails are spaced out: the next round a few minutes later sends nothing new', async () => {
    minutes(5);
    const before = rows.length;
    await engine.round();
    assert.equal(rows.length, before);
  });

  await test('an email that lands in spam is moved to the inbox, read, and recorded as spam', async () => {
    landing = (to) => (to === people.B.primary ? ['SPAM', 'UNREAD'] : ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS']);
    rows = [];
    for (const b of boxes.values()) b.length = 0;
    await engine.maybeSend('A', ['A', 'B', 'C'], true);
    const row = rows[0]!;
    const target = row.recipient_user_id;
    minutes(2);
    await engine.receive(target);
    const box = boxes.get(target)!.find((m) => m.rfc === row.rfc_message_id)!;
    assert.ok(box.labels.includes('INBOX') && !box.labels.includes('SPAM') && !box.labels.includes('UNREAD'));
    assert.ok(!box.labels.includes('CATEGORY_PROMOTIONS'));
    assert.equal(row.status, target === 'B' ? 'spam' : 'inbox');
    assert.equal(row.rescued, target === 'B');
    assert.equal(row.recipient_thread_id, box.threadId);
  });

  await test('the receiver replies in the same thread later, and the sender\u2019s Gmail checks that reply', async () => {
    settings.get('A')!.replyRate = 1; // always reply, for the test
    rows = [];
    for (const b of boxes.values()) b.length = 0;
    landing = () => ['INBOX', 'UNREAD'];
    await engine.maybeSend('A', ['A', 'B', 'C'], true);
    const row = rows[0]!;
    minutes(2);
    await engine.receive(row.recipient_user_id);
    assert.ok(row.reply_due_at);
    await engine.receive(row.recipient_user_id);
    assert.equal(row.replied_at, null, 'not before the reply is due');
    minutes(130);
    await engine.receive(row.recipient_user_id);
    assert.ok(row.replied_at);
    const reply = boxes.get('A')!.find((m) => m.rfc === row.reply_rfc_id)!;
    assert.equal(reply.to, 'support@thedevscales.example', 'reply goes to the warmed address');
    assert.equal(reply.subject, `Re: ${row.subject}`);
    assert.equal(reply.inReplyTo, row.rfc_message_id);
    const original = boxes.get('A')!.find((m) => m.rfc === row.rfc_message_id && !m.labels.includes('SENT'));
    assert.equal(original, undefined, 'A only holds the reply, the original is in its Sent');
    minutes(2);
    await engine.checkReplies('A');
    assert.equal(row.reply_status, 'inbox');
    assert.ok(!reply.labels.includes('UNREAD'));
  });

  await test('an email that never arrives is marked missing after 6 hours', async () => {
    rows = [];
    dropNext = true;
    await engine.maybeSend('A', ['A', 'B', 'C'], true);
    const row = rows[0]!;
    minutes(60);
    await engine.receive(row.recipient_user_id);
    assert.equal(row.status, 'sent');
    minutes(6 * 60);
    await engine.receive(row.recipient_user_id);
    assert.equal(row.status, 'missing');
  });

  await test('over a whole day, each member sends exactly its daily number, spread over the day', async () => {
    rows = [];
    for (const id of ['A', 'B', 'C']) settings.get(id)!.startedAt = new Date(clock - 4 * 86_400_000).toISOString(); // day 5: 7 a day
    const start = clock;
    for (let i = 0; i < 24 * 12; i++) { await engine.round(); minutes(5); }
    for (const id of ['A', 'B', 'C']) {
      const mine = rows.filter((r) => r.sender_user_id === id);
      const firstDay = mine.filter((r) => new Date(r.sent_at).getTime() < start + 86_400_000);
      assert.ok(firstDay.length >= 6 && firstDay.length <= 8, `${id} sent ${firstDay.length}`);
      const times = mine.map((r) => new Date(r.sent_at).getTime()).sort();
      const minGap = Math.min(...times.slice(1).map((t, i) => t - times[i]!));
      assert.ok(minGap >= 60 * 60_000, `emails at least an hour apart (got ${minGap / 60000} min)`);
    }
    const stats = dailyStats(rows.filter((r) => r.sender_user_id === 'A'), new Date(clock));
    assert.ok(stats.some((d) => d.sent > 0 && d.inbox + d.spam + d.missing > 0));
  });

  await test('members whose access was removed are left out', async () => {
    rows = [];
    allowedIds = ['A', 'B'];
    clock += 2 * 86_400_000;
    for (let i = 0; i < 24; i++) { await engine.round(); minutes(5); }
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.sender_user_id !== 'C' && r.recipient_user_id !== 'C'));
    allowedIds = null;
  });

  await test('switching warm-up off stops sending', async () => {
    rows = [];
    settings.get('A')!.enabled = false;
    clock += 86_400_000;
    for (let i = 0; i < 24; i++) { await engine.round(); minutes(5); }
    assert.ok(rows.every((r) => r.sender_user_id !== 'A' && r.recipient_user_id !== 'A'));
  });

  console.log(`=== WARM-UP: ${passed} passed ===`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
