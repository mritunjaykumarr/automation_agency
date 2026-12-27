import { Semaphore, containerMemoryUse, memoryLimitBytes } from './memoryGuard';
import { notify } from './pushService';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import dns from 'node:dns/promises';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { supabase } from './supabase';
import { io } from '../index';
import { generateLeadQueries, QueryItem, COUNTRY_MAP } from './dorkGenerator';
import { EnvironmentProxyProvider } from './proxyProvider';
import { createLiveCRMSheet, SheetLeadWriter } from './googleSheetsService';
import { loadKnownLeads, saveLead } from './leadStore';
import { filterProspects } from './prospectFilter';
import { pipelineOrchestrator, type AutomationMode } from './pipelineOrchestrator';
import { searchSerperAPI, searchSerperPlaces, QuotaExceededError, type PlaceResult } from './googleSearchClient';
import {
  rankBusinessEmails,
  normalisePhone,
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
  alreadyKnownLeads: number; // businesses skipped because the user already has them
  leadSaveErrors: number; // leads that could not be written to the database
  maxLeads: number; // how many contactable leads this run was asked for
  message?: string; // plain-language outcome, shown on the dashboard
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
  address?: string | null;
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

export interface ScraperRun {
  isCancelled: boolean;
  isPaused: boolean;
  userId: string;
  keywordsList: string[];
  countriesList: string[];
  campaignId: string;
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  sheetWriter: SheetLeadWriter | null;
  seenDomains: Set<string>;
  seenEmails: Set<string>;
  seenPhones: Set<string>;
  knownDomains: Set<string>; // already in the user's leads before this run
  knownEmails: Set<string>;
  progress: ScraperProgress;
}

// Map user ID to active runs state
export const activeRuns = new Map<string, ScraperRun>();

// Regex rules
// Valid top-level domains for email validation — reject junk TLDs like .payment, .if, .wasm
// Challenge/error page signatures. Do not match "Cloudflare" alone because
// legitimate sites often mention it in their footer or privacy policy.
const CLOUDFLARE_SIGNATURES = [
  'just a moment',
  'checking your browser',
  'access denied',
  'verify you are human',
  'security check',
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
// Browser tabs are the memory-heavy part of a search (a 512 MB server ran out on long runs),
// so only a few are open at once; plain page downloads still run in parallel.
// On a small server (512 MB, where Node alone uses about 200 MB) only one tab at a time.
const SMALL_SERVER = (() => {
  const limit = memoryLimitBytes();
  return limit > 0 && limit <= 768 * 1024 * 1024;
})();
const BROWSER_PAGES = Math.min(4, Math.max(1, Number(process.env.SCRAPER_BROWSER_PAGES) || (SMALL_SERVER ? 1 : 2)));
const browserPages = new Semaphore(BROWSER_PAGES);
/** The browser is restarted after this many pages, because Chromium's memory only grows. */
const BROWSER_RECYCLE_PAGES = Math.max(10, Number(process.env.SCRAPER_BROWSER_RECYCLE_PAGES) || (SMALL_SERVER ? 20 : 40));
/** Above this share of the server's memory, pages are read without the browser. */
const MEMORY_HIGH = 0.65;
/** Above this share the browser is closed at once, even mid-page, before the server is killed. */
const MEMORY_CRITICAL = 0.85;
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
 * Helper to pause execution if paused control flag is set
 */
async function checkPauseState(runState: { isPaused: boolean; isCancelled: boolean }) {
  while (runState.isPaused) {
    if (runState.isCancelled) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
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

type HttpFetchResult = { signals: PageSignals; finalUrl: string } | 'missing' | null;

/**
 * Fetch a URL over plain HTTP (no browser) and parse contact signals.
 * Returns 'missing' when the page does not exist (so no browser is wasted on
 * it) and null when the request failed or was unsafe. Every redirect target is
 * checked before it is requested.
 */
async function httpFetchSignals(startUrl: string, timeoutMs = 12000): Promise<HttpFetchResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = startUrl;
  try {
    for (let redirects = 0; redirects <= 5; redirects++) {
      if (!(await isSafeRemoteUrl(url))) return null;
      const response = await fetch(url, {
        redirect: 'manual',
        signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel().catch(() => undefined);
        url = new URL(location, url).toString();
        continue;
      }
      if (response.status === 404 || response.status === 410) return 'missing';
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType && !/text\/html|application\/xhtml/i.test(contentType)) return 'missing';
      const html = (await response.text()).slice(0, 3_000_000);
      return { signals: parseHtmlSignals(html, url), finalUrl: url };
    }
    return null;
  } catch {
    return null;
  }
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

/** Can this domain receive email at all? Unknown (DNS trouble) counts as yes. */
const mailDomainCache = new Map<string, Promise<boolean>>();
function canReceiveMail(domain: string): Promise<boolean> {
  let check = mailDomainCache.get(domain);
  if (!check) {
    check = dns.resolveMx(domain).then(
      (records) => records.some((record) => record.exchange && record.exchange !== '.'),
      (error: NodeJS.ErrnoException) => !['ENOTFOUND', 'ENODATA'].includes(error.code || ''),
    );
    mailDomainCache.set(domain, check);
    if (mailDomainCache.size > 5000) mailDomainCache.delete(mailDomainCache.keys().next().value as string);
  }
  return check;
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
  getContext: BrowserSource,
  url: string,
  emitLog: (msg: string) => void,
): Promise<{ signals: PageSignals; finalUrl: string } | null> {
  // 1) Plain HTTP — no browser, low latency.
  const httpResult = await httpFetchSignals(url);
  if (httpResult === 'missing') return null;
  if (httpResult && !looksJsRendered(httpResult.signals) && !isChallengePage(httpResult.signals)) {
    return httpResult;
  }

  // 2) Headless-browser fallback for client-rendered sites / challenge pages.
  return browserPages.run(() => readWithBrowser(getContext, url, httpResult, emitLog));
}

async function readWithBrowser(
  getContext: BrowserSource,
  url: string,
  httpResult: { signals: PageSignals; finalUrl: string } | null,
  emitLog: (msg: string) => void,
): Promise<{ signals: PageSignals; finalUrl: string } | null> {
  const context = await getContext();
  if (!context) return httpResult;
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
    // The rest of a browser error is a technical log with terminal codes.
    emitLog(`Could not open ${url}: ${String(err.message).split('\n')[0]}`);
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
  getContext: BrowserSource,
  url: string,
  query: string,
  pageNumber: number,
  keyword: string,
  country: string,
  userId: string,
  runState: ScraperRun,
  emitLog: (msg: string) => void,
  listing?: PlaceResult,
): Promise<{ leads: LeadData[] }> {
  if (isIgnoredWebsite(url) || !(await isSafeRemoteUrl(url))) return { leads: [] };

  const emailCandidates: EmailCandidate[] = [];
  const phoneCandidates: PhoneCandidate[] = [];
  let companyName: string | null = null;

  emitLog(`Crawling website: ${url}`);
  let home = await fetchPageSignals(getContext, url, emitLog);
  // Search results often point to an old sub-page. The homepage may still work.
  const homepage = normaliseWebsiteUrl(url);
  if (!home && homepage && homepage !== url) home = await fetchPageSignals(getContext, homepage, emitLog);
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
    listing?.name,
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

    const sub = await fetchPageSignals(getContext, subpageUrl, emitLog);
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

  // The same address usually appears several times on one site (link, text and
  // markup). Keep one record per address, from its most reliable source.
  const uniqueCandidates = new Map<string, EmailCandidate>();
  for (const candidate of emailCandidates) {
    const key = normaliseEmail(candidate.email) || candidate.email.trim().toLowerCase();
    const existing = uniqueCandidates.get(key);
    if (!existing || emailSourceRank(candidate.source) > emailSourceRank(existing.source)) {
      uniqueCandidates.set(key, candidate);
    }
  }

  const rawEmailRecords = [...uniqueCandidates].map(([normalised, candidate]) => {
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

  let email: string | null = null;
  for (const candidate of rankBusinessEmails(emailCandidates, website)) {
    if (await canReceiveMail(candidate.split('@')[1] || '')) {
      email = candidate;
      break;
    }
    emitLog(`Skipped ${candidate}: its domain cannot receive email.`);
  }
  const phone = (listing?.phone && normalisePhone(listing.phone)) || chooseBusinessPhone(phoneCandidates);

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
        address: listing?.address || null,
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


/** Supplies a shared browser on demand, or null when no browser is available. */
type BrowserSource = () => Promise<BrowserContext | null>;

interface Prospect {
  url: string;
  pageNumber: number;
  listing?: PlaceResult;
}

function targetReached(runState: ScraperRun): boolean {
  return runState.progress.contactableLeads >= runState.progress.maxLeads;
}

/** A business known only from its Google listing (no website, or the site is down). */
function leadFromListing(listing: PlaceResult, item: QueryItem, userId: string): LeadData {
  const website = normaliseWebsiteUrl(listing.website) || '';
  const usableWebsite = website && !isIgnoredWebsite(website) ? website : '';
  const now = new Date();
  return {
    user_id: userId,
    business_name: listing.name,
    company_name: listing.name,
    website: usableWebsite,
    email: '',
    email_source: null,
    email_source_url: null,
    lead_status: 'NO_EMAIL_FOUND',
    contact_phone: normalisePhone(listing.phone),
    address: listing.address || null,
    contact_page: null,
    search_keyword: item.keyword,
    country: item.country,
    google_query: item.query,
    google_page_number: 1,
    domain: usableWebsite ? registrableDomain(usableWebsite) : '',
    status: usableWebsite ? 'No Email' : 'No Website',
    date_collected: now,
    timestamp: now,
  };
}

/** Saves one lead: database first, then queued for the Google Sheet. */
async function persistLead(lead: LeadData, runState: ScraperRun, emitLog: (msg: string) => void) {
  const progress = runState.progress;
  const email = lead.email.toLowerCase();
  if (email && runState.knownEmails.has(email)) {
    progress.alreadyKnownLeads++;
    return;
  }
  if (email) runState.knownEmails.add(email);

  const result = await saveLead({
    ...lead,
    campaign_id: runState.campaignId,
    spreadsheet_id: runState.spreadsheetId,
  });

  if (result.outcome === 'duplicate') {
    progress.alreadyKnownLeads++;
    return;
  }
  if (result.outcome === 'error') {
    progress.leadSaveErrors++;
    emitLog(`Error saving ${lead.business_name || lead.website} to the database: ${result.message}`);
    // Without a sheet there is no second copy, so this lead is not counted.
    if (!runState.sheetWriter) return;
  }

  runState.sheetWriter?.add({
    ...lead,
    campaign_id: runState.campaignId,
    // Only leads with an email can go through the email steps.
    ai_analysis_status: lead.email ? 'Pending' : 'Skipped',
    email_generation_status: lead.email ? 'Pending' : 'Skipped',
    email_status: lead.email ? 'Pending' : 'No Email',
  });

  progress.finalBusinessLeads++;
  if (lead.email) progress.businessesWithEmail++;
  else progress.businessesWithoutEmail++;
  if (lead.contact_phone) progress.phoneNumbersFound++;
  if (lead.email || lead.contact_phone) progress.contactableLeads++;
}

/**
 * Processes a single query: finds businesses, then crawls their websites.
 */
async function processQueryItem(
  getContext: BrowserSource,
  item: QueryItem,
  runState: ScraperRun,
  maxPages: number,
  userId: string,
  emitLog: (msg: string) => void,
) {
  const { query, keyword, country } = item;
  const progress = runState.progress;

  progress.currentQuery = query;
  progress.currentKeyword = keyword;
  progress.currentCountry = country;
  progress.queriesAttempted++;
  io.to(userId).emit('scraper:progress', progress);

  let prospects: Prospect[] = [];
  try {
    const countryCode = COUNTRY_GEO[country] || 'us';
    if (item.type === 'places') {
      const listings = await searchSerperPlaces(query, countryCode);
      emitLog(`Found ${listings.length} local businesses for "${query}"`);
      prospects = listings.map((listing) => ({ url: listing.website, pageNumber: 1, listing }));
    } else {
      const results = await searchSerperAPI(query, maxPages, countryCode, emitLog);
      // Already-known and directory sites are dropped first, so they use no AI credits.
      const fresh = results.filter((r) => !isIgnoredWebsite(r.url) && !runState.seenDomains.has(registrableDomain(r.url)));
      const selected = await filterProspects(keyword, country, fresh);
      if (results.length > 0) progress.queriesWithResults++;
      if (selected.length < results.length) {
        emitLog(`Skipped ${results.length - selected.length} of ${results.length} results that are not possible customers.`);
      }
      prospects = selected;
    }
    progress.searchResultsFound += prospects.length;
    if (item.type === 'places' && prospects.length > 0) progress.queriesWithResults++;
  } catch (error: any) {
    if (error instanceof QuotaExceededError) {
      progress.status = 'quota_exceeded';
      progress.message = error.message;
      throw error; // Let the worker loop catch this to abort
    }
    progress.message = error.message;
    emitLog(`Error searching for "${query}": ${error.message}`);
  }

  for (let i = 0; i < prospects.length; i += CRAWL_CONCURRENCY) {
    await checkPauseState(runState);
    if (runState.isCancelled || targetReached(runState)) break;

    await Promise.all(
      prospects.slice(i, i + CRAWL_CONCURRENCY).map(async ({ url, pageNumber, listing }) => {
        try {
          const crawlable = Boolean(url) && !isIgnoredWebsite(url);

          if (!crawlable) {
            if (!listing) return;
            // No website of its own: still a lead when there is a phone number.
            const phone = normalisePhone(listing.phone);
            if (!phone) return;
            if (runState.seenPhones.has(phone)) {
              progress.alreadyKnownLeads++;
              return;
            }
            runState.seenPhones.add(phone);
            progress.businessesDiscovered++;
            await persistLead(leadFromListing(listing, item, userId), runState, emitLog);
            return;
          }

          // The same business appears for many query variations. Crawl it once.
          const domain = registrableDomain(url);
          if (!domain) return;
          if (runState.knownDomains.has(domain)) {
            if (!runState.seenDomains.has(domain)) progress.alreadyKnownLeads++;
            runState.seenDomains.add(domain);
            return;
          }
          if (runState.seenDomains.has(domain)) return;
          runState.seenDomains.add(domain);
          progress.businessesDiscovered++;
          progress.currentWebsite = url;
          io.to(userId).emit('scraper:progress', progress);

          let { leads } = await crawlTargetWebsite(
            getContext, url, query, pageNumber, keyword, country, userId, runState, emitLog, listing,
          );
          progress.websitesCrawled++;
          // Not after a stop: the site was not read fully, and a saved lead
          // without its email would be skipped as known in the next run.
          if (leads.length === 0 && listing && !runState.isCancelled && normalisePhone(listing.phone)) {
            leads = [leadFromListing(listing, item, userId)];
          }
          for (const lead of leads) await persistLead(lead, runState, emitLog);
        } catch (error: any) {
          emitLog(`Error processing ${url || listing?.name}: ${error.message}`);
        } finally {
          io.to(userId).emit('scraper:progress', progress);
        }
      }),
    );
  }
}

export interface ScraperOptions {
  /** Stop after this many leads that have an email or a phone number. */
  maxLeads?: number;
  /** What happens after collecting: 'manual' stops there, 'automatic' continues to AI and email. */
  automationMode?: AutomationMode | undefined;
}

/** Starts one shared browser the first time a page needs it. */
function createBrowserSource(emitLog: (msg: string) => void) {
  let browser: Browser | null = null;
  let started: Promise<BrowserContext | null> | null = null;
  let pagesOpened = 0;
  let pagesOpen = 0;
  let memoryWarned = false;

  const start = async (): Promise<BrowserContext | null> => {
    try {
      const proxy = new EnvironmentProxyProvider().getProxyConfig();
      browser = await chromium.launch({
        headless: process.env.SCRAPER_HEADLESS !== 'false',
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-background-networking',
          '--disable-extensions',
          '--disable-gpu',
          // One renderer per site (and per embedded frame) costs far more memory than this job needs.
          '--disable-features=site-per-process,IsolateOrigins,Translate,BackForwardCache',
          '--renderer-process-limit=2',
          '--js-flags=--max-old-space-size=128',
        ],
        ...(proxy ? { proxy } : {}),
      });
      const context = await browser.newContext({ userAgent: USER_AGENT, viewport: { width: 1366, height: 768 }, locale: 'en-US' });
      context.on('page', (page) => {
        pagesOpened++;
        pagesOpen++;
        page.on('close', () => pagesOpen--);
      });
      await context.route('**/*', async (route) => {
        const request = route.request();
        // Only text is needed, so skipping heavy files makes pages load faster and use less memory.
        if (['image', 'media', 'font', 'stylesheet'].includes(request.resourceType())) return route.abort();
        if (/^https?:/i.test(request.url()) && !(await isSafeRemoteUrl(request.url()))) return route.abort('blockedbyclient');
        return route.continue();
      });
      return context;
    } catch (err: any) {
      emitLog(`Browser not available, continuing without it: ${String(err.message).split('\n')[0]}. To install it run: npx playwright install chromium`);
      return null;
    }
  };

  const memoryHigh = () => {
    const use = containerMemoryUse();
    return use !== null && use > MEMORY_HIGH;
  };

  // Checked every 2 seconds while the browser is open: memory can climb fast in the middle of a page.
  const watchdog = setInterval(() => {
    if (!browser) return;
    const use = containerMemoryUse();
    if (use !== null && use > MEMORY_CRITICAL) {
      emitLog(`[LeadDiscovery] Server memory at ${Math.round(use * 100)}%: closing the browser to keep the search running.`);
      void closeBrowser();
    }
  }, 2000);
  watchdog.unref?.();

  /** Closes the browser so the next page starts a fresh one. */
  const closeBrowser = async () => {
    const old = browser;
    browser = null;
    started = null;
    pagesOpened = 0;
    await old?.close().catch(() => undefined);
  };

  return {
    get: async (): Promise<BrowserContext | null> => {
      if (memoryHigh()) {
        if (!memoryWarned) emitLog('[LeadDiscovery] The server is low on memory, so websites are read without the browser for now.');
        memoryWarned = true;
        if (browser && pagesOpen === 0) await closeBrowser();
        return null;
      }
      memoryWarned = false;
      if (browser && pagesOpen === 0 && pagesOpened >= BROWSER_RECYCLE_PAGES) await closeBrowser();
      // A failed start stays null, so a missing browser is not retried for every page.
      return (started ??= start());
    },
    close: async () => {
      clearInterval(watchdog);
      await started?.catch(() => null);
      if (browser) await browser.close().catch(() => undefined);
    },
  };
}

function newProgress(keywords: string[], countries: string[], maxLeads: number, campaignId: string): ScraperProgress {
  return {
    status: 'running',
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
    alreadyKnownLeads: 0,
    leadSaveErrors: 0,
    maxLeads,
    campaignId,
    spreadsheetId: '',
  };
}

/**
 * Runs lead discovery in the background with parallel workers.
 */
export async function runAdvancedScraper(
  userId: string,
  keywords: string[],
  countries: string[],
  maxPages: number = 2,
  concurrency: number = 3,
  options: ScraperOptions = {},
) {
  if (activeRuns.has(userId)) throw new Error('A lead discovery run is already active.');

  const campaignId = `CMP-${randomUUID().slice(0, 8).toUpperCase()}`;
  const emitLog = (msg: string) => {
    console.log(msg);
    io.to(userId).emit('scraper:log', msg);
  };

  const progress = newProgress(keywords, countries, options.maxLeads ?? 50, campaignId);
  const runState: ScraperRun = {
    isCancelled: false,
    isPaused: false,
    userId,
    keywordsList: keywords,
    countriesList: countries,
    campaignId,
    spreadsheetId: null,
    spreadsheetUrl: null,
    sheetWriter: null,
    seenDomains: new Set(),
    seenEmails: new Set(),
    seenPhones: new Set(),
    knownDomains: new Set(),
    knownEmails: new Set(),
    progress,
  };
  // Registered before any waiting, so a double click cannot start two runs.
  activeRuns.set(userId, runState);
  io.to(userId).emit('scraper:progress', progress);

  const browserSource = createBrowserSource(emitLog);
  const startTime = Date.now();

  const finish = (status: ScraperProgress['status'], message: string) => {
    Object.assign(progress, {
      status,
      message,
      currentKeyword: 'None',
      currentCountry: 'None',
      currentQuery: 'None',
      currentWebsite: 'None',
      estimatedTimeRemaining: '0m 0s',
    });
    emitLog(`[LeadDiscovery] ${message}`);
    io.to(userId).emit('scraper:progress', progress);
    if (status === 'failed' || status === 'quota_exceeded') io.to(userId).emit('scraper:error', { message });
  };

  try {
    let databaseReady = true;
    try {
      const known = await loadKnownLeads(userId);
      runState.knownDomains = known.domains;
      runState.knownEmails = known.emails;
      runState.seenPhones = known.phones;
      if (known.domains.size) emitLog(`[LeadDiscovery] You already have ${known.domains.size} businesses. Only new ones will be added.`);
    } catch (err: any) {
      databaseReady = false;
      emitLog(`[LeadDiscovery] Could not read the leads table: ${err.message}. Run supabase/setup.sql in Supabase.`);
    }

    // Google Sheets is the second copy. Leads are collected even without it.
    try {
      const sheet = await createLiveCRMSheet(userId, campaignId);
      runState.spreadsheetId = sheet.spreadsheetId;
      runState.spreadsheetUrl = sheet.spreadsheetUrl || null;
      runState.sheetWriter = new SheetLeadWriter(userId, sheet.spreadsheetId, emitLog);
      progress.spreadsheetId = sheet.spreadsheetId;
      if (options.automationMode) pipelineOrchestrator.setCampaignMode(sheet.spreadsheetId, options.automationMode, userId);
    } catch (err: any) {
      emitLog(`[LeadDiscovery] Google Sheet not created: ${err.message}. Leads are saved to the database only.`);
      io.to(userId).emit('scraper:warning', {
        message: 'Google Sheets is not connected. Leads are still being saved under "My Leads", but the email steps need a connected Google account.',
      });
    }

    if (!databaseReady && !runState.sheetWriter) {
      finish('failed', 'Nowhere to save leads: the database table is missing and Google Sheets is not connected. Run supabase/setup.sql and reconnect Google.');
      return [];
    }

    const queryQueue = generateLeadQueries(keywords, countries);
    const totalQueries = queryQueue.length;
    for (const country of countries) {
      if (!COUNTRY_MAP[country]) emitLog(`[LeadDiscovery] WARNING: Region "${country}" is not supported.`);
    }
    emitLog(`[LeadDiscovery] Looking for ${progress.maxLeads} leads. Keywords: ${keywords.join(', ')}. Regions: ${countries.join(', ')}.`);

    let queriesCompleted = 0;
    const workers = Array.from({ length: concurrency }).map(async (_, workerIndex) => {
      while (queryQueue.length > 0) {
        await checkPauseState(runState);
        if (runState.isCancelled || progress.status === 'quota_exceeded' || targetReached(runState)) break;
        const item = queryQueue.shift();
        if (!item) break;

        try {
          await processQueryItem(browserSource.get, item, runState, maxPages, userId, emitLog);
        } catch (err: any) {
          emitLog(`Worker ${workerIndex} failed query "${item.query}": ${err.message}`);
        }
        queriesCompleted++;

        // Progress follows whichever is closer to done: the lead target or the queries.
        const done = Math.min(1, Math.max(queriesCompleted / totalQueries, progress.contactableLeads / progress.maxLeads));
        progress.progressPercent = Math.min(99, Math.round(done * 100));
        const remainingMs = done > 0 ? ((Date.now() - startTime) / done) * (1 - done) : 0;
        progress.estimatedTimeRemaining = `${Math.floor(remainingMs / 60000)}m ${Math.floor((remainingMs % 60000) / 1000)}s`;
        progress.keywordsCompleted = Math.floor(done * keywords.length);
        progress.keywordsRemaining = keywords.length - progress.keywordsCompleted;
        if (!runState.isCancelled) io.to(userId).emit('scraper:progress', progress);
      }
    });
    await Promise.all(workers);

    const unsynced = runState.sheetWriter ? await runState.sheetWriter.finish() : 0;
    if (unsynced > 0) emitLog(`[LeadDiscovery] ${unsynced} leads are in the database but could not be written to the Google Sheet.`);

    const p = progress;
    const summary = `${p.finalBusinessLeads} new leads saved (${p.businessesWithEmail} with email, ${p.phoneNumbersFound} with phone)`;
    emitLog(
      `[LeadDiscovery] Funnel: queries ${queriesCompleted}/${totalQueries}, results ${p.searchResultsFound}, businesses ${p.businessesDiscovered}, sites ${p.websitesCrawled}, pages ${p.pagesCrawled}, failed sites ${p.failedWebsites}, already known ${p.alreadyKnownLeads}, save errors ${p.leadSaveErrors}`,
    );

    if (runState.isCancelled) {
      // Stopped by the user: keep the leads, never continue to AI or email.
      finish('idle', `Stopped. ${summary}.`);
    } else if (p.status === 'quota_exceeded') {
      finish('quota_exceeded', `Search stopped: ${p.message}. Add another Serper key in Settings, or check your credits at serper.dev. ${summary}.`);
    } else if (p.queriesAttempted > 0 && p.queriesWithResults === 0) {
      finish('failed', `No search results were returned. ${p.message || 'Check your Serper keys in Settings and your keywords'}.`);
    } else if (p.finalBusinessLeads === 0 && p.leadSaveErrors > 0) {
      finish('failed', 'Leads were found but could not be saved. Run supabase/setup.sql in Supabase, then try again.');
    } else {
      p.progressPercent = 100;
      p.keywordsCompleted = keywords.length;
      p.keywordsRemaining = 0;
      const known = p.alreadyKnownLeads ? ` ${p.alreadyKnownLeads} were skipped because you already have them.` : '';
      finish('completed', `Done. ${summary}.${known}`);
      notify(userId, { title: 'Search finished', body: `${p.finalBusinessLeads} ${p.finalBusinessLeads === 1 ? 'lead' : 'leads'} found${p.businessesWithEmail ? `, ${p.businessesWithEmail} with an email address` : ''}.`, tag: `search-${campaignId}` });
      io.to(userId).emit('scraper:complete', {
        leadsCount: p.finalBusinessLeads,
        googleSheetUrl: runState.spreadsheetUrl,
        message: p.message,
      });
      if (runState.spreadsheetId && p.businessesWithEmail > 0) {
        void pipelineOrchestrator.onScrapingCompleted(userId, campaignId, runState.spreadsheetId);
      }
    }
  } catch (err: any) {
    console.error('Lead Discovery Engine run failed:', err);
    await runState.sheetWriter?.finish().catch(() => 0);
    finish('failed', `Lead discovery stopped unexpectedly: ${err.message}. Leads found so far are saved.`);
  } finally {
    await browserSource.close();
    activeRuns.delete(userId);
    lastRuns.set(userId, { ...progress });
  }

  return [];
}

/** Result of each user's latest run, so a page refresh still shows it. */
export const lastRuns = new Map<string, ScraperProgress>();
