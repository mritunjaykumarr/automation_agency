# Scraper Data Collection Audit

_Last updated: 2026-09-30_

This documents the investigation into low lead/email yield in the scraper
pipeline (client report: **~54 websites crawled → only ~2–3 emails**) and the
fixes implemented. It follows the pipeline from search query → Google Sheets and
names the exact stages where leads were being lost.

> **Honesty note:** No live end-to-end scrape was run as part of this work. A live
> run requires `SERPER_API_KEY`, outbound network access, and Google OAuth /
> Sheets credentials that are not available in this environment. Every "after"
> metric that would come from a live run is marked **NOT VERIFIED (live)**.
> The pure-function changes are covered by unit tests whose **actual** output is
> included below. No lead counts, email counts, or extraction rates are fabricated.

---

## 1. Root causes (verified by code inspection + adversarial review)

| # | Root cause | Evidence (pre-fix) | Severity |
|---|------------|--------------------|----------|
| RC1 | **Businesses with no discovered email were discarded entirely.** A business is a lead even without an email, but the crawler returned `{ leads: [] }` whenever `chooseBusinessEmail` returned null. | `scraperService.ts` `crawlTargetWebsite` — `if (!email) { invalidEmailsCount += …; return { leads: [] }; }` | Critical |
| RC2 | **Search coverage capped very low.** Serper requested `num = 10` per page and `maxPages` defaulted to 3 → ~30 candidate URLs/query max, further shrunk by global domain dedup. | `googleSearchClient.ts` `resultsPerPage = 10`; `scraperController.ts` `maxPages … : 3` | High |
| RC3 | **Geo-targeting was wrong.** `gl` was inferred by substring-scanning the query text (case-sensitive `UK`/`CA`), and `gb` was rewritten to the non-standard `uk`. Lowercase `site:.co.uk` / `.ca` dorks fell through to `gl=us`, so UK/Canada queries were geo-targeted to the US. | `scraperService.ts` query-text scan; `googleSearchClient.ts` `gl = … 'gb' ? 'uk' …` | High (UK/CA) |
| RC4 | **Extraction missed common email locations.** Only `mailto`, visible text, and Cloudflare-encoded addresses were collected — no JSON-LD `email`, no raw-HTML/attribute scan. | `EmailSource = 'mailto' \| 'visible-text' \| 'obfuscated'`; `addContactCandidates` | High |
| RC5 | **Unsafe deobfuscation.** Bare `at`/`dot` words were globally replaced, corrupting ordinary prose ("Bath" → "B@h") and producing junk. | `extractEmailsFromText` global `.replace(/…\|at/…)` | Medium |
| RC6 | **Throughput bottleneck.** Every page (homepage + up to 5 subpages) was loaded in a full headless browser with a 5s `networkidle` wait, so few sites were processed per run. | `crawlTargetWebsite` `waitForLoadState('networkidle', { timeout: 5000 })` | Medium |
| RC7 | **No diagnostic funnel.** Counters conflated "no preferred email" with "invalid", and `validEmailsCount` was reported as the run total, so the loss stage was invisible. | `ScraperProgress` counters; completion log | Medium |

---

## 2. Changes implemented

All changes are backend + a frontend diagnostics panel. **No new dependencies.**
Google Sheets remains the source of truth; the `A..AL` column schema is unchanged
(K = AI Analysis status, L = Email Generation status).

### A. Business leads are never discarded (RC1)
- `crawlTargetWebsite` now **always returns exactly one lead** when a website
  resolves. `email` is `''` when none is found, with `lead_status`
  `NO_EMAIL_FOUND` and `status` `No Email` (column J). Phone / contact page /
  website are still retained.
- **No fabrication:** an email is stored only when actually discovered from a
  public source. Empty email → sheet shows `N/A`; the Email Generation stage
  already filters `email && email !== 'N/A'`, so null-email rows are never
  emailed and no address is ever guessed.
- `email_source` / `email_source_url` are captured on the lead and logged for
  diagnostics (see Limitations for why they are not written to a sheet column).

