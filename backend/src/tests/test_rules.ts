/** Rules that decide who is a lead and who may be emailed. No network needed. */
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL ||= 'http://supabase.test';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
process.env.TRACKING_SECRET = 'test-secret';

import assert from 'node:assert/strict';

async function main() {
  const { rankBusinessEmails, extractEmailsFromText, parseHtmlSignals, isIgnoredWebsite, chooseCompanyName } = require('../services/scraperExtraction') as typeof import('../services/scraperExtraction');
  const { generateLeadQueries, generateDorkQueries } = require('../services/dorkGenerator') as typeof import('../services/dorkGenerator');
  const { toCsv } = require('../services/leadStore') as typeof import('../services/leadStore');
  const { isReadyToSend } = require('../services/googleSheetsService') as typeof import('../services/googleSheetsService');
  const { GmailMonitor } = require('../workers/gmailMonitor') as typeof import('../workers/gmailMonitor');
  const { GmailProvider } = require('../services/email/GmailProvider') as typeof import('../services/email/GmailProvider');
  const { addTracking, verifyClickUrl } = require('../utils/trackingTokens') as typeof import('../utils/trackingTokens');
  const { stripQuotedText, classifyReply } = require('../services/replyService') as typeof import('../services/replyService');
  const { accountSendingTracker } = require('../services/accountSendingTracker') as typeof import('../services/accountSendingTracker');

  let passed = 0;
  const test = async (name: string, work: () => unknown) => {
    await work();
    passed++;
    console.log(`[PASS] ${name}`);
  };
  const site = 'https://acme.example/';

  await test('designer credit on another domain is not used as the lead email', () =>
    assert.deepEqual(rankBusinessEmails([{ email: 'hi@webagency.io', source: 'visible-text', pageUrl: site }], site), []));
  await test('placeholder and technical addresses are rejected', () =>
    assert.deepEqual(extractEmailsFromText('you@domain.com abc123@sentry.wixpress.com your-email@acme.com name@acme.com'), []));
  await test('entity-encoded addresses are decoded', () =>
    assert.ok(extractEmailsFromText(parseHtmlSignals('<p>info&#64;acme&#46;com</p>', site).visibleText).includes('info@acme.com')));
  await test('company names are decoded', () => assert.equal(chooseCompanyName(['Smith &amp; Sons']), 'Smith & Sons'));
  await test('directories are not treated as businesses', () => assert.ok(isIgnoredWebsite('https://www.yell.com/x')));

  const queries = generateLeadQueries(['Dentist', 'Plumber'], ['United Kingdom', 'Canada']);
  await test('local business searches come first and mix keywords and countries', () =>
    assert.deepEqual(queries.slice(0, 4).map((q) => [q.type, q.keyword, q.country]), [
      ['places', 'Dentist', 'United Kingdom'], ['places', 'Dentist', 'Canada'],
      ['places', 'Plumber', 'United Kingdom'], ['places', 'Plumber', 'Canada'],
    ]));
  await test('a keyword that names a city is searched as written', () =>
    assert.equal(generateLeadQueries(['dentist in Leeds'], ['United Kingdom']).filter((q) => q.type === 'places').length, 1));
  await test('plurals are correct', () => {
    assert.ok(generateDorkQueries('Attorney', 'Canada')[0]!.startsWith('Attorneys'));
    assert.ok(generateDorkQueries('Agency', 'Canada')[0]!.startsWith('Agencies'));
  });

  await test('CSV keeps phone numbers and disarms formulas', () => {
    const csv = toCsv([{ business_name: '=HYPERLINK("x")', contact_phone: '+44 20 7946 0000' }]);
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`) && csv.includes('"+44 20 7946 0000"'));
  });

  const ready = { email: 'a@b.co', email_generation_status: 'Ready', generated_email_subject: 's', generated_email_body: 'b', email_status: 'Pending' };
  await test('only approved, unsent emails may be sent', () => {
    assert.ok(isReadyToSend(ready));
    for (const change of [
      { email_generation_status: 'Manual Review' }, { email_status: 'Sent' }, { email_status: 'Sending' },
      { email_status: 'Bounced' }, { generated_email_body: '' }, { reply_status: 'Reply Received' }, { email: 'N/A' },
    ]) assert.ok(!isReadyToSend({ ...ready, ...change }), JSON.stringify(change));
  });

  const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
  await test('follow-ups wait 3 days, stop after 3, and stop on any reply', () => {
    const lead = { email_status: 'Sent', sent_time: ago(4), follow_up_count: 0 };
    assert.ok(GmailMonitor.needsFollowup(lead));
    assert.ok(!GmailMonitor.needsFollowup({ ...lead, sent_time: ago(1) }));
    assert.ok(!GmailMonitor.needsFollowup({ ...lead, sent_time: ago(8), last_follow_up_date: ago(1) }));
    assert.ok(!GmailMonitor.needsFollowup({ ...lead, follow_up_count: 3 }));
    assert.ok(!GmailMonitor.needsFollowup({ ...lead, reply_status: 'Reply Received' }));
    assert.ok(!GmailMonitor.needsFollowup({ ...lead, email_status: 'Bounced' }));
  });

  await test('a disconnected Gmail account stops the queue', () =>
    assert.ok(new GmailProvider().classifyError({ code: 'GOOGLE_REAUTH_REQUIRED', message: 'reconnect' }).isFatalForAccount));
  await test('the word "author" in an error is not an auth failure', () =>
    assert.equal(new GmailProvider().classifyError(new Error('author missing')).category, 'UNKNOWN_ERROR'));

  await test('tracking is only added with a public backend address', () => {
    const html = '<a href="https://acme.example/a?x=1&amp;y=2">Go</a>';
    process.env.BACKEND_URL = 'http://localhost:5000';
    assert.equal(addTracking(html, 'c', 'u', 2), html);
    process.env.BACKEND_URL = 'https://api.acme.example';
    const link = new URL(addTracking(html, 'c', 'u', 2).match(/href="([^"]+)"/)![1]!.replace(/&amp;/g, '&'));
    const token = link.pathname.split('/').pop()!;
    assert.equal(link.searchParams.get('url'), 'https://acme.example/a?x=1&y=2');
    assert.ok(verifyClickUrl(token, link.searchParams.get('url')!, link.searchParams.get('s')!));
    assert.ok(!verifyClickUrl(token, 'https://evil.example', link.searchParams.get('s')!));
  });

  await test('quoted text is removed from replies', () =>
    assert.equal(stripQuotedText('Yes please\n\nOn Mon, 1 Dec 2026 at 10:00, Me <me@x.co> wrote:\n> unsubscribe'), 'Yes please'));
  await test('opt-outs are honoured without the AI', async () => {
    const tenant = { name: '', title: '', agencyName: '', portfolioUrl: '', calendlyFallbackUrl: '' };
    for (const text of ['No', 'no thanks.', 'Please remove me from your list', 'Not interested']) {
      assert.equal((await classifyReply(text, tenant)).intent, 'REJECTED', text);
    }
  });

  await test('the sent counter resets 24 hours after the first email', async () => {
    const config = await accountSendingTracker.getAccountConfig('rules-user');
    accountSendingTracker.recordSend(config);
    assert.equal(config.emailsSentToday, 1);
    config.windowStartTime = ago(1.1);
    assert.ok(accountSendingTracker.canSend(config).allowed);
    assert.equal(config.emailsSentToday, 0);
  });

  console.log(`\n=== RULES: ${passed} passed ===`);
  process.exit(0);
}

main().catch((error) => {
  console.error('[FAIL]', error);
  process.exit(1);
});
