import { chromium, Browser, BrowserContext, Page } from 'playwright';
import dns from 'node:dns/promises';
import net from 'node:net';
import { supabase } from './supabase';
import { io } from '../index';
import { generateRotatedQueries, QueryItem, COUNTRY_MAP } from './dorkGenerator';
import { EnvironmentProxyProvider } from './proxyProvider';
import { createLiveCRMSheet, syncLeadToSheet } from './googleSheetsService';
import { pipelineOrchestrator } from './pipelineOrchestrator';
import { searchSerperAPI, QuotaExceededError } from './googleSearchClient';
import {
  chooseBusinessEmail,
  chooseBusinessPhone,
  chooseCompanyName,
  companyNameFromJsonLd,
  decodeCloudflareEmailRaw,
  rawEmailsFromJsonLd,
  extractRawEmailsFromHtml,
  extractRawEmailTokensFromText,
  extractPhoneNumbersFromText,
  isContactLikePage,
  isIgnoredWebsite,
  isSameCompanyWebsite,
  looksJsRendered,
  normaliseEmail,
  normaliseWebsiteUrl,
  parseHtmlSignals,
  phonesFromJsonLd,
  registrableDomain,
  type EmailCandidate,
  type HtmlSignals,
  type PhoneCandidate,
} from './scraperExtraction';

function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const octets = address.split('.').map(Number);
    const first = octets[0] ?? -1;
    const second = octets[1] ?? -1;
    return (
      first === 0 ||
      first === 10 ||
      first === 127 ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168)
    );
  }

  const normalized = address.toLowerCase();
  return normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:');
}

async function isSafeRemoteUrl(value: string): Promise<boolean> {
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return false;
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === 'metadata.google.internal') return false;
    if (net.isIP(hostname)) return !isPrivateAddress(hostname);
    const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(({ address }) => !isPrivateAddress(address));
  } catch {
    return false;
  }
}

export interface ScraperProgress {
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed' | 'quota_exceeded';
  currentKeyword: string;
  currentCountry: string;
  currentQuery: string;
  googlePageNumber: number;
  keywordsCompleted: number;
  keywordsRemaining: number;
  currentWebsite: string;
  websitesCrawled: number;
  emailsFound: number;
  validEmailsCount: number;
  duplicateEmailsCount: number;
  invalidEmailsCount: number;
  progressPercent: number;
  estimatedTimeRemaining: string;
  queriesAttempted: number;
  queriesWithResults: number;
  // ---- Diagnostics funnel (see SCRAPER_DATA_COLLECTION_AUDIT.md) ----
  // Distinguishes business discovery from email discovery so a low email count
  // can be diagnosed to the exact stage that lost the leads.
  searchResultsFound: number; // raw links returned by search (pre-dedup)
  businessesDiscovered: number; // unique business domains queued for crawl
  pagesCrawled: number; // homepage + subpages actually fetched
  businessesWithEmail: number; // leads saved that carry an email
  businessesWithoutEmail: number; // leads saved with email = null
  rawEmailsFound: number; // every email candidate seen (pre-validation)
  phoneNumbersFound: number; // leads saved that carry a phone
  finalBusinessLeads: number; // total leads persisted (email or not)
  contactableLeads: number; // leads with at least an email or a phone
  failedWebsites: number; // sites that errored / were unreachable
  campaignId?: string;
  spreadsheetId?: string;
}

export interface LeadData {
  user_id: string;
  business_name: string | null;
  website: string;
  // A business is a lead even when no email is discovered. `email` is empty when
  // none was found; the business is still persisted so it can be worked manually.
  email: string;
  email_source: string | null;
  email_source_url: string | null;
  lead_status: 'EMAIL_FOUND' | 'NO_EMAIL_FOUND';
  contact_phone: string | null;
  contact_page: string | null;
  company_name: string | null;
  search_keyword: string;
  country: string;
  google_query: string;
  google_page_number: number;
  domain: string;
  status: string;
  date_collected: Date;
  timestamp: Date;
  spreadsheet_id?: string;
  sheet_row_index?: number;
  campaign_id?: string;
  sent_time?: string;
  delivered_time?: string;
  first_open_time?: string;
  last_open_time?: string;
  click_time?: string;
  reply_time?: string;
  meeting_time?: string;
  last_updated?: string;
  open_count?: number;
  click_count?: number;
  follow_up_count?: number;
  delivery_status?: string;
  open_status?: string;
  click_status?: string;
  ai_analysis_status?: string;
  ai_reply_status?: string;
  conversation_status?: string;
  meeting_status?: string;
  calendly_booking?: string;
  error_message?: string;
}

// Map user ID to active runs state
export const activeRuns = new Map<
  string,
  {
    isCancelled: boolean;
    isPaused: boolean;
    progress: ScraperProgress;
    keywordsList: string[];
    countriesList: string[];
    currentKeywordIndex: number;
    currentCountryIndex: number;
    campaignId: string;
    spreadsheetId: string | null;
    spreadsheetUrl: string | null;
    nextRowIndex: number;
    seenDomains: Set<string>;
    seenEmails: Set<string>;
  }
>();

