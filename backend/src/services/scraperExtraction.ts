/**
 * Pure helpers used by the scraper.  Keeping these separate from Playwright makes
 * the rules easy to exercise without having to visit a live website.
 */

export type EmailSource = 'mailto' | 'visible-text' | 'obfuscated' | 'jsonld' | 'html';

export interface EmailCandidate {
  email: string;
  source: EmailSource;
  pageUrl: string;
}

export type PhoneSource = 'tel' | 'structured-data' | 'visible-text';

export interface PhoneCandidate {
  phone: string;
  source: PhoneSource;
  pageUrl: string;
}

const IGNORED_DOMAINS = [
  'pinterest.com',
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'youtube.com',
  'wikipedia.org',
  'amazon.com',
  'ebay.com',
  'x.com',
  'twitter.com',
  'reddit.com',
  'quora.com',
  'tripadvisor.com',
  'yelp.com',
  'yellowpages.com',
  'glassdoor.com',
  'indeed.com',
  'medium.com',
  'github.com',
  'example.com',
  'test.com',
  // Directories, marketplaces and review sites: these are not the business itself.
  'f6s.com', 'builtwith.com', 'semrush.com', 'similarweb.com', 'ahrefs.com', 'shopify.com', 'wix.com', 'squarespace.com',
  'bigcommerce.com', 'woocommerce.com', 'wordpress.com', 'wordpress.org', 'hubspot.com', 'emarketer.com',
  'mordorintelligence.com', 'grandviewresearch.com', 'gartner.com', 'mckinsey.com', 'deloitte.com', 'trade.gov', 'sba.gov',
  'fsb.org.uk', 'startups.co.uk', 'startups.com', 'builtin.com', 'g2.com', 'capterra.com', 'getapp.com', 'softwareadvice.com',
  'producthunt.com', 'ycombinator.com', 'pitchbook.com', 'tracxn.com', 'owler.com', 'cbinsights.com', 'storeleads.app',
  'cartinsight.io', 'gripsintelligence.com', 'substack.com', 'github.com', 'stackoverflow.com', 'businessinsider.com',
  'cnbc.com', 'bloomberg.com', 'reuters.com', 'techradar.com', 'pcmag.com', 'nerdwallet.com', 'investopedia.com',
  'yell.com', 'bark.com', 'thumbtack.com', 'angi.com', 'angieslist.com', 'homeadvisor.com', 'houzz.com',
  'trustpilot.com', 'checkatrade.com', 'trustatrader.com', 'mybuilder.com', 'ratedpeople.com', 'bbb.org',
  'mapquest.com', 'foursquare.com', 'clutch.co', 'goodfirms.co', 'sortlist.com', 'designrush.com', 'upcity.com',
  'expertise.com', 'threebestrated.com', 'threebestrated.ca', 'threebestrated.co.uk', 'yellowpages.ca',
  'homestars.com', 'kijiji.ca', 'craigslist.org', 'gumtree.com', 'etsy.com', 'walmart.com', 'target.com',
  'amazon.co.uk', 'amazon.ca', 'ebay.co.uk', 'ebay.ca', 'healthgrades.com', 'zocdoc.com', 'webmd.com',
  'opencare.com', 'ratemds.com', 'whatclinic.com', 'nhs.uk', 'avvo.com', 'justia.com', 'findlaw.com', 'lawyers.com',
  'martindale.com', 'superlawyers.com', 'legal500.com', 'forbes.com', 'nytimes.com', 'theguardian.com', 'bbc.co.uk',
  'timeout.com', 'tiktok.com', 'google.com', 'apple.com', 'microsoft.com', 'statista.com', 'ibisworld.com',
  'crunchbase.com', 'zoominfo.com', 'dnb.com', 'manta.com', 'chamberofcommerce.com', 'cylex-uk.co.uk', 'gov.uk',
  'localhost',
];

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
]);