### B. Configurable, larger search (RC2)
- `googleSearchClient.searchSerperAPI` accepts a results-per-page override and
  reads `SERPER_RESULTS_PER_PAGE` (default **20**, max 100).
- `maxPages` default raised 3 → **5** (`scraperController.ts` and
  `runAdvancedScraper`), clamp `1..10` retained.
- Zero-results early-break and the 401/403/429 → `QuotaExceededError` path are
  preserved.
- **Cost note:** Serper bills `num > 10` at ~2 credits/request (not 1). `num=20`
  ≈ the cost of two paged requests but with lower latency; raising it trades a
  few credits for up to 10× the candidate domains.

### C. Correct geo-targeting (RC3)
- Geo derived from the query item's `country` via a `COUNTRY_GEO` map
  (`United Kingdom → gb`, `Canada → ca`, else `us`).
- `gl` now uses the ISO code Google expects (`gb`, not `uk`).

### D. Broader, safer email extraction (RC4, RC5)
- New sources feed `addContactCandidates`: **JSON-LD `email`** (incl. nested
  `contactPoint.email`), and a **raw-HTML scan** (mailto hrefs + JSON-LD +
  stripped text) in addition to mailto / visible-text / Cloudflare.
- Deobfuscation rewritten: only strings that form a full `local (at) domain (dot)
  tld` shape are converted, and multi-part domains (`… [dot] co [dot] uk`) are
  captured in full. Ordinary prose is left untouched.
- `normaliseEmail` now rejects asset filenames (`icon@2x.png`, `sprite@3x.svg`,
  …) to avoid false positives from the new raw-HTML scan.
- Generic business emails (`info@`, `sales@`, `hello@`) and free-provider
  addresses (gmail, …) are **kept** when they are the only contact — they are
  scored lower but not filtered out.

### E. HTTP-first crawl + prioritized contact pages (RC6)
- `fetchPageSignals` fetches over **plain HTTP first** (fast, no browser) and
  escalates to the headless browser only when the markup is a JS-rendered shell
  (`looksJsRendered`), a challenge page, or the fetch failed.
- The browser fallback dropped the 5s `networkidle` wait to a targeted 2.5s.
- Subpage discovery is prioritized: discovered links ranked by contact-likeness
  (contact > about/team > locations/support) plus conventional `/contact`,
  `/about`, `/team`, `/locations` paths, capped at 8. An early-exit stops once a
  company-domain email is already in hand.
- SSRF protections (`isSafeRemoteUrl`, private-address block, `context.route`
  blocking) are applied on every HTTP fetch and unchanged.

### F. Diagnostics funnel (RC7)
- `ScraperProgress` gained: `searchResultsFound`, `businessesDiscovered`,
  `pagesCrawled`, `businessesWithEmail`, `businessesWithoutEmail`,
  `rawEmailsFound`, `phoneNumbersFound`, `finalBusinessLeads`,
  `contactableLeads`, `failedWebsites`.
- Completion logs the full funnel; the frontend scraper card renders a
  **Scraper Funnel** panel so "54 websites → 2 emails" can be traced to the
  exact stage.
- Run completion count now reports `finalBusinessLeads` (business leads), not
  `validEmailsCount`.

### G. Progressive persistence & resilience (unchanged intent, verified)
- Each lead is written to the sheet as it is produced (`syncLeadToSheet` per
  lead), so a crash never loses already-processed leads.
- Per-site and per-lead `try/catch` mean one failure never stops the campaign;
  failures increment `failedWebsites`.
- Per-run domain dedup (`seenDomains`) is retained (see Limitations re: RC-dedup
  trade-off) and pause/resume/stop (`isPaused`/`isCancelled`/`checkPauseState`)
  are preserved.

---

## 3. Test evidence (ACTUAL output)

Pure extraction helpers are covered by `backend/src/tests/test_scraper_extraction.ts`,
run with `npm test` (or `npx ts-node --transpile-only src/tests/test_scraper_extraction.ts`).

