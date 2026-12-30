/**
 * A complete run against simulated services: search, websites, database,
 * Google Sheets, Gmail, Groq and Calendly. No account, key or network is used,
 * and no email can leave this test. The database stand-in checks every column
 * name against supabase/setup.sql.
 */
Object.assign(process.env, {
  NODE_ENV: 'test',
  SUPABASE_URL: 'http://supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test',
  SERPER_API_KEY: 'test',
  GROQ_API_KEY: 'test',
  CALENDLY_API_TOKEN: 'test',
  GOOGLE_CLIENT_ID: 'test',
  GOOGLE_CLIENT_SECRET: 'test',
  TRACKING_SECRET: 'test',
  BACKEND_URL: 'http://localhost:5000',
  N8N_WEBHOOK_URL: '',
  DEFAULT_DAILY_LIMIT: '5',
  EMAIL_SEND_DELAY_SECONDS: '1',
  AUTO_REPLY_QUESTIONS: '',
  SERPER_BASE_URL: 'https://google.serper.dev',
  PLAYWRIGHT_BROWSERS_PATH: '/none', // no browser: the run has to manage without one
  OWNER_EMAILS: 'owner@me.example',
  SEND_WINDOW_CHECK_MS: '200',
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';

type Row = Record<string, any>;
const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// ---------- Database ---------------------------------------------------------
const setupSql = fs.readFileSync(path.join(__dirname, '../../../supabase/setup.sql'), 'utf8');
const columns: Record<string, Set<string>> = {};
for (const [, table, body] of setupSql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+) \(([\s\S]*?)\n\);/g)) {
  columns[table!] = new Set([...body!.matchAll(/^\s{4}([a-z0-9_]+)\s/gm)].map((m) => m[1]!));
}
for (const [, table, body] of setupSql.matchAll(/ALTER TABLE public\.(\w+)\n([\s\S]*?);/g)) {
  for (const [, name] of body!.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/g)) columns[table!]!.add(name!);
}

// Send windows are off here so emails go out whatever the time; one step below turns them on.
const db: Record<string, Row[]> = { push_subscriptions: [], app_secrets: [], leads: [], raw_email_records: [], user_tokens: [], user_settings: [{ user_id: 'u1', settings: { sendWindow: { enabled: false } } }], user_profiles: [], allowed_users: [], sender_usage: [], warmup_messages: [], reply_drafts: [] };
const missingTables = new Set<string>();
let nextId = 1;