// Regex rules
// Valid top-level domains for email validation — reject junk TLDs like .payment, .if, .wasm
// Challenge/error page signatures. Do not match "Cloudflare" alone because
// legitimate sites often mention it in their footer or privacy policy.
const CLOUDFLARE_SIGNATURES = [
  'just a moment',
  'checking your browser',
  'enable javascript and cookies',
  'please wait while we verify',
  'verifying you are human',
  'attention required',
  'web server is down',
];

// Maps a configured country name to the Serper `gl` geo code. Country comes from
// the query item, so geo-targeting no longer depends on scanning the query text.
const COUNTRY_GEO: Record<string, string> = {
  'United States': 'us',
  'United Kingdom': 'gb',
  Canada: 'ca',
};

// How many websites to crawl in parallel within a single query. Configurable so
// throughput can be tuned per environment without a code change.
const CRAWL_CONCURRENCY = Math.min(8, Math.max(1, Number(process.env.SCRAPER_CRAWL_CONCURRENCY) || 4));

/**
 * Validates email format, TLD, no-reply keywords, file extensions, and domain blocklist.
 */
function validateEmail(email: string): {
  isValid: boolean;
  reason: 'valid' | 'format' | 'noreply' | 'extension' | 'domain' | 'tld';
} {
  const clean = email.toLowerCase().trim();

  // Format check — must match user@domain.tld pattern
  const formatRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!formatRegex.test(clean)) {
    return { isValid: false, reason: 'format' };
  }

  // File extension filter — reject emails ending in asset extensions
  const invalidExtensions = [
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.webp',
    '.svg',
    '.pdf',
    '.css',
    '.js',
    '.zip',
    '.tar',
    '.gz',
    '.wasm',
    '.map',
    '.min',
    '.bundle',
  ];
  if (invalidExtensions.some((ext) => clean.endsWith(ext))) {
    return { isValid: false, reason: 'extension' };
  }

  // No-reply filter
  if (
    ['noreply', 'no-reply', 'donotreply', 'do-not-reply', 'mailer-daemon'].some((kw) =>
      clean.includes(kw),
    )
  ) {
    return { isValid: false, reason: 'noreply' };
  }

  // Domain blocklist — reject emails from social media, analytics, etc.
  const emailDomain = clean.split('@')[1] || '';
  if (isIgnoredWebsite(`https://${emailDomain}`)) {
    return { isValid: false, reason: 'domain' };
  }

  // TLD validation — only allow real, known TLDs
  const domainParts = emailDomain.split('.');
  const tld = domainParts[domainParts.length - 1] || '';
  // Also check compound TLDs like co.uk
  const compoundTld =
    domainParts.length >= 2 ? `${domainParts[domainParts.length - 2]}.${tld}` : '';
  if (!/^[a-z]{2,63}$/i.test(tld) && !/^[a-z]{2,63}$/i.test(compoundTld.split('.').at(-1) || '')) {
    return { isValid: false, reason: 'tld' };
  }

  // Reject suspiciously short domains (e.g., x@a.bc)
  const domainName = domainParts.slice(0, -1).join('.');
  if (domainName.length < 2) {
    return { isValid: false, reason: 'domain' };
  }

  return { isValid: true, reason: 'valid' };
}

/**
 * Extracts domain name from a URL
 */
function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace('www.', '');
  } catch {
    return url;
  }
}

/**
 * Helper to pause execution if paused control flag is set
 */
async function checkPauseState(runState: { isPaused: boolean; isCancelled: boolean }) {
  while (runState.isPaused) {
    if (runState.isCancelled) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

/**
 * Parse structured JSON-LD or meta tags to resolve the official company/business name
 */
async function extractCompanyName(page: Page): Promise<string | null> {
  try {
    const title = await page.title();

    const jsonLdName = await page.evaluate(() => {
      const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
      for (const script of scripts) {
        try {
          const data = JSON.parse(script.innerHTML);
          if (data && (data.name || (data['@type'] === 'Organization' && data.name))) {
            return data.name;
          }
        } catch {
          // ignore
        }
      }
      return null;
    });

    if (jsonLdName) return jsonLdName.trim();

    const metaName = await page.evaluate(() => {
      const ogName = document.querySelector('meta[property="og:site_name"]');
      if (ogName) return ogName.getAttribute('content');

      const schemaName = document.querySelector('meta[itemprop="name"]');
      if (schemaName) return schemaName.getAttribute('content');

      return null;
    });

    if (metaName) return metaName.trim();

    return title ? title.split(/[|•-]/)[0]?.trim() || title.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Strips <script> and <style> tags from HTML to avoid extracting junk emails from JS/CSS.
 */
function stripScriptAndStyleTags(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '');
}

/**
 * Extends email regex to scan blocks of text and parses common obfuscated formats.
 * For HTML input, strips script/style tags first to avoid junk extraction.
 */
function legacyExtractEmailsFromText(text: string, isHtml: boolean = false): string[] {
  const cleanText = isHtml ? stripScriptAndStyleTags(text) : text;
  const found: string[] = [];

  // 1. Standard email regex
  const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const matches = cleanText.match(EMAIL_REGEX);
  if (matches) {
    found.push(...matches);
  }

  // 2. Obfuscated email matching: e.g. "info [at] domain [dot] com"
  const OBFUSCATED_REGEX =
    /([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\s+at\s+|@|_at_)\s*([a-zA-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\s+dot\s+|\.|_dot_)\s*([a-zA-Z]{2,})/gi;
  let obsMatch;
  while ((obsMatch = OBFUSCATED_REGEX.exec(cleanText)) !== null) {
    const local = obsMatch[1];
    const domain = obsMatch[2];
    const tld = obsMatch[3];
    if (local && domain && tld) {
      found.push(`${local}@${domain}.${tld}`);
    }
  }

  return found;
}

// Superset of HtmlSignals: the rendered path adds nothing structurally, so both
// the HTTP-first and Playwright paths share the same candidate-extraction logic.
type PageSignals = HtmlSignals;

async function readPageSignals(page: Page): Promise<PageSignals> {
  const htmlSource = await page.content().catch(() => '');
  const domSignals = await page.evaluate(() => ({
    title: document.title || '',
    visibleText: document.body?.innerText || '',
    canonicalHref: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href || null,
    jsonLdScripts: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
      (script) => script.textContent || '',
    ),
    ogSiteName:
      document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content || null,
    applicationName:
      document.querySelector<HTMLMetaElement>('meta[name="application-name"]')?.content || null,
    itempropName:
      document.querySelector<HTMLElement>('[itemprop="name"]')?.getAttribute('content') || null,
    mailtoHrefs: Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="mailto:"]')).map(
      (link) => link.href,
    ),
    telHrefs: Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="tel:"]')).map(
      (link) => link.href.replace(/^tel:/i, ''),
    ),
    cloudflareEmails: Array.from(document.querySelectorAll<HTMLElement>('[data-cfemail]')).map(
      (element) => element.dataset.cfemail || '',
    ),
    links: Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
      .map((link) => ({ href: link.href, text: (link.innerText || link.textContent || '').trim() }))
      .filter((link) => link.href.startsWith('http')),
  }));
  return { ...domSignals, htmlSource };
}

