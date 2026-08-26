/**
 * Pure helpers used by the scraper.  Keeping these separate from Playwright makes
 * the rules easy to exercise without having to visit a live website.
 */

export type EmailSource = 'mailto' | 'visible-text' | 'obfuscated';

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
  return email;
}

export function extractEmailsFromText(text: string): string[] {
  const emails = new Set<string>();
  // Normalize readable obfuscation before matching. This preserves multi-part
  // domains such as "company [dot] co [dot] uk".
  const deobfuscatedText = text
    .replace(/\s*(?:\[\s*at\s*\]|\(\s*at\s*\)|\{\s*at\s*\}|_at_|at)\s*/gi, '@')
    .replace(/\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|_dot_|dot)\s*/gi, '.');
  const directPattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}/gi;
  for (const match of deobfuscatedText.matchAll(directPattern)) {
    const email = normaliseEmail(match[0]);
    if (email) emails.add(email);
  }

  return [...emails];
}

/** Decode Cloudflare's public email-protection attribute when a site uses it. */
export function decodeCloudflareEmail(encoded: string): string | null {
  if (!/^[a-f0-9]+$/i.test(encoded) || encoded.length < 4 || encoded.length % 2 !== 0) return null;
  const key = Number.parseInt(encoded.slice(0, 2), 16);
  let decoded = '';
  for (let index = 2; index < encoded.length; index += 2) {
    decoded += String.fromCharCode(Number.parseInt(encoded.slice(index, index + 2), 16) ^ key);
  }
  return normaliseEmail(decoded);
}

export function chooseBusinessEmail(candidates: EmailCandidate[], website: string): string | null {
  const companyDomain = registrableDomain(website);
  const best = new Map<string, number>();

  for (const candidate of candidates) {
    const email = normaliseEmail(candidate.email);
    if (!email) continue;
    const emailDomain = registrableDomain(email.split('@')[1] || '');
    const isCompanyEmail = emailDomain === companyDomain;
    const isFreeEmail = FREE_EMAIL_DOMAINS.has(email.split('@')[1] || '');
    const isDirectContact = candidate.source === 'mailto' || isContactLikePage(candidate.pageUrl);

    // An unrelated email in a testimonial, embedded map, or partner widget is not a lead contact.
    // We rely on the scoring system to pick the best one instead of strictly skipping.

    const localPart = email.split('@')[0] || '';
    let score = isCompanyEmail ? 100 : 50;
    if (candidate.source === 'mailto') score += 30;
    if (isContactLikePage(candidate.pageUrl)) score += 20;
    if (/^(info|contact|hello|sales|enquiries|inquiries|support|office|admin|team)$/i.test(localPart)) score += 15;
    if (/^(privacy|legal|press|media|careers|jobs|noreply|no-reply)$/i.test(localPart)) score -= 20;

    best.set(email, Math.max(best.get(email) ?? Number.NEGATIVE_INFINITY, score));
  }

  return [...best.entries()]
    .sort(([firstEmail, firstScore], [secondEmail, secondScore]) => secondScore - firstScore || firstEmail.localeCompare(secondEmail))[0]
    ?.[0] ?? null;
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

function cleanCompanyName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 160 || /[@<>]/.test(name)) return null;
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