function database(url: URL, init: RequestInit): Response {
  const table = url.pathname.split('/').pop()!;
  const method = init.method || 'GET';
  const headers = new Headers(init.headers);
  if (missingTables.has(table)) return json({ code: 'PGRST205', message: `Could not find the table public.${table}` }, 404);
  const rows = db[table]!;
  const known = columns[table]!;
  const tests: Array<(row: Row) => boolean> = [];
  const compare = (column: string, expression: string) => {
    if (!known.has(column)) throw new Error(`Unknown column ${table}.${column}`);
    const negate = expression.startsWith('not.');
    const [, op, value] = expression.replace(/^not\./, '').match(/^(\w+)\.(.*)$/s)!;
    const test = (row: Row) => {
      const cell = row[column] ?? null;
      if (op === 'in') return value!.slice(1, -1).split(',').map((v) => v.replace(/"/g, '')).includes(String(cell));
      if (op === 'neq') return cell !== null && String(cell) !== value;
      if (op === 'is') return String(cell) === value;
      if (op === 'lte') return cell !== null && String(cell) <= value!;
      if (op === 'gte') return cell !== null && String(cell) >= value!;
      if (op === 'lt') return cell !== null && String(cell) < value!;
      if (op === 'ilike') return String(cell ?? '').toLowerCase().includes(value!.replace(/%/g, '').toLowerCase());
      return String(cell) === value;
    };
    return (row: Row) => test(row) !== negate;
  };
  for (const [key, value] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue;
    if (key === 'or') {
      const parts = value.slice(1, -1).split(/,(?![^(]*\))/).map((p) => compare(p.slice(0, p.indexOf('.')), p.slice(p.indexOf('.') + 1)));
      tests.push((row) => parts.some((t) => t(row)));
    } else tests.push(compare(key, value));
  }
  const matching = rows.filter((row) => tests.every((t) => t(row)));

  // .select() after an insert or update asks for the rows back.
  const wantsRows = (headers.get('prefer') || '').includes('return=representation');
  const answer = (out: Row[], status: number) =>
    !wantsRows ? json(null, status === 200 ? 204 : status)
      : headers.get('accept')?.includes('pgrst.object') ? json(out[0] ?? null, status)
      : json(out, status);
  if (method === 'POST') {
    const inserted: Row[] = [];
    for (const input of [JSON.parse(String(init.body))].flat()) {
      const unknown = Object.keys(input).find((key) => !known.has(key));
      if (unknown) return json({ code: 'PGRST204', message: `Could not find the '${unknown}' column of '${table}'` }, 400);
      const conflict = url.searchParams.get('on_conflict');
      const existing = conflict && rows.find((row) => row[conflict] === input[conflict]);
      if (existing) Object.assign(existing, input);
      else if (table === 'leads' && input.email && rows.some((r) => r.user_id === input.user_id && r.email === input.email)) {
        return json({ code: '23505', message: 'duplicate key value' }, 409);
      } else {
        const row = { id: String(nextId++).padStart(6, '0'), is_duplicate: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), discovered_at: new Date().toISOString(), ...input };
        rows.push(row);
        inserted.push(row);
      }
    }
    return answer(inserted, 201);
  }
  if (method === 'DELETE') {
    db[table] = rows.filter((row) => !matching.includes(row));
    return json(null, 204);
  }
  if (method === 'PATCH') {
    matching.forEach((row) => Object.assign(row, JSON.parse(String(init.body))));
    return answer(matching, 200);
  }
  const from = Number(url.searchParams.get('offset') || 0);
  const page = matching.slice(from, from + Number(url.searchParams.get('limit') || 1000));
  const range = { 'content-range': `${page.length ? `0-${page.length - 1}` : '*'}/${matching.length}` };
  if (method === 'HEAD') return new Response(null, { status: 200, headers: range });
  if (headers.get('accept')?.includes('pgrst.object')) {
    return page.length === 1 ? json(page[0]) : json({ code: 'PGRST116', message: 'not one row', details: `The result contains ${page.length} rows` }, 406);
  }
  return json(page, 200, range);
}

// ---------- Websites ---------------------------------------------------------
const filler = '<p>We have served our town for many years with care and good work.</p>'.repeat(8);
const page = (body: string) => `<html><head><title>Site</title></head><body>${filler}<a href="/">Home</a><a href="/services">Services</a><a href="/contact">Contact</a>${body}</body></html>`;
const sites: Record<string, Record<string, string>> = {
  'bright-dental.example': { '/': page(''), '/contact': page('<p>Write to info&#64;bright-dental.example</p>') },
  'city-plumb.example': { '/': page('<a href="mailto:office@city-plumb.example">Email</a>') },
  'happy-smiles.example': { '/': page('<a href="mailto:hello@happy-smiles.example">Email</a>') },
  'old-mail.example': { '/': page('<a href="mailto:info@old-mail.example">Email</a>') },
  'web-found.example': { '/': page('<a href="mailto:team@web-found.example">Email</a>') },
};
const places = [
  { title: 'Bright Dental', website: 'https://www.bright-dental.example/', phoneNumber: '+44 20 7946 0001', address: '1 High St, London' },
  { title: 'City Plumbing', website: 'https://city-plumb.example/', phoneNumber: '020 7946 0002', address: '2 High St, London' },
  { title: '=SUM(1,2) Smiles', website: 'https://happy-smiles.example/', phoneNumber: '', address: '3 High St, London' },
  { title: 'No Website Dental', phoneNumber: '020 7946 0004', address: '4 High St, London' },
  { title: 'Site Down Dental', website: 'https://down.example/', phoneNumber: '020 7946 0005' },
  { title: 'Old Mail Dental', website: 'https://old-mail.example/', phoneNumber: '020 7946 0006' },
];
let slowSites = 0;
const internalSite = 'http://internal.example/';
let requested: string[] = [];

(dns as any).lookup = async (host: string) => {
  if (!host.endsWith('.example')) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
  return [{ address: host === 'internal.example' ? '10.0.0.5' : '93.184.216.34', family: 4 }];
};
(dns as any).resolveMx = async (host: string) => {
  if (host === 'old-mail.example') throw Object.assign(new Error('no mail'), { code: 'ENODATA' });
  return [{ exchange: `mx.${host}`, priority: 1 }];
};

// ---------- Google -----------------------------------------------------------
const sheets: Record<string, { name: string; rows: any[][] }> = {};
let sheetErrors = 0;
const inbox: Row[] = [];
const sendAsList: Array<{ sendAsEmail: string; displayName?: string; isPrimary?: boolean; isDefault?: boolean; verificationStatus?: string }> = [
  { sendAsEmail: 'owner@me.example', displayName: 'Owner', isPrimary: true, isDefault: true },
  { sendAsEmail: 'info@toolout.example', displayName: 'ToolOut Team', verificationStatus: 'accepted' },
  { sendAsEmail: 'me@pending.example', verificationStatus: 'pending' },
];
const sentMail: Array<{ to: string; subject: string; html: string; threadId?: string; raw: string }> = [];
const markedRead: string[] = [];
const columnIndex = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function writeRange(id: string, range: string, values: any[][]) {
  const [, column, row] = range.match(/Sheet1!([A-Z]+)(\d+)/)!;
  values.forEach((cells, r) => {
    const target = (sheets[id]!.rows[Number(row) - 1 + r] ??= []);
    cells.forEach((cell, c) => { target[columnIndex(column!) + c] = cell; });
  });
}

function googleApi(url: URL, init: RequestInit): Response {
  const method = (init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(String(init.body)) : {};
  const p = decodeURIComponent(url.pathname);
  if (p === '/v4/spreadsheets') {
    const id = `sheet-${Object.keys(sheets).length + 1}`;
    sheets[id] = { name: body.properties.title, rows: [] };
    return json({ spreadsheetId: id, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}` });
  }
  const sheet = p.match(/^\/v4\/spreadsheets\/([^/]+)\/values(?::batchUpdate|\/(.+))$/);
  if (sheet) {
    if (sheetErrors > 0 && method !== 'GET') {
      sheetErrors--;
      return json({ error: { code: 429, message: 'Quota exceeded' } }, 429);
    }
    const [, id, range] = sheet;
    if (method === 'GET') return json({ values: sheets[id!]!.rows.slice(1).map((r) => Array.from(r, (c) => String(c ?? ''))) });
    if (url.searchParams.get('valueInputOption')) assert.equal(url.searchParams.get('valueInputOption'), 'RAW');
    if (body.data) body.data.forEach((d: any) => writeRange(id!, d.range, d.values));
    else writeRange(id!, range!.replace(':append', ''), body.values);
    return json({});
  }
  if (p === '/drive/v3/files') return json({ files: Object.entries(sheets).map(([id, s]) => ({ id, name: s.name, createdTime: new Date().toISOString(), modifiedTime: String(JSON.stringify(s.rows).length) })).reverse() });
  if (p === '/gmail/v1/users/me/settings/sendAs') return json({ sendAs: sendAsList });
  if (p === '/gmail/v1/users/me/messages/send') {
    const raw = Buffer.from(body.raw, 'base64url').toString();
    const [head, content] = raw.split('\r\n\r\n');
    sentMail.push({
      to: head!.match(/^To: (.+)$/m)![1]!.trim(),
      subject: Buffer.from(head!.match(/=\?utf-8\?B\?(.+)\?=/)![1]!, 'base64').toString(),
      html: Buffer.from(content!.replace(/\r\n/g, ''), 'base64').toString(),
      threadId: body.threadId,
      raw,
    });
    return json({ id: `sent-${sentMail.length}` });
  }
  if (p === '/gmail/v1/users/me/messages') {
    // Like Gmail: "from:someone" only lists their messages (read or not); otherwise the unread ones.
    const from = /(?:^|\s)from:(\S+)/.exec(url.searchParams.get('q') || '')?.[1]?.toLowerCase();
    const listed = from
      ? inbox.filter((m) => m.payload.headers.find((h: any) => h.name === 'From')!.value.toLowerCase().includes(from))
      : inbox.filter((m) => !markedRead.includes(m.id));
    return json({ messages: listed.map((m) => ({ id: m.id })) });
  }
  const message = p.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)(\/modify)?$/);
  if (message?.[2]) {
    markedRead.push(message[1]!);
    return json({});
  }
  if (message) return json(inbox.find((m) => m.id === message[1]));
  throw new Error(`Unexpected Google call: ${method} ${p}`);
}

const mail = (id: string, from: string, subject: string, text: string) => ({
  id, threadId: `thread-${id}`, snippet: text.slice(0, 100),
  payload: {
    headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, { name: 'Message-ID', value: `<${id}@mail>` }],
    mimeType: 'multipart/alternative',
    parts: [{ mimeType: 'text/plain', body: { data: Buffer.from(text).toString('base64url') } }],
  },
});

// ---------- AI ---------------------------------------------------------------
let groqDown = false;
/** Models that answer "daily limit reached"; '*' = all of them. */
const limitedModels = new Set<string>();
/** Models this fake account may not use. */
const refusedModels = new Set<string>();
const usedModels: string[] = [];
let drafts = 0;
const GOOD_EMAIL = [
  'I was looking at your website and saw that you treat patients across London. When I searched for your services on Google, your practice was not easy to find.',
  'People who are new to the area often choose from the first few results, so some of them may never see your site. I help small practices make their pages clearer for search, so that local patients can find them.',
  'Would a 10-minute call next week be useful, so I can explain what I would change?',
];
function groqApi(init: RequestInit): Response {
  if (groqDown) return json({ error: { message: 'Service unavailable' } }, 400);
  const model: string = JSON.parse(String(init.body)).model;
  if (limitedModels.has(model) || limitedModels.has('*')) {
    return json({ error: { message: `Rate limit reached for model \`${model}\` on tokens per day (TPD): Limit 200000, Used 199500. Please try again in 1h12m30.5s.`, type: 'tokens', code: 'rate_limit_exceeded' } }, 429);
  }
  if (refusedModels.has(model)) {
    return json({ error: { message: `The model \`${model}\` does not exist or you do not have access to it.`, type: 'invalid_request_error', code: 'model_not_found' } }, 404);
  }
  usedModels.push(model);
  const prompt: string = JSON.parse(String(init.body)).messages[0].content;
  let answer: string;
  if (prompt.includes('B2B sales researcher')) {
    answer = JSON.stringify({ recommendedService: 'seo', serviceReason: 'limited search presence', noStrongOpportunity: false, opportunity: 'limited search presence', personalizationFacts: ['Serves London'], confidence: 'high' });
  } else if (prompt.includes('strict QA reviewer')) {
    const status = prompt.includes('City Plumbing') ? 'MANUAL_REVIEW' : 'PASS';
    answer = JSON.stringify({ status, reason: 'thin facts, limit of evidence' });
  } else if (prompt.includes('You handle replies')) {
    answer = /call/.test(prompt.split('<prospect_reply>')[1]!.split('</prospect_reply>')[0]!) ? 'INTENT: MEETING' : 'INTENT: QUESTION\nGood question, I will confirm that.';
  } else if (prompt.includes('follow-up number')) answer = 'Just checking whether you saw my note.';
  else if (prompt.includes('You write a reply email')) answer = prompt.includes('shorter') ? 'Thanks. I will confirm the price today.' : 'Thanks for asking. I will confirm the price and send it today.';
  else if (prompt.includes('select sales prospects')) {
    const lines = prompt.split('<results>')[1]!.split('</results>')[0]!.trim().split('\n');
    answer = JSON.stringify({ keep: lines.filter((l) => !l.includes('toolmaker')).map((l) => parseInt(l, 10)) });
  } else {
    drafts++;
    answer = JSON.stringify(drafts === 1
      ? { subject: 'Boost your business!!', paragraphs: ['I hope this email finds you well!'] } // has to be refused and rewritten
      : { subject: 'Finding your practice on Google', paragraphs: GOOD_EMAIL });
  }
  return json({ id: '1', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' }] });
}

const fakeFetch: typeof fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  requested.push(url.toString());
  if (url.hostname === 'supabase.test') {
    if (url.pathname === '/auth/v1/admin/users') {
      return json({ users: ['u1', 'u2', 'u3', 'g1'].map((id) => ({ id, email: id === 'g1' ? 'g1@guest.example' : 'owner@me.example' })), aud: 'authenticated' });
    }
    if (url.pathname === '/auth/v1/user') {
      const token = new Headers(init.headers).get('authorization')?.replace('Bearer ', '') || '';
      if (token.startsWith('guest-')) return json({ id: token.slice(6), email: `${token.slice(6)}@guest.example` });
      return token.startsWith('token-') ? json({ id: token.slice(6), email: 'owner@me.example' }) : json({ message: 'invalid' }, 401);
    }
    if (url.pathname === '/rest/v1/rpc/bump_sender_usage') {
      const { p_user, p_email } = JSON.parse(String(init.body || '{}'));
      const key = String(p_email || '').toLowerCase();
      const row = db.sender_usage!.find((r) => r.user_id === p_user && r.from_email === key);
      if (row) { row.sent_count = Number(row.sent_count) + 1; row.last_sent_at = new Date().toISOString(); }
      else db.sender_usage!.push({ user_id: p_user, from_email: key, sent_count: 1, last_sent_at: new Date().toISOString() });
      return new Response(null, { status: 204 });
    }
    return database(url, init);
  }
  if (url.hostname === 'google.serper.dev') {
    await new Promise((r) => setTimeout(r, slowSites));
    const { q } = JSON.parse(String(init.body));
    if (url.pathname === '/places') return json({ places: /London/.test(q) ? places : [] });
    return json({ organic: [{ link: 'https://www.yelp.com/x', title: 'Yelp' }, { link: internalSite }, { link: 'https://toolmaker.example/', title: 'Software for dentists' }, { link: 'https://ranking.example/', title: '25 best dentists in the UK' }, { link: 'https://web-found.example/blog', title: 'Found', snippet: 'A shop' }] });
  }
  if (url.hostname.endsWith('googleapis.com')) return googleApi(url, init);
  if (url.hostname === 'api.groq.com') return groqApi(init);
  if (url.hostname === 'api.calendly.com') {
    if (url.pathname === '/users/me') return json({ resource: { uri: 'https://api.calendly.com/users/1' } });
    if (url.pathname === '/event_types') return json({ collection: [{ uri: 'event-1', active: true }] });
    if (url.pathname === '/scheduling_links') return json({ resource: { booking_url: 'https://calendly.com/d/once' } });
  }
  const site = sites[url.hostname.replace(/^www\./, '')];
  if (!site) throw new TypeError('fetch failed');
  const html = site[url.pathname];
  await new Promise((r) => setTimeout(r, slowSites));
  return html ? new Response(html, { headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 });
};
globalThis.fetch = fakeFetch;

// ---------- The test ---------------------------------------------------------
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, test: () => unknown, seconds = 40) {
  for (let i = 0; i < seconds * 10; i++) {
    if (await test()) return;
    await wait(100);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}

async function main() {
  const { google } = require('googleapis') as typeof import('googleapis');
  google.options({ fetchImplementation: fakeFetch } as any);
  const { io } = require('../index') as typeof import('../index');
  const { runAdvancedScraper, activeRuns, lastRuns } = require('../services/scraperService') as typeof import('../services/scraperService');
  const { runAIAnalysisForCampaign, runEmailGenerationForCampaign } = require('../workers/aiWorker') as typeof import('../workers/aiWorker');
  const { deliveryQueue } = require('../services/deliveryQueue') as typeof import('../services/deliveryQueue');
  const { getSheetLeads, getCampaignSheets, invalidateSheetCache, updateSheetRowColumns } = require('../services/googleSheetsService') as typeof import('../services/googleSheetsService');
  const { GmailMonitor } = require('../workers/gmailMonitor') as typeof import('../workers/gmailMonitor');
  const { GmailProvider } = require('../services/email/GmailProvider') as typeof import('../services/email/GmailProvider');
  const { forgetSenderAddresses } = require('../services/senderIdentity') as typeof import('../services/senderIdentity');

  let passed = 0;
  const step = async (name: string, work: () => unknown) => {
    try {
      await work();
    } catch (error) {
      console.error(`[FAIL] ${name}`);
      throw error;
    }
    passed++;
    console.log(`[PASS] ${name}`);
  };
  const connect = (user: string) =>
    db.user_tokens!.push({ user_id: user, google_access_token: 'a', google_refresh_token: 'r', google_token_expiry: new Date(Date.now() + 3600000).toISOString() });
  const leadsOf = (user: string) => db.leads!.filter((l) => l.user_id === user);
  const UK = ['United Kingdom'];

  connect('u1');
  db.user_profiles!.push({
    user_id: 'u1', display_name: 'Asha Rao', title: 'Founder', agency_name: 'Rao Studio', portfolio_url: 'https://studio.example',
    calendly_url: 'https://calendly.com/asha', email: 'asha@studio.example', phone: '+44 20 7946 0999',
  });
  sheetErrors = 1;
  await runAdvancedScraper('u1', ['Dentist'], UK, 1, 1, { maxLeads: 6, automationMode: 'manual' });

  await step('every kind of business becomes a lead in the database', () => {
    const by = (name: string) => leadsOf('u1').find((l) => l.business_name === name);
    assert.equal(leadsOf('u1').length, 6);
    assert.equal(by('Bright Dental')!.email, 'info@bright-dental.example'); // hidden on the contact page
    assert.equal(by('Bright Dental')!.contact_phone, '+442079460001');
    assert.equal(by('No Website Dental')!.website, null);
    assert.equal(by('Site Down Dental')!.contact_phone, '02079460005');
    assert.equal(by('Old Mail Dental')!.email, null); // its domain cannot receive email
  });
  await step('the run stops at the requested number, using few searches', () => {
    assert.equal(lastRuns.get('u1')!.status, 'completed');
    assert.ok(requested.filter((u) => u.includes('serper')).length <= 4);
  });
  await step('all leads reach the Google Sheet, even after a quota error', () => {
    const rows = sheets['sheet-1']!.rows;
    assert.equal(rows.length, 7);
    assert.ok(rows.slice(1).every((r) => r && r.length === 38));
  });
  await step('"only save the leads" sends nothing to the AI or Gmail', async () => {
    await wait(1500);
    assert.ok(!requested.some((u) => u.includes('groq')));
    assert.equal(sentMail.length, 0);
  });

  await step('a second run adds only new businesses', async () => {
    await runAdvancedScraper('u1', ['Dentist'], UK, 1, 2, { maxLeads: 5, automationMode: 'manual' });
    assert.equal(leadsOf('u1').length, 7);
    assert.ok(leadsOf('u1').some((l) => l.email === 'team@web-found.example'));
    assert.ok(lastRuns.get('u1')!.alreadyKnownLeads >= 6);
    assert.ok(!requested.some((u) => /toolmaker|ranking/.test(u)), 'articles and suppliers are not crawled');
    assert.ok(!requested.includes(internalSite), 'private network addresses must not be requested');
  });

  await step('leads are still saved when Google is not connected', async () => {
    await runAdvancedScraper('u2', ['Dentist'], UK, 1, 2, { maxLeads: 5 });
    assert.ok(leadsOf('u2').length >= 5);
  });

  await step('a missing database gives a clear message', async () => {
    missingTables.add('leads');
    await runAdvancedScraper('u3', ['Dentist'], UK, 1, 1, { maxLeads: 5 });
    missingTables.delete('leads');
    assert.equal(lastRuns.get('u3')!.status, 'failed');
    assert.match(lastRuns.get('u3')!.message!, /setup\.sql/);
  });

  await step('stopping a run never starts the AI or email steps', async () => {
    connect('u4');
    requested = [];
    slowSites = 400;
    const run = runAdvancedScraper('u4', ['Dentist'], UK, 1, 1, { maxLeads: 100, automationMode: 'automatic' });
    await until('leads', () => leadsOf('u4').length > 0);
    activeRuns.get('u4')!.isCancelled = true;
    await run;
    slowSites = 0;
    await wait(1500);
    assert.equal(lastRuns.get('u4')!.status, 'idle');
    assert.ok(!requested.some((u) => u.includes('groq')));
  });

  const campaign = 'sheet-1';
  const rowOf = async (email: string) => {
    invalidateSheetCache();
    return (await getSheetLeads('u1', campaign)).find((l) => l.email === email)!;
  };

  await step('an AI outage marks leads as failed, so they can be retried', async () => {
    groqDown = true;
    await runAIAnalysisForCampaign(campaign, 'u1');
    groqDown = false;
    assert.equal((await rowOf('info@bright-dental.example')).ai_analysis_status, 'Failed');
  });
  await step('a used-up AI limit stops the step cleanly, without failing the leads', async () => {
    const { groq, resetAiLimits } = require('../services/aiEngine') as typeof import('../services/aiEngine');
    limitedModels.add('*');
    await assert.rejects(groq.chat.completions.create({ model: 'openai/gpt-oss-120b', messages: [{ role: 'user', content: 'hi' }] } as any), (err: any) => {
      assert.equal(err.name === 'AiLimitError' || /AI_LIMIT_REACHED/.test(err.message), true);
      assert.ok(err.resetAt > Date.now() + 60 * 60_000, 'reset time read from Groq');
      return true;
    });
    const before = (await rowOf('info@bright-dental.example')).ai_analysis_status;
    await runAIAnalysisForCampaign(campaign, 'u1');
    assert.equal((await rowOf('info@bright-dental.example')).ai_analysis_status, before, 'the lead is left to be tried again, not marked as failed again');
    const explained = require('../services/aiEngine').explainAiError(new (require('../services/aiEngine').AiLimitError)(Date.now() + 80 * 60_000));
    assert.match(explained, /free limit at Groq is used up\. It is available again in about 1 hour 20 minutes/);
    limitedModels.clear();
    resetAiLimits();
  });
  await step('analysis and writing work on retry, on the next model when one is used up', async () => {
    // The main model's limit is used up and the account may not use the first backup: the next one is used.
    limitedModels.add('openai/gpt-oss-120b');
    refusedModels.add('llama-3.3-70b-versatile');
    usedModels.length = 0;
    await runAIAnalysisForCampaign(campaign, 'u1');
    assert.ok(usedModels.length > 0 && usedModels.every((m) => m === 'openai/gpt-oss-20b'), usedModels.join());
    const engine = require('../services/aiEngine') as typeof import('../services/aiEngine');
    assert.match(engine.aiModelStatus().find((m) => m.model === 'llama-3.3-70b-versatile')!.refused!, /do not have access/);
    assert.match(engine.explainAiError(new engine.AiModelsError()), /can't use any of the AI models/);
    limitedModels.clear();
    refusedModels.clear();
    (require('../services/aiEngine') as typeof import('../services/aiEngine')).resetAiLimits();
    await runEmailGenerationForCampaign(campaign, 'u1');
    assert.equal((await rowOf('info@bright-dental.example')).email_generation_status, 'Ready');
    assert.equal((await rowOf('office@city-plumb.example')).email_generation_status, 'Manual Review');
  });
  await step('pressing Write analyses the leads that need it first, then writes them', async () => {
    const row = (await rowOf('info@bright-dental.example')).sheet_row_index;
    await updateSheetRowColumns('u1', campaign, row, [{ range: 'K', values: [['Failed']] }, { range: 'L', values: [['Failed']] }]);
    assert.equal((await getCampaignSheets('u1')).find((c) => c.id === campaign).write_todo, 0, 'not analysed, so not counted as ready to write');
    const started: any = await runEmailGenerationForCampaign(campaign, 'u1', undefined, { prepare: true });
    assert.equal(started.analysingFirst, 1);
    await until('analysed, then written', async () => (await rowOf('info@bright-dental.example')).email_generation_status === 'Ready');
    assert.equal((await rowOf('info@bright-dental.example')).ai_analysis_status, 'Completed');
  });
  await step('a note containing the word "limit" does not block the campaign', async () => {
    const info = (await getCampaignSheets('u1')).find((c) => c.id === campaign);
    assert.equal(info.send_limit_reached, false);
    assert.equal(info.next_stage, 'Email Campaign');
    assert.equal(info.needs_review, 1);
  });

  await step('only approved emails are sent, once each', async () => {
    await Promise.all([deliveryQueue.startCampaignDelivery(campaign, 'u1'), deliveryQueue.startCampaignDelivery(campaign, 'u1')]);
    await until('sending', () => sentMail.length >= 2);
    await wait(2500);
    assert.deepEqual(sentMail.map((m) => m.to).sort(), ['hello@happy-smiles.example', 'info@bright-dental.example']);
    assert.ok(sentMail.every((m) => m.html.includes('Reply "no"') && !m.html.includes('localhost')));
    assert.ok(sentMail[0]!.raw.split('\r\n').every((line) => line.length < 1000));
    assert.equal((await rowOf('info@bright-dental.example')).email_status, 'Sent');
  });
  await step('emails are rewritten when unprofessional, and carry full contact details', () => {
    for (const message of sentMail) {
      assert.equal(message.subject, 'Finding your practice on Google');
      assert.ok(!/finds you well|Boost/.test(message.html));
      assert.match(message.html, /Best regards,.*Asha Rao/s);
      for (const detail of ['+44 20 7946 0999', 'asha@studio.example', 'studio.example', 'calendly.com/asha']) assert.ok(message.html.includes(detail), detail);
    }
    const bright = sentMail.find((m) => m.to.startsWith('info@bright'))!;
    assert.ok(bright.html.includes('Hi Bright Dental team,'));
  });
  await step('the sent counter is stored and survives a restart', async () => {
    await until('settings', () => db.user_settings!.find((s) => s.user_id === 'u1')?.settings.sending?.emailsSentToday === 2);
  });

  await step('replies are answered, bounces recorded, personal mail untouched', async () => {
    inbox.push(
      mail('personal', 'Mum <mum@family.example>', 'Dinner', 'Are you coming on Sunday?'),
      mail('reply', 'Bright <info@bright-dental.example>', 'Re: An idea', 'Yes, let us have a call.\n\nOn Mon, 1 Dec 2026 at 10:00, Me wrote:\n> Hello'),
      mail('bounce', 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'Delivery Status Notification (Failure)', 'Address not found: hello@happy-smiles.example'),
    );
    await GmailMonitor.checkRepliesForUser('u1');
    assert.deepEqual([...markedRead].sort(), ['bounce', 'reply']);
    const answered = await rowOf('info@bright-dental.example');
    assert.equal(answered.meeting_status, 'Meeting Requested');
    assert.equal(answered.conversation_status, 'Yes, let us have a call.');
    assert.equal((await rowOf('hello@happy-smiles.example')).email_status, 'Bounced');
    const answer = sentMail.at(-1)!;
    assert.equal(answer.threadId, 'thread-reply');
    assert.ok(answer.html.includes('https://calendly.com/d/once'));
    await GmailMonitor.checkRepliesForUser('u1');
    assert.equal(sentMail.length, 3, 'a reply must only be answered once');
  });

  // ---- over HTTP, as the dashboard uses it
  const server = (io as any).httpServer;
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = (route: string, init: RequestInit = {}) =>
    fetch(`${base}${route}`, { ...init, headers: { authorization: 'Bearer token-u1', 'content-type': 'application/json' } });

  await step('only approved Google accounts can use the app', async () => {
    const as = (token: string, route: string, init: RequestInit = {}) =>
      fetch(`${base}${route}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
    const refused = await as('guest-g1', '/api/leads');
    assert.equal(refused.status, 403);
    assert.equal(((await refused.json()) as any).code, 'NO_ACCESS');
    assert.deepEqual(await (await as('guest-g1', '/api/access/me')).json(), { email: 'g1@guest.example', allowed: false, owner: false, open: false, contact: 'info@thedevscales.online' });
    assert.equal((await as('guest-g1', '/api/access/users', { method: 'POST', body: JSON.stringify({ email: 'g1@guest.example' }) })).status, 403, 'a stranger cannot add themselves');

    const added = await api('/api/access/users', { method: 'POST', body: JSON.stringify({ email: ' G1@Guest.example ', note: 'Designer' }) });
    assert.equal(added.status, 200);
    assert.equal((await as('guest-g1', '/api/leads')).status, 200, 'an added person gets in');
    const list: any = await (await api('/api/access/users')).json();
    assert.deepEqual(list.users.map((u: any) => u.email), ['owner@me.example', 'g1@guest.example']);
    assert.equal((await api('/api/access/users', { method: 'POST', body: JSON.stringify({ email: 'not-an-email' }) })).status, 400);
    assert.equal((await api('/api/access/users/owner%40me.example', { method: 'DELETE' })).status, 400, 'owners cannot be removed');

    assert.equal((await api('/api/access/users/g1%40guest.example', { method: 'DELETE' })).status, 200);
    assert.equal((await as('guest-g1', '/api/leads')).status, 403, 'a removed person is locked out again');
  });

  await step('a reviewed email can be approved, and is then sent', async () => {
    const row = (await rowOf('office@city-plumb.example')).sheet_row_index;
    // An email the AI held back can be written on request; it stays in review.
    assert.equal((await api(`/api/campaigns/${campaign}/leads/${row}/write`, { method: 'POST', body: JSON.stringify({ service: 'nope' }) })).status, 400);
    const written: any = await (await api(`/api/campaigns/${campaign}/leads/${row}/write`, { method: 'POST', body: JSON.stringify({ service: 'seo' }) })).json();
    assert.ok(written.subject && written.body.includes('<p'), JSON.stringify(written).slice(0, 200));
    assert.match(written.note, /Written on request \(SEO\)/);
    assert.equal((await rowOf('office@city-plumb.example')).email_generation_status, 'Manual Review', 'written, not approved');
    // Skipping takes it out of review and it is never sent.
    assert.equal((await api(`/api/campaigns/${campaign}/leads/${row}/skip`, { method: 'POST' })).status, 200);
    assert.equal((await rowOf('office@city-plumb.example')).email_generation_status, 'Skipped');
    assert.equal((await getCampaignSheets('u1')).find((c) => c.id === campaign).needs_review, 0);
    const summary = (await getCampaignSheets('u1')).find((c) => c.id === campaign);
    assert.deepEqual([summary.ai_todo, summary.write_todo, summary.ai_status, summary.email_generation_status], [0, 0, 'Completed', 'Completed'], 'finished steps show as done');
    assert.ok(summary.send_todo >= 0);
    const approved = await api(`/api/campaigns/${campaign}/leads/${row}/approve`, { method: 'POST', body: JSON.stringify({ subject: 'Edited', body: '<p>My text</p>' }) });
    assert.equal(approved.status, 200);

    // Send windows on, on a day that is not today anywhere: the email waits.
    const day = ((new Date().getUTCDay() + 3) % 7) + 1;
    const set = await api('/api/campaigns/sending-settings', { method: 'PUT', body: JSON.stringify({ sendWindow: { enabled: true, afternoon: false, days: [day], holidayBreak: false } }) });
    assert.equal(set.status, 200);
    await api(`/api/campaigns/${campaign}/run-campaign`, { method: 'POST' });
    const waiting = async () => ((await (await api('/api/campaigns/sending-settings')).json()) as any).schedule?.[campaign];
    await until('waiting for its send window', async () => Boolean((await waiting())?.nextAt));
    const plan = await waiting();
    assert.equal(plan.waiting, 1);
    assert.match(plan.reason, /next email goes out/);
    assert.ok(new Date(plan.nextAt).getTime() > Date.now());
    assert.ok(db.user_settings!.find((r) => r.user_id === 'u1')!.settings.deliveries?.[campaign], 'saved, so it carries on after a restart');
    await wait(800);
    assert.ok(!sentMail.some((m) => m.to === 'office@city-plumb.example'), 'nothing goes out before the window');

    // A restart forgets the queue in memory; the saved list brings it back.
    const states = (deliveryQueue as any).userStates as Map<string, any>;
    for (const state of states.values()) Object.assign(state, { queue: [], activeRun: null });
    states.clear();
    assert.equal(await waiting(), undefined);
    const { resumeDeliveries } = require('../workers/deliveryResumer') as typeof import('../workers/deliveryResumer');
    await resumeDeliveries();
    await until('waiting again after the restart', async () => (await waiting())?.waiting === 1);

    // Windows off again: the waiting email goes out by itself.
    await api('/api/campaigns/sending-settings', { method: 'PUT', body: JSON.stringify({ sendWindow: { enabled: false } }) });
    await until('approved email', () => sentMail.some((m) => m.to === 'office@city-plumb.example' && m.subject === 'Edited'));
    await until('row update', async () => (await rowOf('office@city-plumb.example')).email_status === 'Sent');
    await until('no longer listed as waiting', () => !db.user_settings!.find((r) => r.user_id === 'u1')!.settings.deliveries?.[campaign]);
    assert.equal(await waiting(), undefined);
  });
  await step('follow-ups are really sent after 3 days without a reply', async () => {
    const row = (await rowOf('office@city-plumb.example')).sheet_row_index;
    await updateSheetRowColumns('u1', campaign, row, [{ range: 'O', values: [[new Date(Date.now() - 4 * 86400000).toISOString()]] }]);
    const before = sentMail.length;
    const result: any = await (await api(`/api/campaigns/${campaign}/run-followups`, { method: 'POST' })).json();
    assert.match(result.message, /Sending 1 follow-up/);
    await until('follow-up', () => sentMail.length === before + 1);
    assert.equal(sentMail.at(-1)!.subject, 'Re: Edited');
    await until('count', async () => (await rowOf('office@city-plumb.example')).follow_up_count === 1);
  });
  await step('follow-ups wait for the lead\'s working hours', async () => {
    const row = (await rowOf('office@city-plumb.example')).sheet_row_index;
    await updateSheetRowColumns('u1', campaign, row, [{ range: 'AD', values: [[new Date(Date.now() - 4 * 86400000).toISOString()]] }]);
    const day = ((new Date().getUTCDay() + 3) % 7) + 1; // a day that is not today anywhere
    await api('/api/campaigns/sending-settings', { method: 'PUT', body: JSON.stringify({ sendWindow: { enabled: true, days: [day] } }) });
    const before = sentMail.length;
    const result: any = await (await api(`/api/campaigns/${campaign}/run-followups`, { method: 'POST' })).json();
    assert.match(result.message, /Sending 1 follow-up/);
    const { currentProgress } = require('../services/progressBoard') as typeof import('../services/progressBoard');
    await until('waiting for working hours', () => currentProgress(campaign)?.stage === 'Follow-ups' && currentProgress(campaign)?.status === 'Scheduled');
    assert.match(String(currentProgress(campaign)!.reason), /working hours.*next goes out/);
    await wait(600);
    assert.equal(sentMail.length, before, 'nothing goes out before their working hours');
    await api('/api/campaigns/sending-settings', { method: 'PUT', body: JSON.stringify({ sendWindow: { enabled: false } }) });
    await until('follow-up sent once hours allow', () => sentMail.length === before + 1);
    await until('count', async () => (await rowOf('office@city-plumb.example')).follow_up_count === 2);
    // Give this extra send back, so the steps below keep the same daily allowance.
    const { accountSendingTracker } = require('../services/accountSendingTracker') as typeof import('../services/accountSendingTracker');
    const account = await accountSendingTracker.getAccountConfig('u1');
    Object.assign(account, { emailsSentToday: account.emailsSentToday - 1, isCooldownActive: false, cooldownStartTime: undefined, nextAvailableTime: undefined, currentSendingStatus: 'idle' });
  });
  await step('a question gets an AI reply to edit and send at the right time, in the same thread', async () => {
    const replies = require('../services/replyDrafts') as typeof import('../services/replyDrafts');
    inbox.push(mail('question', 'City Plumbing <office@city-plumb.example>', 'Re: Edited', 'How much would this cost?'));
    await GmailMonitor.checkRepliesForUser('u1');
    const listed: any = await (await api('/api/replies')).json();
    const draft = listed.replies.find((r: any) => r.lead_email === 'office@city-plumb.example');
    assert.ok(draft, 'the reply is listed');
    assert.equal(draft.status, 'draft');
    assert.equal(draft.draft, 'Good question, I will confirm that.', 'the AI answer is kept, not thrown away');
    assert.equal(draft.thread_id, 'thread-question');
    assert.equal(draft.their_message, 'How much would this cost?');
    await GmailMonitor.checkRepliesForUser('u1');
    assert.equal(db.reply_drafts!.filter((r) => r.lead_email === 'office@city-plumb.example').length, 1, 'one draft per message');

    // Edit, then ask the AI to rewrite with a note.
    assert.equal((await api(`/api/replies/${draft.id}`, { method: 'PUT', body: JSON.stringify({ draft: '' }) })).status, 400);
    const edited: any = await (await api(`/api/replies/${draft.id}`, { method: 'PUT', body: JSON.stringify({ draft: 'My own words.' }) })).json();
    assert.equal(edited.draft, 'My own words.');
    const rewritten: any = await (await api(`/api/replies/${draft.id}/write`, { method: 'POST', body: JSON.stringify({ instruction: 'shorter' }) })).json();
    assert.equal(rewritten.draft, 'Thanks. I will confirm the price today.');

    // "At the right time" outside their hours: it waits, and the sender leaves it.
    const day = ((new Date().getUTCDay() + 3) % 7) + 1;
    await api('/api/campaigns/sending-settings', { method: 'PUT', body: JSON.stringify({ sendWindow: { enabled: true, days: [day] } }) });
    const before = sentMail.length;
    const scheduled: any = await (await api(`/api/replies/${draft.id}/schedule`, { method: 'POST', body: JSON.stringify({ when: 'best' }) })).json();
    assert.equal(scheduled.status, 'scheduled');
    assert.ok(new Date(scheduled.send_at).getTime() > Date.now());
    assert.match(scheduled.send_at_text, /\w{3} \d{1,2} \w{3}, 9:00 am .* time/);
    assert.equal(await replies.sendDueReplies(new Date(Date.now() + 10 * 86400000)), 0, 'still outside their hours');
    assert.equal(sentMail.length, before);
    const back: any = await (await api(`/api/replies/${draft.id}/unschedule`, { method: 'POST' })).json();
    assert.equal(back.status, 'draft');

    // Send now: it goes out in the same Gmail thread, once.
    await api(`/api/replies/${draft.id}/schedule`, { method: 'POST', body: JSON.stringify({ when: 'now' }) });
    assert.equal(await replies.sendDueReplies(), 1);
    const sent = sentMail.at(-1)!;
    assert.equal(sent.to, 'office@city-plumb.example');
    assert.equal(sent.threadId, 'thread-question');
    assert.equal(sent.subject, 'Re: Edited');
    assert.ok(sent.html.includes('Thanks. I will confirm the price today.'));
    assert.equal(await replies.sendDueReplies(), 0, 'never sent twice');
    assert.equal(db.reply_drafts!.find((r) => r.id === draft.id)!.status, 'sent');
    assert.equal((await rowOf('office@city-plumb.example')).ai_reply_status, 'Replied');
    assert.equal((await api(`/api/replies/${draft.id}`, { method: 'PUT', body: JSON.stringify({ draft: 'too late' }) })).status, 409);
    await api('/api/campaigns/sending-settings', { method: 'PUT', body: JSON.stringify({ sendWindow: { enabled: false } }) });
  });
  await step('replies from before the Replies page are brought in from the sheets, once', async () => {
    const replies = require('../services/replyDrafts') as typeof import('../services/replyDrafts');
    // An older reply nobody answered, recorded only in the sheet.
    const row = (await rowOf('hello@happy-smiles.example')).sheet_row_index;
    await updateSheetRowColumns('u1', campaign, row, [
      { range: 'X', values: [['Reply Received']] },
      { range: 'Y', values: [['2026-12-20T10:00:00.000Z']] },
      { range: 'Z', values: [['Needs Your Reply']] },
      { range: 'AA', values: [['Can you send some examples of your work?']] },
    ]);
    const before = db.reply_drafts!.length;
    const added = await replies.importEarlierReplies('u1', true);
    assert.equal(added, 1, 'only the reply not on the page yet');
    const happy = db.reply_drafts!.find((r) => r.lead_email === 'hello@happy-smiles.example')!;
    assert.equal(happy.status, 'draft');
    assert.equal(happy.their_message, 'Can you send some examples of your work?');
    assert.equal(happy.created_at, '2026-12-20T10:00:00.000Z');
    await until('the AI writes its answer', () => db.reply_drafts!.find((r) => r.id === happy.id)!.draft.length > 0);
    // The meeting request answered automatically earlier shows under Sent.
    const bright = db.reply_drafts!.find((r) => r.lead_email === 'info@bright-dental.example')!;
    assert.equal(bright.status, 'sent');
    assert.match(bright.draft, /booking link was sent/);
    // The one already on the page is not added again, and a second import adds nothing.
    assert.equal(db.reply_drafts!.filter((r) => r.lead_email === 'office@city-plumb.example').length, 1);
    assert.equal(await replies.importEarlierReplies('u1', true), 0);
    assert.equal(db.reply_drafts!.length, before + added);
    const listed: any = await (await api('/api/replies')).json();
    assert.ok(listed.replies.some((r: any) => r.lead_email === 'hello@happy-smiles.example'));
  });
  await step('emails can be sent from a confirmed "Send mail as" address, and never from an unconfirmed one', async () => {
    const listed: any = await (await api('/api/sender')).json();
    assert.deepEqual(listed.addresses.map((a: any) => [a.email, a.verified, a.primary]), [
      ['owner@me.example', true, true], ['info@toolout.example', true, false], ['me@pending.example', false, false],
    ]);
    assert.equal(listed.current, 'owner@me.example');
    assert.equal(listed.choice.chosen, false);

    const pending = await api('/api/sender', { method: 'PUT', body: JSON.stringify({ fromEmail: 'me@pending.example' }) });
    assert.equal(pending.status, 400);
    assert.match(((await pending.json()) as any).error, /not confirmed yet/);
    assert.equal((await api('/api/sender', { method: 'PUT', body: JSON.stringify({ fromEmail: 'someone@else.example' }) })).status, 400);
    assert.equal((await api('/api/sender', { method: 'PUT', body: JSON.stringify({ fromEmail: 'info@toolout.example', replyTo: 'stranger@x.example' }) })).status, 400, 'replies only to your own addresses');

    const saved = await api('/api/sender', { method: 'PUT', body: JSON.stringify({ fromEmail: 'INFO@toolout.example', replyTo: 'owner@me.example' }) });
    assert.equal(saved.status, 200);
    const send = () => new GmailProvider().sendEmail({ userId: 'u1', campaignId: 'c', leadId: 'l', rowIndex: 2, toEmail: 'lead@biz.example', subject: 'Hi', htmlBody: '<p>x</p>' });
    const before = sentMail.length;
    assert.equal((await send()).success, true);
    assert.match(sentMail.at(-1)!.raw, /^From: "ToolOut Team" <info@toolout\.example>$/m);
    assert.match(sentMail.at(-1)!.raw, /^Reply-To: owner@me\.example$/m);

    // The address is removed from Gmail: nothing may go out from it, or from anywhere else.
    sendAsList.splice(1, 1);
    forgetSenderAddresses('u1');
    const refused = await send();
    assert.equal(refused.success, false);
    assert.equal(refused.error!.category, 'SENDER_NOT_READY');
    assert.equal(sentMail.length, before + 1);
    assert.equal(((await (await api('/api/sender')).json()) as any).currentOk, false);

    // Back to the main address: no From header, Gmail fills it in.
    assert.equal((await api('/api/sender', { method: 'PUT', body: JSON.stringify({ fromEmail: '' }) })).status, 200);
    assert.equal((await send()).success, true);
    assert.doesNotMatch(sentMail.at(-1)!.raw, /^From:/m);
    assert.doesNotMatch(sentMail.at(-1)!.raw, /^Reply-To:/m);
    await new Promise((r) => setTimeout(r, 50)); // counting happens just after the send
    sendAsList.splice(1, 0, { sendAsEmail: 'info@toolout.example', displayName: 'ToolOut Team', verificationStatus: 'accepted' });
    forgetSenderAddresses('u1');
    const counted: any = await (await api('/api/sender?refresh=1')).json();
    assert.equal(counted.counts['info@toolout.example'].sent, 1, 'one email went out from the alias');
    assert.ok(counted.counts['owner@me.example'].sent >= 1, 'sends from the main address are counted too');
    assert.equal(counted.counts['me@pending.example'].sent, 0);
    assert.ok(counted.counts['info@toolout.example'].lastSentAt);
    // Phone notifications: the server makes its push keys once, and phones can sign up and leave.
    const key1: any = await (await api('/api/push/key')).json();
    const key2: any = await (await api('/api/push/key')).json();
    assert.ok(String(key1.publicKey).length > 60, JSON.stringify(key1));
    assert.equal(key1.publicKey, key2.publicKey);
    assert.equal(db.app_secrets!.length, 1);
    const fakeSub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'BOr3Mz7r6Vw8w8Xg0J9k0u6Hj9y1J0m2E1o7tU6c4N2p0q8R5s3T1v9W7x5Y3z1A9b7C5d3E1f9G7h5I3j1K', auth: 'x2Lq9V0bW8cY7dZ6eA5f' } };
    const subscribed: any = await (await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: fakeSub }) })).json();
    assert.equal(subscribed.devices, 1, JSON.stringify(subscribed));
    assert.equal((await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: { endpoint: 'x' } }) })).status, 400);
    assert.equal(((await (await api('/api/push/status')).json()) as any).devices, 1);
    assert.equal(((await (await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: fakeSub.endpoint }) })).json()) as any).devices, 0);
    const perCampaign: any = await (await api('/api/sender/campaigns')).json();
    await until('campaign addresses saved', async () => ((await (await api('/api/sender/campaigns')).json()) as any).campaigns.c?.['']?.sent === 1);
    assert.equal(perCampaign.campaigns.c['info@toolout.example'].sent, 1, 'the campaign shows the alias it sent from');
    sentMail.splice(before);
  });

  await step('the leads API filters, counts and exports, for signed-in users only', async () => {
    assert.equal((await fetch(`${base}/api/leads`)).status, 401);
    const all: any = await (await api('/api/leads')).json();
    assert.deepEqual(all.counts, { total: 7, email: 4, phone: 5, noWebsite: 1, ready: 0, review: 0, sent: 3 });
    const found: any = await (await api('/api/leads?type=email&search=bright')).json();
    assert.equal(found.total, 1);
    const csv = await (await api('/api/leads/export')).text();
    assert.equal(csv.trim().split('\r\n').length, 8);
    assert.ok(csv.includes(`'=SUM`));
  });
  await step('unchanged sheets are not read again, and a failure is reported as one', async () => {
    await getCampaignSheets('u1');
    invalidateSheetCache('none'); // only the campaign list has to be built again
    requested = [];
    await Promise.all([getCampaignSheets('u1'), getCampaignSheets('u1')]);
    assert.equal(requested.filter((u) => u.includes('/drive/')).length, 1);
    assert.equal(requested.filter((u) => u.includes('/values/')).length, 0);
    const other = await fetch(`${base}/api/campaigns`, { headers: { authorization: 'Bearer token-nobody' } });
    assert.equal(other.status, 424);
    assert.match(((await other.json()) as any).error, /Google is not connected/);
  });
  await step('leads from older sheets can be imported, once', async () => {
    db.leads = db.leads!.filter((l) => l.user_id !== 'u1');
    const first: any = await (await api('/api/leads/import', { method: 'POST' })).json();
    assert.equal(first.imported, 7);
    const again: any = await (await api('/api/leads/import', { method: 'POST' })).json();
    assert.equal(again.imported, 0);
    const stats: any = await (await api('/api/leads/stats?timeZone=Asia/Calcutta')).json();
    assert.equal(stats.days.length, 14);
    assert.equal(stats.days.at(-1).total, 7);
    assert.deepEqual(stats.keywords[0], { name: 'Dentist', total: 7, email: 4 });
  });
  await step('picked leads can be written and sent from My Leads, and only those', async () => {
    const add = (name: string, email: string) => {
      db.leads!.push({ id: `pick-${email.split('@')[0]}`, user_id: 'u1', business_name: name, email, website: `https://${email.split('@')[1]}/`, search_keyword: 'Dentist', country: 'United Kingdom', created_at: new Date().toISOString() });
    };
    add('About Us', 'hello@solo.example');
    add('Other &amp; Co', 'hello@other.example');
    add('Big Brand', 'media@brand.example');
    const status = async () => ((await (await api('/api/leads/action')).json()) as any).state;
    const act = async (action: string, ids: string[]) => {
      const res = await api('/api/leads/action', { method: 'POST', body: JSON.stringify({ action, ids }) });
      assert.equal(res.status, 200);
      await until(action, async () => (await status()).status !== 'running');
      return status();
    };
    assert.equal((await api('/api/leads/action', { method: 'POST', body: JSON.stringify({ action: 'send' }) })).status, 400, 'no selection is never everything');

    const before = sentMail.length;
    const early = await act('send', ['pick-hello']);
    assert.match(early.message, /Nothing to send/);
    db.leads!.find((l) => l.email === 'hello@other.example')!.id = 'pick-other';

    const written = await act('write', ['pick-hello', 'pick-media']);
    assert.match(written.message, /1 email is ready to send/);
    assert.match(written.message, /1 skipped: the address belongs to a press/);
    assert.equal(sentMail.length, before, 'writing must not send');
    const solo = db.leads!.find((l) => l.id === 'pick-hello')!;
    assert.equal(solo.email_generation_status, 'Ready');
    const own = Object.values(sheets).filter((s) => s.name.includes('My Leads'));
    assert.equal(own.length, 1);

    // A second selection goes into the same sheet, below the first.
    await act('analyze', ['pick-other']);
    assert.equal(db.leads!.find((l) => l.id === 'pick-other')!.ai_analysis_status, 'Completed', 'My leads shows the lead as analysed');
    assert.equal(Object.values(sheets).filter((s) => s.name.includes('My Leads')).length, 1);
    assert.deepEqual(own[0]!.rows.slice(1).map((r) => r[3]), ['hello@solo.example', 'hello@other.example']);

    const shown: any = await (await api('/api/leads/pick-hello/email')).json();
    assert.ok(shown.lead.generated_email_body.includes('<p style="margin: 0 0 14px;">Hello,</p>'), 'a page title is not used as a name');
    const list: any = await (await api('/api/leads?type=ready')).json();
    assert.deepEqual(list.leads.map((l: any) => l.business_name), ['solo.example']);

    assert.match((await act('send', ['pick-hello', 'pick-other'])).message, /Sending 1 email.*1 have no approved email/);
    await until('picked email', () => sentMail.length === before + 1);
    await until('status', () => solo.email_status === 'Sent');
    assert.match((await act('send', ['pick-hello'])).message, /already emailed/);

    // One button does everything: writes the email and queues it for sending.
    const { accountSendingTracker } = require('../services/accountSendingTracker') as typeof import('../services/accountSendingTracker');
    accountSendingTracker.resetCooldown('u1'); // the steps above used the daily limit
    const everything = await act('all', ['pick-other']);
    assert.equal(everything.action, 'all');
    assert.match(everything.message, /1 email is ready to send\. Sending 1 email/);
    await until('the analysed lead is written and sent', () => sentMail.some((m) => m.to === 'hello@other.example'));
    await until('status', () => db.leads!.find((l) => l.id === 'pick-other')!.email_status === 'Sent');

    await api('/api/leads/remove', { method: 'POST', body: JSON.stringify({ ids: ['pick-media'] }) });
    const all: any = await (await api('/api/leads?search=brand')).json();
    assert.equal(all.total, 0);
  });
  await step('sender details are checked, saved and used', async () => {
    const save = (body: object) => api('/api/leads/profile', { method: 'PUT', body: JSON.stringify(body) });
    assert.equal((await save({ display_name: 'A', agency_name: 'B', portfolio_url: 'javascript:alert(1)' })).status, 400);
    assert.equal((await save({ display_name: 'Ravi', agency_name: 'Ravi Web', phone: '123456789' })).status, 200);
    const preview: any = await (await api('/api/leads/profile/preview')).json();
    assert.ok(preview.html.includes('Ravi Web') && !preview.html.includes('calendly'));
  });
  await step('the setup check reports what is missing', async () => {
    const { checks }: any = await (await api('/api/leads/setup')).json();
    assert.deepEqual(checks.map((c: any) => [c.id, c.ok]), [['database', true], ['search', true], ['google', true], ['ai', true], ['sender', true]]);
  });
  await step('starting a run over HTTP works, and a second start is refused', async () => {
    const start = () => api('/api/scraper/start', { method: 'POST', body: JSON.stringify({ keywords: ['Cafe', 5, ' '], countries: UK, maxLeads: 5 }) });
    slowSites = 300;
    const answers = await Promise.all([start(), start()]); // a double click
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 400]);
    await api('/api/scraper/cancel', { method: 'POST' });
    await until('stop', () => !activeRuns.has('u1'));
    slowSites = 0;
  });
  await step('live updates need a valid sign-in', async () => {
    const handshake = await fetch(`${base}/socket.io/?EIO=4&transport=polling`);
    const sid = JSON.parse((await handshake.text()).slice(1)).sid;
    const session = `${base}/socket.io/?EIO=4&transport=polling&sid=${sid}`;
    await fetch(session, { method: 'POST', body: '40{"token":"wrong"}' });
    assert.match(await (await fetch(session)).text(), /unauthorized/);
  });

  console.log(`\n=== FULL RUN: ${passed} passed ===`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