// Addresses that appear in page code or templates but never reach the business.
const JUNK_EMAIL_DOMAINS = [
  'sentry.io', 'wixpress.com', 'sentry-next.wixpress.com', 'domain.com', 'yourdomain.com', 'email.com', 'mysite.com',
  'yoursite.com', 'website.com', 'company.com', 'yourcompany.com', 'example.org', 'example.net', 'sample.com',
  'schema.org', 'w3.org', 'godaddy.com', 'squarespace.com', 'wix.com', 'wordpress.com', 'wordpress.org', 'shopify.com',
  'cloudflare.com', 'jquery.com', 'sentry.wixpress.com',
];
const PLACEHOLDER_LOCAL_PARTS = /^(your|you|yourname|your\.name|youremail|your-email|name|email|user|username|someone|john\.?doe|jane\.?doe|firstname|first\.last)$/i;

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'co.nz',
  'org.nz',
  'co.in',
  'firm.in',
  'net.in',
  'org.in',
  'co.jp',
  'ne.jp',
  'or.jp',
  'co.kr',
  'com.br',
  'com.mx',
  'com.ar',
  'com.sg',
  'com.hk',
  'com.tw',
  'com.ph',
  'com.my',
  'com.pk',
  'com.ng',
  'com.eg',
  'com.tr',
  'co.za',
]);

const NO_REPLY_PATTERN = /(?:^|[-_.])(no[-_]?reply|do[-_]?not[-_]?reply|mailer[-_]?daemon)(?:[-_.]|$)/i;

function toUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function hostFrom(value: string): string {
  const url = toUrl(value);
  return (url ? url.hostname : value).toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

/** Return an approximate registrable domain without treating a subdomain as a new company. */
export function registrableDomain(value: string): string {
  const host = hostFrom(value);
  const labels = host.split('.').filter(Boolean);
  if (labels.length <= 2) return host;

  const suffix = labels.slice(-2).join('.');
  return MULTI_PART_PUBLIC_SUFFIXES.has(suffix) ? labels.slice(-3).join('.') : suffix;
}

export function isIgnoredWebsite(value: string): boolean {
  const host = hostFrom(value);
  return IGNORED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function normaliseWebsiteUrl(value: string): string | null {
  const url = toUrl(value);
  if (!url || !['http:', 'https:'].includes(url.protocol)) return null;
  url.hash = '';
  url.search = '';
  url.pathname = '/';
  return url.toString();
}

export function isSameCompanyWebsite(first: string, second: string): boolean {
  const firstDomain = registrableDomain(first);
  const secondDomain = registrableDomain(second);
  return Boolean(firstDomain && secondDomain && firstDomain === secondDomain);
}

export function isContactLikePage(value: string): boolean {
  const url = toUrl(value);
  const path = (url?.pathname || value).toLowerCase();
  return /(?:contact|about|team|company|support|get-in-touch|our-story|location|reach-us|help)/.test(path);
}

export function normaliseEmail(value: string): string | null {
  let email = value.trim().replace(/^mailto:/i, '').split('?')[0] || '';
  try {
    email = decodeURIComponent(email);
  } catch {
    // Keep the original value if it contains malformed percent encoding.
  }

  email = email.trim().replace(/^[<([{"']+|[>\])},;:.!"']+$/g, '').toLowerCase();
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(email)) {
    return null;
  }

  const [localPart, domain] = email.split('@');
  if (!localPart || !domain || localPart.length > 64 || domain.length > 253) return null;
  if (NO_REPLY_PATTERN.test(localPart) || isIgnoredWebsite(domain)) return null;
  if (JUNK_EMAIL_DOMAINS.some((junk) => domain === junk || domain.endsWith(`.${junk}`))) return null;
  if (PLACEHOLDER_LOCAL_PARTS.test(localPart)) return null;
  // Reject asset filenames that look like emails (e.g. "icon@2x.png",
  // "sprite@3x.svg") — common when scanning raw HTML for retina image sources.
  if (
    /\.(png|jpe?g|gif|webp|svg|bmp|ico|css|js|mjs|json|woff2?|ttf|otf|eot|pdf|zip|gz|map|webmanifest)$/i.test(
      domain,
    )
  ) {
    return null;
  }
  return email;
}

// "at" / "dot" separator tokens for obfuscated addresses. We deliberately do NOT
// accept the bare words "at"/"dot" on their own (which corrupt ordinary prose like
// "meet us at the office"); an obfuscated address must use a bracketed/underscored
// token, or the spaced words together forming a full local@domain.tld shape.
const AT_TOKEN = String.raw`\[\s*at\s*\]|\(\s*at\s*\)|\{\s*at\s*\}|\s+at\s+|_at_`;
const DOT_TOKEN = String.raw`\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|\s+dot\s+|_dot_`;
// The domain half must contain at least one obfuscated DOT token. It captures the
// full multi-part domain (e.g. "company [dot] co [dot] uk") by greedily consuming
// every "<label> DOT <label>" segment. A bare "." is intentionally excluded — real
// addresses with literal dots are already captured by the direct pattern, so this
// branch only fires on genuine obfuscation.
const OBFUSCATED_EMAIL = new RegExp(
  String.raw`([a-z0-9._%+-]+)\s*(?:${AT_TOKEN})\s*` +
    String.raw`([a-z0-9-]+(?:\s*(?:${DOT_TOKEN})\s*[a-z0-9-]+)+)`,
  'gi',
);
const DOT_TOKEN_GLOBAL = new RegExp(String.raw`\s*(?:${DOT_TOKEN})\s*`, 'gi');

export function extractRawEmailTokensFromText(text: string): string[] {
  const emails: string[] = [];

  // 1) Direct addresses in the raw text — no global mangling of the source text.
  const directPattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}/gi;
  for (const match of text.matchAll(directPattern)) {
    if (match[0]) emails.push(match[0]);
  }

  // 2) Structurally obfuscated addresses only. The whole local@domain.tld shape
  //    (with at/dot tokens) must be present, so plain prose is never converted.
  for (const match of text.matchAll(OBFUSCATED_EMAIL)) {
    const local = match[1];
    const domainRaw = match[2];
    if (!local || !domainRaw) continue;
    const domain = domainRaw.replace(DOT_TOKEN_GLOBAL, '.').replace(/\s+/g, '');
    emails.push(`${local}@${domain}`);
  }

  return [...emails];
}

export function extractEmailsFromText(text: string): string[] {
  return [...new Set(extractRawEmailTokensFromText(text)
    .map((email) => normaliseEmail(email))
    .filter((email): email is string => Boolean(email)))];
}

/** Recursively collect any `email`-keyed string values from parsed JSON-LD. */
function collectRawJsonLdEmails(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRawJsonLdEmails(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (/email/i.test(key)) {
        for (const candidate of Array.isArray(nested) ? nested : [nested]) {
          if (typeof candidate === 'string') {
            out.push(candidate.replace(/^mailto:/i, ''));
          }
        }
      } else {
        collectRawJsonLdEmails(nested, out);
      }
    }
  }
}

export function rawEmailsFromJsonLd(jsonLdScripts: string[]): string[] {
  const out: string[] = [];
  for (const script of jsonLdScripts) {
    try {
      collectRawJsonLdEmails(JSON.parse(script), out);
    } catch {
      // Invalid JSON-LD is common; other extraction sources cover it.
    }
  }
  return [...out];
}

/** Extract emails declared in JSON-LD / schema.org structured data. */
export function emailsFromJsonLd(jsonLdScripts: string[]): string[] {
  return [...new Set(rawEmailsFromJsonLd(jsonLdScripts)
    .map((email) => normaliseEmail(email))
    .filter((email): email is string => Boolean(email)))];
}

/**
 * Extract emails from a raw HTML string without a live browser: mailto hrefs,
 * JSON-LD structured data, and the visible text left after stripping tags.
 * Used by the HTTP-first fetch path before falling back to Playwright.
 */
export function extractRawEmailsFromHtml(html: string): string[] {
  const out: string[] = [];

  // mailto: links anywhere in the markup (highest-confidence source).
  for (const match of html.matchAll(/mailto:([^"'\s>?&]+)/gi)) {
    if (match[1]) out.push(match[1]);
  }

  // JSON-LD blocks.
  for (const match of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      collectRawJsonLdEmails(JSON.parse(match[1] || ''), out);
    } catch {
      // ignore malformed structured data
    }
  }

  // Remaining visible text after removing scripts/styles/tags.
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  for (const email of extractRawEmailTokensFromText(text)) out.push(email);

  return [...out];
}

export function extractEmailsFromHtml(html: string): string[] {
  return [...new Set(extractRawEmailsFromHtml(html)
    .map((email) => normaliseEmail(email))
    .filter((email): email is string => Boolean(email)))];
}

export function decodeCloudflareEmailRaw(encoded: string): string | null {
  if (!/^[a-f0-9]+$/i.test(encoded) || encoded.length < 4 || encoded.length % 2 !== 0) return null;
  const key = Number.parseInt(encoded.slice(0, 2), 16);
  let decoded = '';
  for (let index = 2; index < encoded.length; index += 2) {
    decoded += String.fromCharCode(Number.parseInt(encoded.slice(index, index + 2), 16) ^ key);
  }
  return decoded;
}

/** Decode Cloudflare's public email-protection attribute when a site uses it. */
export function decodeCloudflareEmail(encoded: string): string | null {
  const decoded = decodeCloudflareEmailRaw(encoded);
  return decoded ? normaliseEmail(decoded) : null;
}

/** Decodes the HTML entities that commonly hide or distort addresses and names. */
export function decodeHtmlEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', commat: '@', period: '.', ndash: '\u2013', mdash: '\u2014', rsquo: '\u2019',
  };
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex, dec, name) => {
    if (name) return named[String(name).toLowerCase()] ?? whole;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

export function chooseBusinessEmail(candidates: EmailCandidate[], website: string): string | null {
  return rankBusinessEmails(candidates, website)[0] ?? null;
}

/** All usable contact addresses for a business, best first. */
export function rankBusinessEmails(candidates: EmailCandidate[], website: string): string[] {
  const companyDomain = registrableDomain(website);
  const best = new Map<string, number>();

  for (const candidate of candidates) {
    const email = normaliseEmail(candidate.email);
    if (!email) continue;
    const emailDomain = registrableDomain(email.split('@')[1] || '');
    const isCompanyEmail = emailDomain === companyDomain;
    const isFreeEmail = FREE_EMAIL_DOMAINS.has(email.split('@')[1] || '');
    const isDirectContact = candidate.source === 'mailto' || isContactLikePage(candidate.pageUrl);

    // An address on an unrelated company domain (web designer credit, partner,
    // testimonial) is only trusted when the site clearly presents it as a contact.
    if (!isCompanyEmail && !isFreeEmail && !isDirectContact && candidate.source !== 'jsonld') continue;

    const localPart = email.split('@')[0] || '';
    let score = isCompanyEmail ? 100 : isFreeEmail ? 50 : 30;
    if (candidate.source === 'mailto') score += 30;
    if (isContactLikePage(candidate.pageUrl)) score += 20;
    if (/^(info|contact|hello|sales|enquiries|inquiries|support|office|admin|team)$/i.test(localPart)) score += 15;
    // These reach a department that cannot answer a business offer.
    if (/^(privacy|legal|press|media|pr|careers?|jobs?|hr|recruitment|recruiting|vacancies|accounts?|billing|invoices?|dpo|gdpr|compliance|abuse|security|webmaster|partners?|investors?|ir)$/i.test(localPart)) score -= 60;

    best.set(email, Math.max(best.get(email) ?? Number.NEGATIVE_INFINITY, score));
  }

  return [...best.entries()]
    .sort(([firstEmail, firstScore], [secondEmail, secondScore]) => secondScore - firstScore || firstEmail.localeCompare(secondEmail))
    .map(([email]) => email);
}

export function normalisePhone(value: string): string | null {
  let compact = value.replace(/\u00a0/g, ' ').trim();
  if (!compact) return null;
  const hasPlus = compact.startsWith('+') || compact.startsWith('00');
  // Websites commonly write international numbers as "+44 (0)20 ...".
  // The parenthesised zero is only used for domestic dialing and must not be
  // included in the international number we store.
  if (hasPlus) compact = compact.replace(/^(\+|00)(\d{1,3})\s*\(0\)/, '$1$2');
  const digits = compact.replace(/\D/g, '');
  const normalisedDigits = compact.startsWith('00') ? digits.slice(2) : digits;
  if (normalisedDigits.length < 7 || normalisedDigits.length > 15) return null;
  if (/^(\d)\1+$/.test(normalisedDigits) || /^0{7,}$/.test(normalisedDigits)) return null;
  return hasPlus ? `+${normalisedDigits}` : normalisedDigits;
}

/**
 * Validates whether a normalised phone number matches US, UK, or Canadian format.
 * Returns true if the number is a plausible business phone in one of these regions.
 */
export function isValidRegionPhone(normalised: string): boolean {
  const digits = normalised.replace(/\D/g, '');

  // US / Canada: +1 followed by 10 digits (total 11), or 10 digits starting with area code 2-9
  if (/^1[2-9]\d{9}$/.test(digits)) return true;
  if (/^[2-9]\d{9}$/.test(digits)) return true;

  // UK: +44 followed by 10 digits (total 12), or domestic 0xx format (11 digits)
  if (/^44[1-9]\d{9,10}$/.test(digits)) return true;
  if (/^0[1-9]\d{9,10}$/.test(digits)) return true;

  return false;
}

export function extractPhoneNumbersFromText(text: string): string[] {
  const phones = new Set<string>();
  const normalisedText = text.replace(/\s+/g, ' ');
  // Requiring at least one separator or an international/local prefix avoids matching most IDs and years.
  const phonePattern = /(?:\+|00)?\d(?:[\d(). -]{5,}\d)(?:\s*(?:x|ext\.?|extension)\s*\d{1,6})?/gi;
  for (const match of normalisedText.matchAll(phonePattern)) {
    const raw = match[0].trim();
    if (!/[+(). -]/.test(raw)) continue;
    // The most frequent false positives in page text are US ZIP+4 values and
    // copyright/year ranges. Neither is a business phone number.
    if (/^\d{5}-\d{4}$/.test(raw) || /^(?:19|20)\d{2}\D+(?:19|20)\d{2}$/.test(raw)) continue;
    // Reject long numeric strings that look like order IDs or reference numbers
    if (raw.replace(/\D/g, '').length > 15) continue;
    // Reject UK/US postal code fragments (e.g. "SW1A 1AA" or "10001")
    if (/^[A-Z]{1,2}\d/i.test(raw)) continue;
    const phone = normalisePhone(raw);
    if (phone) phones.add(phone);
  }
  return [...phones];
}

export function chooseBusinessPhone(candidates: PhoneCandidate[]): string | null {
  const best = new Map<string, number>();
  for (const candidate of candidates) {
    const phone = normalisePhone(candidate.phone);
    if (!phone) continue;
    let score = candidate.source === 'tel' ? 100 : candidate.source === 'structured-data' ? 90 : 60;
    if (isContactLikePage(candidate.pageUrl)) score += 20;

    // Boost phones that match US/UK/CA format, penalise others
    if (isValidRegionPhone(phone)) {
      score += 25;
    } else {
      score -= 30;
    }

    best.set(phone, Math.max(best.get(phone) ?? Number.NEGATIVE_INFINITY, score));
  }

  // Only return a phone that passes region validation
  const sorted = [...best.entries()]
    .filter(([phone]) => isValidRegionPhone(phone))
    .sort(([firstPhone, firstScore], [secondPhone, secondScore]) => secondScore - firstScore || firstPhone.localeCompare(secondPhone));

  return sorted[0]?.[0] ?? null;
}

// Titles of blocked, broken and article pages, which are not company names.
const NOT_A_NAME =
  /^(checking your browser|just a moment|attention required|access denied|are you (a )?(human|robot)|verify(ing)? you|please wait|security check|robot check|(error )?(403|404|500|502|503)\b|page not found|coming soon|under construction|list of\b|the uk.s top\b|(the )?(top|best) \d+\b)|^(forbidden|not found|one moment|home( ?page)?|index|untitled|welcome|contact( us)?|about( us)?|site|website)[.\s]*$/i;

function cleanCompanyName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = decodeHtmlEntities(value).replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 160 || /[@<>]/.test(name) || NOT_A_NAME.test(name)) return null;
  return name;
}

function flattenJsonLd(value: unknown, entries: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    for (const item of value) flattenJsonLd(item, entries);
  } else if (value && typeof value === 'object') {
    const entry = value as Record<string, unknown>;
    entries.push(entry);
    if (entry['@graph']) flattenJsonLd(entry['@graph'], entries);
  }
  return entries;
}

function businessSchemaScore(entry: Record<string, unknown>): number {
  const types = Array.isArray(entry['@type']) ? entry['@type'] : [entry['@type']];
  const normalisedTypes = types.filter((type): type is string => typeof type === 'string').map((type) => type.toLowerCase());
  if (normalisedTypes.some((type) => /organization|localbusiness|professionalservice|store|restaurant|dentist|legalservice/.test(type))) return 100;
  if (normalisedTypes.some((type) => /corporation|business|brand/.test(type))) return 80;
  if (normalisedTypes.includes('website')) return 20;
  return 0;
}

export function companyNameFromJsonLd(jsonLdScripts: string[]): string | null {
  const names: Array<{ name: string; score: number }> = [];
  for (const script of jsonLdScripts) {
    try {
      for (const entry of flattenJsonLd(JSON.parse(script))) {
        const score = businessSchemaScore(entry);
        if (!score) continue;
        const name = cleanCompanyName(entry.legalName) || cleanCompanyName(entry.name);
        if (name) names.push({ name, score });
      }
    } catch {
      // Invalid JSON-LD is common; metadata fallbacks handle it below.
    }
  }

  return names.sort((first, second) => second.score - first.score || first.name.localeCompare(second.name))[0]?.name ?? null;
}

export function phonesFromJsonLd(jsonLdScripts: string[]): string[] {
  const phones = new Set<string>();
  for (const script of jsonLdScripts) {
    try {
      for (const entry of flattenJsonLd(JSON.parse(script))) {
        if (!businessSchemaScore(entry)) continue;
        const telephone = entry.telephone;
        for (const value of Array.isArray(telephone) ? telephone : [telephone]) {
          if (typeof value !== 'string') continue;
          const phone = normalisePhone(value);
          if (phone) phones.add(phone);
        }
      }
    } catch {
      // Invalid JSON-LD is not a fatal extraction error.
    }
  }
  return [...phones];
}

export function chooseCompanyName(values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const name = cleanCompanyName(value);
    if (name) return name;
  }
  return null;
}

/** A name fit to show and to write to. Page titles such as "About Us" become the domain. */
export function displayName(name: string | null | undefined, website: string | null | undefined): string {
  return chooseCompanyName([name]) ?? (website ? registrableDomain(website) : '') ?? '';
}

/** Press, jobs, legal and similar addresses: nobody there can answer a business offer. */
export function isDepartmentAddress(email: string): boolean {
  return /^(press|media|pr|careers?|jobs?|hr|recruitment|recruiting|recruiter|vacancies|privacy|legal|dpo|gdpr|compliance|abuse|security|investors?|ir)([._-]|$)/i.test(
    email.split('@')[0] || '',
  );
}

export interface HtmlSignals {
  title: string;
  visibleText: string;
  htmlSource: string;
  canonicalHref: string | null;
  jsonLdScripts: string[];
  ogSiteName: string | null;
  applicationName: string | null;
  itempropName: string | null;
  mailtoHrefs: string[];
  telHrefs: string[];
  cloudflareEmails: string[];
  links: Array<{ href: string; text: string }>;
}

function metaContent(html: string, attr: string, value: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]*${attr}=["']${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*content=["']([^"']*)["']`,
    'i',
  );
  const alt = new RegExp(
    `<meta[^>]*content=["']([^"']*)["'][^>]*${attr}=["']${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`,
    'i',
  );
  return html.match(pattern)?.[1] ?? html.match(alt)?.[1] ?? null;
}