// A small ordered set of conventional contact/company paths to probe even when
// the homepage does not link to them with obvious anchor text.
const COMMON_CONTACT_PATHS = [
  '/contact',
  '/contact-us',
  '/contactus',
  '/about',
  '/about-us',
  '/team',
  '/our-team',
  '/company',
  '/support',
  '/locations',
  '/store-locator',
];

/**
 * Fetch a URL over plain HTTP (no browser) and parse contact signals.
 * Returns null when the request fails or is unsafe. Much faster than Playwright,
 * so it runs first; JS-rendered shells fall back to the browser.
 */
async function httpFetchSignals(
  url: string,
  timeoutMs = 12000,
): Promise<{ signals: PageSignals; finalUrl: string } | null> {
  if (!(await isSafeRemoteUrl(url))) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml/i.test(contentType)) return null;
    const finalUrl = response.url || url;
    if (!(await isSafeRemoteUrl(finalUrl))) return null;
    const html = await response.text();
    return { signals: parseHtmlSignals(html, finalUrl), finalUrl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isChallengePage(signals: PageSignals): boolean {
  const preview = signals.visibleText.slice(0, 800).toLowerCase();
  const title = signals.title.toLowerCase();
  return CLOUDFLARE_SIGNATURES.some(
    (signature) => title.includes(signature) || preview.includes(signature),
  );
}

function titleAsCompanyName(title: string): string | null {
  return title.split(/\s[|\u2013\u2014]\s| - /)[0]?.trim() || null;
}

function addContactCandidates(
  signals: PageSignals,
  pageUrl: string,
  emailCandidates: EmailCandidate[],
  phoneCandidates: PhoneCandidate[],
) {
  // Highest-confidence: explicit mailto links.
  for (const email of signals.mailtoHrefs) {
    emailCandidates.push({ email, source: 'mailto', pageUrl });
  }
  // Structured data (schema.org email / contactPoint.email). Keep raw values;
  // validation happens after persistence classification.
  for (const email of rawEmailsFromJsonLd(signals.jsonLdScripts)) {
    emailCandidates.push({ email, source: 'jsonld', pageUrl });
  }
  // Visible rendered/plain text (also handles safe obfuscation).
  for (const email of extractRawEmailTokensFromText(signals.visibleText)) {
    emailCandidates.push({ email, source: 'visible-text', pageUrl });
  }
  // Cloudflare data-cfemail encoded addresses.
  for (const encodedEmail of signals.cloudflareEmails) {
    const email = decodeCloudflareEmailRaw(encodedEmail);
    if (email) emailCandidates.push({ email, source: 'obfuscated', pageUrl });
  }
  // Raw HTML source (attributes / footer markup not surfaced as visible text).
  if (signals.htmlSource) {
    for (const email of extractRawEmailsFromHtml(signals.htmlSource)) {
      emailCandidates.push({ email, source: 'html', pageUrl });
    }
  }

  for (const phone of signals.telHrefs) {
    phoneCandidates.push({ phone, source: 'tel', pageUrl });
  }
  for (const phone of phonesFromJsonLd(signals.jsonLdScripts)) {
    phoneCandidates.push({ phone, source: 'structured-data', pageUrl });
  }
  for (const phone of extractPhoneNumbersFromText(signals.visibleText)) {
    phoneCandidates.push({ phone, source: 'visible-text', pageUrl });
  }
}

/** Rank a discovered link by how likely it points at contact/company info. */
function contactLinkPriority(href: string, text: string): number {
  const haystack = `${href} ${text}`.toLowerCase();
  if (/contact|get.?in.?touch|reach.?us|email.?us/.test(haystack)) return 3;
  if (/about|team|company|our.?story|who.?we.?are/.test(haystack)) return 2;
  if (/location|store|branch|support|help|find.?us/.test(haystack)) return 1;
  return 0;
}

/**
 * Fetch a page's contact signals. HTTP-first for speed; escalates to a headless
 * browser only when the markup is a JS-rendered shell, a challenge page, or the
 * plain fetch failed. Returns null only when nothing usable could be read.
 */
async function fetchPageSignals(
  context: BrowserContext,
  url: string,
  emitLog: (msg: string) => void,
): Promise<{ signals: PageSignals; finalUrl: string } | null> {
  // 1) Plain HTTP — no browser, low latency.
  const httpResult = await httpFetchSignals(url);
  if (httpResult && !looksJsRendered(httpResult.signals) && !isChallengePage(httpResult.signals)) {
    return httpResult;
  }

  // 2) Headless-browser fallback for client-rendered sites / challenge pages.
  let page: Page | null = null;
  try {
    page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    if (!response || response.status() >= 400) return httpResult;
    // Targeted wait: give client-rendered contact info a brief moment without
    // blocking on a full networkidle (the old 5s wait throttled throughput).
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
    let signals = await readPageSignals(page);
    if (isChallengePage(signals)) {
      await page.waitForTimeout(4000);
      signals = await readPageSignals(page);
      if (isChallengePage(signals)) {
        emitLog(`Challenge page persisted, skipping: ${url}`);
        return null;
      }
    }
    return { signals, finalUrl: page.url() };
  } catch (err: any) {
    emitLog(`Browser fetch failed for ${url}: ${err.message}`);
    return httpResult;
  } finally {
    if (page) await page.close().catch(() => undefined);
  }
}

/** Prefer contact-like source pages, then higher-confidence extraction sources. */
function emailSourceRank(source: EmailCandidate['source']): number {
  switch (source) {
    case 'mailto':
      return 5;
    case 'jsonld':
      return 4;
    case 'obfuscated':
      return 3;
    case 'visible-text':
      return 2;
    case 'html':
      return 1;
    default:
      return 0;
  }
}

/**
 * Visit an official business site and collect its own contact details. Always
 * returns exactly one business lead when a website resolves — even with no email
 * (email = '' / lead_status NO_EMAIL_FOUND) so the business is never discarded.
 */
async function crawlTargetWebsite(
  context: BrowserContext,
  url: string,
  query: string,
  pageNumber: number,
  keyword: string,
  country: string,
  userId: string,
  runState: any,
  emitLog: (msg: string) => void,
): Promise<{ leads: LeadData[] }> {
  if (isIgnoredWebsite(url) || !(await isSafeRemoteUrl(url))) return { leads: [] };

  const emailCandidates: EmailCandidate[] = [];
  const phoneCandidates: PhoneCandidate[] = [];
  let companyName: string | null = null;

  emitLog(`Crawling website: ${url}`);
  const home = await fetchPageSignals(context, url, emitLog);
  if (!home) {
    runState.progress.failedWebsites++;
    return { leads: [] };
  }
  runState.progress.pagesCrawled++;
  const homeSignals = home.signals;

  const redirectedWebsite = normaliseWebsiteUrl(home.finalUrl);
  if (!redirectedWebsite || isIgnoredWebsite(redirectedWebsite)) {
    runState.progress.failedWebsites++;
    return { leads: [] };
  }

  // Prefer the root domain URL over canonical when canonical is a deep link.
  const canonicalWebsite =
    homeSignals.canonicalHref && isSameCompanyWebsite(home.finalUrl, homeSignals.canonicalHref)
      ? normaliseWebsiteUrl(homeSignals.canonicalHref)
      : null;
  const website =
    canonicalWebsite && canonicalWebsite === redirectedWebsite ? canonicalWebsite : redirectedWebsite;

  companyName = chooseCompanyName([
    companyNameFromJsonLd(homeSignals.jsonLdScripts),
    homeSignals.ogSiteName,
    homeSignals.applicationName,
    homeSignals.itempropName,
    titleAsCompanyName(homeSignals.title),
  ]);
  addContactCandidates(homeSignals, home.finalUrl, emailCandidates, phoneCandidates);

  // Build a prioritized subpage list: discovered links ranked by contact-likeness,
  // plus conventional /contact, /about, /team, /locations paths as a fallback.
  const subpageScores = new Map<string, number>();
  for (const link of homeSignals.links) {
    if (!isSameCompanyWebsite(website, link.href) || link.href.split('#')[0] === home.finalUrl) continue;
    const priority = contactLinkPriority(link.href, link.text);
    if (priority <= 0) continue;
    const normalized = link.href.split('#')[0] || link.href;
    subpageScores.set(normalized, Math.max(subpageScores.get(normalized) ?? 0, priority));
  }
  try {
    const base = new URL(website);
    for (const path of COMMON_CONTACT_PATHS) {
      const guess = new URL(path, base).toString();
      if (!subpageScores.has(guess)) subpageScores.set(guess, 0.5);
    }
  } catch {
    // website is always a normalised absolute URL, so this rarely throws.
  }

  const prioritizedSubpages = [...subpageScores.entries()]
    .sort((first, second) => second[1] - first[1])
    .map(([href]) => href)
    .slice(0, 8);

  for (const subpageUrl of prioritizedSubpages) {
    if (runState.isCancelled) break;
    await checkPauseState(runState);

    // Stop early once we already hold a company-domain email — extra pages add cost
    // without improving the chosen contact.
    const alreadyStrong = emailCandidates.some(
      (candidate) => registrableDomain((normaliseEmail(candidate.email) || '').split('@')[1] || '') === registrableDomain(website),
    );
    if (alreadyStrong && emailCandidates.length >= 2) break;

    const sub = await fetchPageSignals(context, subpageUrl, emitLog);
    if (!sub) continue;
    if (!isSameCompanyWebsite(website, sub.finalUrl)) continue;
    runState.progress.pagesCrawled++;
    if (!companyName) {
      companyName = chooseCompanyName([
        companyNameFromJsonLd(sub.signals.jsonLdScripts),
        sub.signals.ogSiteName,
        sub.signals.applicationName,
        sub.signals.itempropName,
        titleAsCompanyName(sub.signals.title),
      ]);
    }
    addContactCandidates(sub.signals, sub.finalUrl, emailCandidates, phoneCandidates);
  }

  const rawEmailRecords = emailCandidates.map((candidate) => {
    const normalised = normaliseEmail(candidate.email) || candidate.email.trim().toLowerCase();
    const validation = validateEmail(normalised);
    const isDuplicate = runState.seenEmails.has(normalised);
    runState.seenEmails.add(normalised);

    return {
      user_id: userId,
      campaign_id: runState.spreadsheetId || runState.campaignId,
      email: candidate.email,
      // Persist the real validator outcome ('valid' vs 'invalid') and keep
      // is_duplicate as a separate flag. Every candidate is stored so the
      // All Emails view stays complete and counts stay consistent.
      validation_status: validation.isValid ? 'valid' : 'invalid',
      validation_reason: validation.reason,
      is_duplicate: isDuplicate,
      source_website: website,
      source_page: candidate.pageUrl,
      business_name: companyName,
    };
  });

  if (rawEmailRecords.length > 0) {
    const { error } = await supabase.from('raw_email_records').insert(rawEmailRecords);
    if (error) {
      emitLog(`Could not persist raw email records for ${website}: ${error.message}`);
    } else {
      // Funnel counters describe persisted records, so the All Emails view and
      // the live raw-email metric cannot diverge after a storage failure.
      runState.progress.emailsFound += rawEmailRecords.length;
      runState.progress.rawEmailsFound += rawEmailRecords.length;
      for (const record of rawEmailRecords) {
        if (record.is_duplicate) runState.progress.duplicateEmailsCount++;
        else if (record.validation_status === 'invalid') runState.progress.invalidEmailsCount++;
        else runState.progress.validEmailsCount++;
      }
    }
  } else {
    const { error } = await supabase.from('raw_email_records').insert({
      user_id: userId,
      campaign_id: runState.spreadsheetId || runState.campaignId,
      email: null,
      validation_status: 'without_email',
      source_website: website,
      source_page: website,
      business_name: companyName,
    });
    if (error) emitLog(`Could not persist no-email record for ${website}: ${error.message}`);
  }

  const email = chooseBusinessEmail(emailCandidates, website);
  const phone = chooseBusinessPhone(phoneCandidates);

  // Resolve the source/page of the chosen email for diagnostics.
  let emailSource: string | null = null;
  let emailSourceUrl: string | null = null;
  let contactPage = website;
  if (email) {
    const matching = emailCandidates
      .filter((candidate) => normaliseEmail(candidate.email) === email)
      .sort(
        (first, second) =>
          Number(isContactLikePage(second.pageUrl)) - Number(isContactLikePage(first.pageUrl)) ||
          emailSourceRank(second.source) - emailSourceRank(first.source),
      );
    const best = matching[0];
    emailSource = best?.source ?? null;
    emailSourceUrl = best?.pageUrl ?? null;
    contactPage = best?.pageUrl || website;
    emitLog(`Email for ${website}: ${email} (source=${emailSource}, page=${emailSourceUrl})`);
  } else {
    emitLog(`No email found for ${website} — retained as a business lead (phone=${phone || 'none'}).`);
  }

  return {
    leads: [
      {
        user_id: userId,
        business_name: companyName,
        website,
        email: email || '',
        email_source: emailSource,
        email_source_url: emailSourceUrl,
        lead_status: email ? 'EMAIL_FOUND' : 'NO_EMAIL_FOUND',
        contact_phone: phone,
        contact_page: contactPage,
        company_name: companyName,
        search_keyword: keyword,
        country,
        google_query: query,
        google_page_number: pageNumber,
        domain: registrableDomain(website),
        status: email ? 'Email Found' : 'No Email',
        date_collected: new Date(),
        timestamp: new Date(),
      },
    ],
  };
}


/**
 * Processes a single search query item by performing Google search and crawling websites.
 */
async function processQueryItem(
  context: BrowserContext,
  item: QueryItem,
  runState: any,
  maxPages: number,
  userId: string,
  emitLog: (msg: string) => void,
) {
  const { query, keyword, country } = item;

  runState.progress.currentQuery = query;
  runState.progress.currentKeyword = keyword;
  runState.progress.currentCountry = country;
  runState.progress.queriesAttempted++;
  io.to(userId).emit('scraper:progress', runState.progress);

  let discoveredLinks: { url: string; pageNumber: number }[] = [];
  try {
    // Geo-target from the query's own country (not a fragile substring scan of the
    // query text, which mis-classified lowercase site:.co.uk / .ca dorks as US).
    const countryCode = COUNTRY_GEO[country] || 'us';

    discoveredLinks = await searchSerperAPI(query, maxPages, countryCode, emitLog);

    runState.progress.searchResultsFound += discoveredLinks.length;
    if (discoveredLinks.length > 0) {
      runState.progress.queriesWithResults++;
    }
  } catch (error: any) {
    if (error instanceof QuotaExceededError) {
      runState.progress.status = 'quota_exceeded';
      throw error; // Let the worker loop catch this to abort
    }
    emitLog(`Error querying API for "${query}": ${error.message}`);
  }

  const crawlConcurrency = CRAWL_CONCURRENCY;
  for (let i = 0; i < discoveredLinks.length; i += crawlConcurrency) {
    if (runState.isCancelled) break;
    await checkPauseState(runState);

    const batch = discoveredLinks.slice(i, i + crawlConcurrency);
    await Promise.all(
      batch.map(async (linkInfo) => {
        if (runState.isCancelled) return;

        // The same business appears for many query variations. Crawl it once per
        // run so a repeated search result cannot overwrite a cleaner lead.
        const domain = registrableDomain(linkInfo.url);
        if (!domain || isIgnoredWebsite(linkInfo.url)) return;
        if (runState.seenDomains.has(domain)) return;
        runState.seenDomains.add(domain);
        runState.progress.businessesDiscovered++;

        runState.progress.currentWebsite = linkInfo.url;
        io.to(userId).emit('scraper:progress', runState.progress);

        const { leads } = await crawlTargetWebsite(
          context,
          linkInfo.url,
          query,
          linkInfo.pageNumber,
          keyword,
          country,
          userId,
          runState,
          emitLog,
        );

        runState.progress.websitesCrawled++;

        // Persist progressively so a crash never loses already-processed leads.
        for (const lead of leads) {
          try {
            const payload = {
              ...lead,
              campaign_id: runState.campaignId,
              spreadsheet_id: runState.spreadsheetId,
              sheet_row_index: runState.nextRowIndex++,
              ai_analysis_status: 'Pending',
              email_status: 'Pending',
              user_id: userId,
            };

            if (runState.spreadsheetId && payload.sheet_row_index) {
              await syncLeadToSheet(userId, payload);
              runState.progress.finalBusinessLeads++;
              if (payload.email) {
                runState.progress.businessesWithEmail++;
              } else {
                runState.progress.businessesWithoutEmail++;
              }
              if (payload.contact_phone) runState.progress.phoneNumbersFound++;
              if (payload.email || payload.contact_phone) runState.progress.contactableLeads++;
            }
          } catch (e: any) {
            emitLog(`Error processing lead: ${e.message}`);
          }
        }
        io.to(userId).emit('scraper:progress', runState.progress);
      }),
    );
  }
}

/**
 * Runs the advanced scraping lead discovery engine asynchronously with parallel workers
 */
export async function runAdvancedScraper(
  userId: string,
  keywords: string[],
  countries: string[],
  maxPages: number = 5,
  concurrency: number = 3,
  existingCampaignId?: string
) {
  const campaignId = existingCampaignId || `CMP-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
  const emitLog = (msg: string) => {
    console.log(msg);
    io.to(userId).emit('scraper:log', msg);
  };


  const runState = {
    isCancelled: false,
    isPaused: false,
    userId,
    keywordsList: keywords,
    countriesList: countries,
    currentKeywordIndex: 0,
    currentCountryIndex: 0,
    campaignId,
    spreadsheetId: null as string | null,
    spreadsheetUrl: null as string | null,
    nextRowIndex: 2, // Row 1 is header
    seenDomains: new Set<string>(),
    progress: {
      status: 'running' as 'idle' | 'running' | 'paused' | 'completed' | 'failed' | 'quota_exceeded',
      currentKeyword: keywords[0] || 'None',
      currentCountry: countries[0] || 'None',
      currentQuery: '',
      googlePageNumber: 1,
      keywordsCompleted: 0,
      keywordsRemaining: keywords.length,
      currentWebsite: 'None',
      websitesCrawled: 0,
      emailsFound: 0,
      validEmailsCount: 0,
      duplicateEmailsCount: 0,
      invalidEmailsCount: 0,
      progressPercent: 0,
      estimatedTimeRemaining: 'Calculating...',
      queriesAttempted: 0,
      queriesWithResults: 0,
      searchResultsFound: 0,
      businessesDiscovered: 0,
      pagesCrawled: 0,
      businessesWithEmail: 0,
      businessesWithoutEmail: 0,
      rawEmailsFound: 0,
      phoneNumbersFound: 0,
      finalBusinessLeads: 0,
      contactableLeads: 0,
      failedWebsites: 0,
      campaignId,
      spreadsheetId: '',
    },
    seenEmails: new Set<string>(),
  };

  // Initialize CRM Sheet immediately
  try {
    const sheetResult = await createLiveCRMSheet(userId, campaignId);
    if (sheetResult) {
      runState.spreadsheetId = sheetResult.spreadsheetId || null;
      runState.spreadsheetUrl = sheetResult.spreadsheetUrl || null;
      runState.progress.spreadsheetId = runState.spreadsheetId || '';
    }
  } catch (err: any) {
    runState.progress.status = 'failed';
    emitLog(`Failed to create Live CRM Sheet: ${err.message}`);
    io.to(userId).emit('scraper:error', { message: 'Unable to create the Google Sheets CRM. Scraping was not started.' });
    return [];
  }

  activeRuns.set(userId, runState);
  io.to(userId).emit('scraper:progress', runState.progress);

  // Load proxy config
  const proxyProvider = new EnvironmentProxyProvider();
  const proxy = proxyProvider.getProxyConfig();

  const isHeadless = process.env.SCRAPER_HEADLESS !== 'false';
  const launchOptions: any = {
    headless: isHeadless,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-infobars',
      '--disable-background-networking',
      '--disable-extensions',
      '--window-size=1280,800',
    ],
  };

  if (proxy) {
    launchOptions.proxy = proxy;
    emitLog(`Playwright using proxy: ${proxy.server}`);
  }

  let browser: Browser | null = null;
  const startTime = Date.now();

  try {
    browser = await chromium.launch(launchOptions);

    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/125.0.0.0',
      viewport: { width: 1366, height: 768 },
      locale: 'en-US',
      timezoneId: 'America/New_York',
      deviceScaleFactor: 1,
      hasTouch: false,
      javaScriptEnabled: true,
    });

    await context.route('**/*', async (route) => {
      const requestUrl = route.request().url();
      if (/^https?:/i.test(requestUrl) && !(await isSafeRemoteUrl(requestUrl))) {
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });

    // Comprehensive anti-detection: override navigator properties, WebGL,
    // plugins, and Chrome-specific objects that Google checks for automation.
    await context.addInitScript(() => {
      // Hide webdriver flag
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined,
      });

      // Realistic navigator properties
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-US', 'en'],
      });
      Object.defineProperty(navigator, 'platform', {
        get: () => 'Win32',
      });
      Object.defineProperty(navigator, 'hardwareConcurrency', {
        get: () => 8,
      });
      Object.defineProperty(navigator, 'maxTouchPoints', {
        get: () => 0,
      });

      // Chrome runtime stub — Google checks for window.chrome
      (window as any).chrome = {
        runtime: { id: undefined },
        loadTimes: () => ({}),
        csi: () => ({}),
        app: { isInstalled: false },
      };

      // Fake plugins array (headless Chrome reports 0 plugins)
      Object.defineProperty(navigator, 'plugins', {
        get: () => [
          { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer' },
          { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai' },
          { name: 'Native Client', filename: 'internal-nacl-plugin' },
        ],
      });

      // Permissions query override — headless Chrome responds differently
      const originalQuery = window.navigator.permissions?.query;
      if (originalQuery) {
        (window.navigator.permissions as any).query = (parameters: any) =>
          parameters.name === 'notifications'
            ? Promise.resolve({ state: Notification.permission } as PermissionStatus)
            : originalQuery(parameters);
      }
    });

    // Generate rotated queries (interleaved across countries)
    const queryQueue = generateRotatedQueries(keywords, countries);
    const totalQueries = queryQueue.length;
    let queriesCompleted = 0;

    // Validate query generation — fail loudly if no queries were produced
    emitLog(
      `[LeadDiscovery] Resolved ${totalQueries} queries for keywords=[${keywords.join(', ')}] regions=[${countries.join(', ')}]`,
    );
    for (const c of countries) {
      if (!COUNTRY_MAP[c]) {
        emitLog(`[LeadDiscovery] WARNING: Region "${c}" not found in COUNTRY_MAP.`);
      }
    }
    if (totalQueries === 0) {
      emitLog('[LeadDiscovery] FATAL: Zero queries generated. Check keywords and regions.');
      runState.progress.status = 'failed';
      io.to(userId).emit('scraper:progress', runState.progress);
      io.to(userId).emit('scraper:error', { message: 'No search queries could be generated. Check your keywords and regions.' });
      return [];
    }

    // Spawn parallel workers
    const workers = Array.from({ length: concurrency }).map(async (_, workerIndex) => {
      while (queryQueue.length > 0 && !runState.isCancelled && runState.progress.status !== 'quota_exceeded') {
        await checkPauseState(runState);
        const item = queryQueue.shift();
        if (!item) break;

        try {
          await processQueryItem(context, item, runState, maxPages, userId, emitLog);
        } catch (err: any) {
          emitLog(`Worker ${workerIndex} failed query "${item.query}": ${err.message}`);
        }

        queriesCompleted++;

        // Update progress metrics
        const progressPercent = Math.min(100, Math.round((queriesCompleted / totalQueries) * 100));
        runState.progress.progressPercent = progressPercent;

        // Estimate remaining time
        const elapsedMs = Date.now() - startTime;
        const avgMsPerQuery = elapsedMs / queriesCompleted;
        const remainingQueries = totalQueries - queriesCompleted;
        const remainingMs = remainingQueries * (avgMsPerQuery / concurrency);

        const minutes = Math.floor(remainingMs / 60000);
        const seconds = Math.floor((remainingMs % 60000) / 1000);
        runState.progress.estimatedTimeRemaining =
          remainingQueries > 0 ? `${minutes}m ${seconds}s` : '0m 0s';

        // Approximate keywords completed based on overall queries fraction
        runState.progress.keywordsCompleted = Math.round(
          (queriesCompleted / totalQueries) * keywords.length,
        );
        runState.progress.keywordsRemaining = keywords.length - runState.progress.keywordsCompleted;

        io.to(userId).emit('scraper:progress', runState.progress);
      }
    });

    // Wait for all workers to finish
    await Promise.all(workers);

    const queriesAttempted = runState.progress.queriesAttempted;
    const queriesWithResults = runState.progress.queriesWithResults;

    const updateCampaignState = async (status: string, scrapingStatus: string) => {
      // Intentionally left blank: Google Sheets is now the primary DB
      // State is inherently captured in the Sheet rows
    };

    if (runState.progress.status === 'quota_exceeded') {
      console.error(`[LeadDiscovery] QUOTA EXCEEDED after ${queriesCompleted} queries.`);
      runState.progress.currentKeyword = 'None';
      runState.progress.currentCountry = 'None';
      runState.progress.currentQuery = 'None';
      runState.progress.currentWebsite = 'None';
      runState.progress.estimatedTimeRemaining = '0m 0s';
      await updateCampaignState('Failed', 'Failed');
      io.to(userId).emit('scraper:progress', runState.progress);
      io.to(userId).emit('scraper:error', {
        message: `Google Custom Search API quota exceeded. Please upgrade your API plan or wait until tomorrow.`,
      });
    } else if (queriesAttempted > 0 && queriesWithResults === 0) {
      // No queries returned any results
      console.error(`[LeadDiscovery] FAILED: ${queriesCompleted} queries processed but all returned 0 results. API keys might be invalid or search engine misconfigured.`);
      runState.progress.status = 'failed';
      runState.progress.currentKeyword = 'None';
      runState.progress.currentCountry = 'None';
      runState.progress.currentQuery = 'None';
      runState.progress.currentWebsite = 'None';
      runState.progress.estimatedTimeRemaining = '0m 0s';
      await updateCampaignState('Failed', 'Failed');
      io.to(userId).emit('scraper:progress', runState.progress);
      io.to(userId).emit('scraper:error', {
        message: `Scraper processed ${queriesCompleted} queries but found 0 results. Check your Google Custom Search API key and Search Engine ID configuration.`,
      });
    } else {
      // Normal completion (or partial success). Log the full funnel so a low
      // email count can be diagnosed to the exact stage instead of guessed.
      const p = runState.progress;
      console.log(
        `[LeadDiscovery] Funnel — queries: ${queriesCompleted}/${totalQueries} | searchResults: ${p.searchResultsFound} | businessesDiscovered: ${p.businessesDiscovered} | websitesCrawled: ${p.websitesCrawled} | pagesCrawled: ${p.pagesCrawled} | rawEmails: ${p.rawEmailsFound} | withEmail: ${p.businessesWithEmail} | withoutEmail: ${p.businessesWithoutEmail} | phones: ${p.phoneNumbersFound} | businessLeads: ${p.finalBusinessLeads} | contactable: ${p.contactableLeads} | failed: ${p.failedWebsites}`,
      );
      emitLog(
        `[LeadDiscovery] Completed. ${p.finalBusinessLeads} business leads saved (${p.businessesWithEmail} with email, ${p.businessesWithoutEmail} without), ${p.websitesCrawled} sites crawled across ${p.pagesCrawled} pages.`,
      );
      runState.progress.status = 'completed';
      runState.progress.progressPercent = 100;
      runState.progress.currentKeyword = 'None';
      runState.progress.currentCountry = 'None';
      runState.progress.currentQuery = 'None';
      runState.progress.currentWebsite = 'None';
      runState.progress.estimatedTimeRemaining = '0m 0s';
      await updateCampaignState('Completed', 'Completed');
      io.to(userId).emit('scraper:progress', runState.progress);
      io.to(userId).emit('scraper:complete', {
        leadsCount: runState.progress.finalBusinessLeads,
        googleSheetUrl: runState.spreadsheetUrl,
      });

      // Trigger automatic pipeline chaining if enabled
      if (runState.spreadsheetId) {
        pipelineOrchestrator.onScrapingCompleted(userId, runState.campaignId, runState.spreadsheetId);
      }
    }
  } catch (err: any) {
    console.error('Lead Discovery Engine run failed:', err);
    runState.progress.status = 'failed';
    io.to(userId).emit('scraper:progress', runState.progress);
    io.to(userId).emit('scraper:error', { message: `Background scraper crashed: ${err.message}` });
  } finally {
    if (browser) await browser.close();
    activeRuns.delete(userId);
  }

  return [];
}