**Actual result:** `28 passed, 0 failed`. Coverage includes:
- Direct + multi-part-TLD email extraction.
- Safe deobfuscation: `[at]/[dot]`, `(at)/(dot)`, spaced `AT/DOT`, and multi-part
  `… [dot] co [dot] uk` are converted.
- Prose safety: "meet us at the office", words containing "at" (Bath/Chatham),
  and a standalone "dot" produce **no** emails; a real email next to the word
  "at" still survives.
- JSON-LD extraction incl. nested `contactPoint.email` (mailto stripped).
- Raw-HTML extraction: mailto href, JSON-LD, footer text.
- Asset-filename rejection (`logo@2x.png`, `sprite@3x.svg`) while a real mailto
  is still extracted.
- `parseHtmlSignals` (title, mailto, tel, relative→absolute links, og:site_name).
- `looksJsRendered` (empty SPA shell → true; content-rich page → false).
- `chooseBusinessEmail` (prefers company-domain mailto on contact page; keeps
  generic `sales@`; keeps gmail as last resort; `[]` → null).

**Typecheck:** `npx tsc --noEmit` passes clean for both `backend` and `frontend`.

---

## 4. Before / After

| Metric | Before | After |
|--------|--------|-------|
| Client-reported yield | ~54 websites → ~2–3 emails | — |
| Businesses without email | discarded | **retained as leads** |
| Search results per query | ~30 max (num 10 × 3 pages) | ~100 (num 20 × 5 pages), configurable |
| Email sources | 3 (mailto, text, cloudflare) | 5 (+ JSON-LD, raw HTML) |
| UK/Canada geo-targeting | mis-targeted to US | correct (`gb` / `ca`) |
| Live end-to-end lead/email counts | ~2–3 emails (client) | **NOT VERIFIED (live)** |

The "after" live numbers must be measured on a real run with credentials before
any success is claimed. Run the same location/industry the client used and record
the funnel the completion log now prints.

---

## 5. Acceptance criteria

- [x] Businesses without emails are retained
- [x] Search pagination is configurable (`SERPER_RESULTS_PER_PAGE`, `maxPages`)
- [x] Multiple search queries are supported (`dorkGenerator`)
- [x] Homepage + contact/about/team/location discovery
- [x] mailto extraction
- [x] HTML (raw source) extraction
- [x] JSON-LD extraction
- [x] Rendered-DOM extraction (Playwright fallback)
- [x] Safe email deobfuscation (unit-tested)
- [x] Generic business emails not over-filtered
- [x] Duplicate handling (per-run domain dedup)
- [x] Progressive Google Sheets persistence
- [x] Crawl failures don't stop the campaign
- [x] Scraper metrics / funnel exist (backend + UI)
- [x] No emails fabricated
- [x] No test results fabricated
- [x] Existing workflow behavior (pause/resume/stop, schema, chaining) preserved
- [ ] **Live end-to-end run — NOT VERIFIED** (needs credentials + network)

---

## 6. Known limitations & deliberate trade-offs

1. **Live verification pending.** No real scrape was executed; live yield is
   unproven. See the Honesty note.
2. **`email_source` is logged, not stored in a sheet column.** Persisting it
   would require a new column and risk the `A..AL` schema. It is available in
   run logs for diagnostics.
3. **Domain dedup timing (RC-dedup trade-off).** A domain is reserved in
   `seenDomains` before crawl to stop two concurrent workers crawling/saving the
   same business twice. This means a domain that fails on a transient error is
   not retried within the same run. The HTTP-first + browser-fallback + challenge
   retry reduces transient failures, but a full "retry-then-blacklist" queue was
   not added to preserve idempotency. Documented rather than silently changed.
4. **Location granularity.** Queries are country-level (US/UK/CA). City/region
   dorks were not added; the query set was broadened but not made
   location-parameterized.
5. **Regex HTML parsing.** `parseHtmlSignals` uses regex, not a DOM parser (no
   new dependency). It is robust for links/mailto/JSON-LD/meta but is not a full
   HTML parser; the Playwright path remains the fallback for complex pages.