function resolveHref(href: string, baseUrl: string): string | null {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
}

/**
 * Parse contact-relevant signals from a raw HTML string (no browser).
 * Mirrors the shape the Playwright path collects so both feed the same
 * candidate-extraction logic.
 */
export function parseHtmlSignals(rawHtml: string, baseUrl: string): HtmlSignals {
  // Entity-encoded addresses ("info&#64;shop.com") are a common anti-spam trick.
  // Only the at sign and dot are decoded here, so the markup itself cannot change.
  const html = rawHtml.replace(/&(?:#0*64|#x0*40|commat);/gi, '@').replace(/&(?:#0*46|#x0*2e|period);/gi, '.');
  const jsonLdScripts: string[] = [];
  for (const match of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    if (match[1]) jsonLdScripts.push(match[1]);
  }

  const mailtoHrefs: string[] = [];
  for (const match of html.matchAll(/href=["']mailto:([^"']+)["']/gi)) {
    if (match[1]) mailtoHrefs.push(`mailto:${match[1]}`);
  }

  const telHrefs: string[] = [];
  for (const match of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    if (match[1]) telHrefs.push(match[1]);
  }

  const cloudflareEmails: string[] = [];
  for (const match of html.matchAll(/data-cfemail=["']([a-f0-9]+)["']/gi)) {
    if (match[1]) cloudflareEmails.push(match[1]);
  }

  for (const match of html.matchAll(/\/cdn-cgi\/l\/email-protection#([a-f0-9]+)/gi)) {
    if (match[1]) cloudflareEmails.push(match[1]);
  }

  const links: Array<{ href: string; text: string }> = [];
  for (const match of html.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const resolved = resolveHref(match[1] || '', baseUrl);
    if (!resolved || !/^https?:/i.test(resolved)) continue;
    const text = (match[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    links.push({ href: resolved, text });
  }

  const canonicalRaw = html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1] || null;
  const canonicalHref = canonicalRaw ? resolveHref(canonicalRaw, baseUrl) : null;

  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || '';

  const visibleText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title,
    visibleText,
    htmlSource: html,
    canonicalHref,
    jsonLdScripts,
    ogSiteName: metaContent(html, 'property', 'og:site_name'),
    applicationName: metaContent(html, 'name', 'application-name'),
    itempropName: metaContent(html, 'itemprop', 'name'),
    mailtoHrefs,
    telHrefs,
    cloudflareEmails,
    links,
  };
}

/**
 * Heuristic: does this HTML look like a JS-rendered shell whose real content
 * only appears after hydration? If so, the HTTP fetch should escalate to a
 * headless browser rather than trust the near-empty markup.
 */
export function looksJsRendered(signals: HtmlSignals): boolean {
  const hasContacts =
    signals.mailtoHrefs.length > 0 ||
    signals.telHrefs.length > 0 ||
    signals.jsonLdScripts.length > 0 ||
    extractEmailsFromText(signals.visibleText).length > 0;
  if (hasContacts) return false;
  // Very little visible text plus very few links is the classic SPA shell.
  return signals.visibleText.length < 400 || signals.links.length < 3;
}

/** Resolve a Google redirect URL and reject non-web URLs before crawling. */
export function unwrapGoogleResultUrl(rawHref: string, pageUrl: string): string | null {
  try {
    const url = new URL(rawHref, pageUrl);
    const isGoogle = /(^|\.)google\.[a-z.]+$/i.test(url.hostname);
    if (isGoogle && (url.pathname === '/url' || url.pathname === '/imgres')) {
      const target = url.searchParams.get('q') || url.searchParams.get('url');
      if (!target) return null;
      return unwrapGoogleResultUrl(target, pageUrl);
    }
    if (!['http:', 'https:'].includes(url.protocol) || isIgnoredWebsite(url.toString())) return null;
    return url.toString();
  } catch {
    return null;
  }
}
