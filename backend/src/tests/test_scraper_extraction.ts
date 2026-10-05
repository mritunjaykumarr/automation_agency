/**
 * Unit tests for the scraper's pure extraction helpers.
 *
 * These exercise the email extraction, safe deobfuscation, JSON-LD parsing, raw
 * HTML scanning, and business-email selection WITHOUT any network or browser, so
 * they can run anywhere. Run with:  npx ts-node src/tests/test_scraper_extraction.ts
 */
import {
  chooseBusinessEmail,
  emailsFromJsonLd,
  extractEmailsFromHtml,
  extractEmailsFromText,
  extractRawEmailTokensFromText,
  looksJsRendered,
  parseHtmlSignals,
  type EmailCandidate,
} from '../services/scraperExtraction';

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string) {
  if (condition) {
    console.log(`[PASS] ${name}`);
    passed++;
  } else {
    console.error(`[FAIL] ${name}`);
    failed++;
  }
}

function has(list: string[], email: string): boolean {
  return list.includes(email.toLowerCase());
}

console.log('=== SCRAPER EXTRACTION TESTS ===\n');

// ---------- Direct email extraction ----------
{
  const emails = extractEmailsFromText('Reach us at info@acme.com or sales@acme.co.uk today.');
  assert(has(emails, 'info@acme.com'), 'direct: finds info@acme.com');
  assert(has(emails, 'sales@acme.co.uk'), 'direct: finds multi-part TLD sales@acme.co.uk');
}

// ---------- Raw extraction must precede validation ----------
{
  const rawEmails = extractRawEmailTokensFromText('noreply@facebook.com and info@acme.com');
  assert(has(rawEmails, 'noreply@facebook.com'), 'raw: retains candidates rejected by validation');
  assert(has(rawEmails, 'info@acme.com'), 'raw: retains valid candidates');
}

// ---------- Safe deobfuscation (must convert real obfuscation) ----------
{
  assert(has(extractEmailsFromText('john [at] brightdental [dot] com'), 'john@brightdental.com'), 'obfuscation: [at]/[dot]');
  assert(has(extractEmailsFromText('john(at)brightdental(dot)com'), 'john@brightdental.com'), 'obfuscation: (at)/(dot)');
  assert(has(extractEmailsFromText('john AT brightdental DOT com'), 'john@brightdental.com'), 'obfuscation: spaced AT/DOT words');
  assert(
    has(extractEmailsFromText('info [at] company [dot] co [dot] uk'), 'info@company.co.uk'),
    'obfuscation: multi-part domain co.uk',
  );
}

// ---------- Deobfuscation must NOT corrupt ordinary prose ----------
{
  assert(extractEmailsFromText('Please meet us at the office at 3pm.').length === 0, 'prose: "meet us at the office" yields nothing');
  assert(extractEmailsFromText('We are located in Bath and Chatham.').length === 0, 'prose: words containing "at" are not corrupted');
  assert(extractEmailsFromText('The dot on the map marks our store.').length === 0, 'prose: standalone "dot" is not treated as a separator');
  assert(
    // real email adjacent to the word "at" still survives
    has(extractEmailsFromText('Email us at hello@brand.com for details.'), 'hello@brand.com'),
    'prose+email: real address near the word "at" survives',
  );
}

// ---------- Asset filenames must not be mistaken for emails ----------
{
  const html = '<img srcset="logo@2x.png 2x, sprite@3x.svg 3x"><a href="mailto:hi@shop.com">Email</a>';
  const emails = extractEmailsFromHtml(html);
  assert(!has(emails, 'logo@2x.png') && !has(emails, 'sprite@3x.svg'), 'assets: retina image filenames rejected');
  assert(has(emails, 'hi@shop.com'), 'assets: real mailto still extracted alongside asset noise');
}

// ---------- JSON-LD email extraction ----------
{
  const scripts = [
    JSON.stringify({ '@type': 'Organization', name: 'Acme', email: 'hello@acme.com' }),
    JSON.stringify({ '@type': 'LocalBusiness', contactPoint: { '@type': 'ContactPoint', email: 'mailto:desk@acme.com' } }),
  ];
  const emails = emailsFromJsonLd(scripts);
  assert(has(emails, 'hello@acme.com'), 'json-ld: top-level email field');
  assert(has(emails, 'desk@acme.com'), 'json-ld: nested contactPoint email (mailto stripped)');
}

// ---------- Raw HTML extraction ----------
{
  const html = `
    <html><head>
      <script type="application/ld+json">{"@type":"Store","email":"store@shop.com"}</script>
    </head><body>
      <a href="mailto:orders@shop.com">Order</a>
      <footer>General enquiries: team@shop.com</footer>
    </body></html>`;
  const emails = extractEmailsFromHtml(html);
  assert(has(emails, 'orders@shop.com'), 'html: mailto href');
  assert(has(emails, 'store@shop.com'), 'html: json-ld email');
  assert(has(emails, 'team@shop.com'), 'html: footer visible text');
}

// ---------- parseHtmlSignals ----------
{
  const html = `<html><head><title>Acme Ltd | Home</title>
    <link rel="canonical" href="https://acme.com/"/>
    <meta property="og:site_name" content="Acme"/></head>
    <body><a href="/contact-us">Contact</a><a href="https://acme.com/about">About us</a>
    <a href="mailto:hi@acme.com">Email</a><a href="tel:+441234567890">Call</a></body></html>`;
  const signals = parseHtmlSignals(html, 'https://acme.com/');
  assert(signals.title === 'Acme Ltd | Home', 'signals: title parsed');
  assert(signals.mailtoHrefs.some((m) => m.includes('hi@acme.com')), 'signals: mailto captured');
  assert(signals.telHrefs.some((t) => t.includes('441234567890')), 'signals: tel captured');
  assert(signals.links.some((l) => l.href === 'https://acme.com/contact-us'), 'signals: relative link resolved to absolute');
  assert(signals.ogSiteName === 'Acme', 'signals: og:site_name meta parsed');
}

// ---------- looksJsRendered ----------
{
  const shell = parseHtmlSignals('<html><body><div id="root"></div></body></html>', 'https://x.com/');
  assert(looksJsRendered(shell) === true, 'jsRendered: empty SPA shell → true');
  const rich = parseHtmlSignals(
    '<html><body>' + '<p>Lots of real content about our business. </p>'.repeat(20) + '<a href="mailto:info@x.com">Email</a></body></html>',
    'https://x.com/',
  );
  assert(looksJsRendered(rich) === false, 'jsRendered: content-rich page with mailto → false');
}

// ---------- chooseBusinessEmail selection ----------
{
  const website = 'https://acme.com/';
  const candidates: EmailCandidate[] = [
    { email: 'random@partner.io', source: 'visible-text', pageUrl: 'https://acme.com/' },
    { email: 'info@acme.com', source: 'mailto', pageUrl: 'https://acme.com/contact' },
  ];
  assert(chooseBusinessEmail(candidates, website) === 'info@acme.com', 'choose: prefers company-domain mailto on contact page');

  // Generic business email is NOT discarded when it is the only company email.
  const onlyGeneric: EmailCandidate[] = [{ email: 'sales@acme.com', source: 'visible-text', pageUrl: 'https://acme.com/' }];
  assert(chooseBusinessEmail(onlyGeneric, website) === 'sales@acme.com', 'choose: keeps generic sales@ (not over-filtered)');

  // Free-provider email is kept when it is the only contact available.
  const onlyFree: EmailCandidate[] = [{ email: 'acmeshop@gmail.com', source: 'mailto', pageUrl: 'https://acme.com/contact' }];
  assert(chooseBusinessEmail(onlyFree, website) === 'acmeshop@gmail.com', 'choose: keeps gmail when it is the only option');

  // No candidates → null (caller then saves the business with email = null).
  assert(chooseBusinessEmail([], website) === null, 'choose: no candidates → null');
}

console.log(`\n=== RESULT: ${passed} passed, ${failed} failed ===`);
if (failed > 0) throw new Error(`${failed} scraper extraction test(s) failed`);
