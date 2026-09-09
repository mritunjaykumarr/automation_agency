# AI Automation Agency — Production Test Cases & Edge Cases Specification

> **Document Version:** 1.0.0 (Production-Ready QA Matrix)  
> **Target Environment:** Production / Staging  
> **Tech Stack:** Next.js (Frontend), Node.js / Express / TypeScript (Backend), Supabase / PostgreSQL (Database & RLS), Google APIs (OAuth2, Gmail v1, Google Sheets v4), Groq LLM API (`openai/gpt-oss-120b`), Playwright & Cheerio (Scraping & Analysis), Socket.IO (Real-Time Telemetry).

---

## Table of Contents
1. [Test Execution Taxonomy & Severity Classification](#1-test-execution-taxonomy--severity-classification)
2. [Module 1: User Authentication & OAuth2 Permissions](#2-module-1-user-authentication--oauth2-permissions)
3. [Module 2: Advanced Lead Scraping & Intelligence Engine](#3-module-2-advanced-lead-scraping--intelligence-engine)
4. [Module 3: Google Sheets CRM Integration & Cache Synchronization](#4-module-3-google-sheets-crm-integration--cache-synchronization)
5. [Module 4: AI Website Analysis Engine (Groq + Playwright)](#5-module-4-ai-website-analysis-engine-groq--playwright)
6. [Module 5: AI Cold Email Generation & Copywriting Engine](#6-module-5-ai-cold-email-generation--copywriting-engine)
7. [Module 6: Email Delivery Engine, Queue & Rate Guard (30s Delay / 24h Cooldown)](#7-module-6-email-delivery-engine-queue--rate-guard-30s-delay--24h-cooldown)
8. [Module 7: Email Tracking & Telemetry System (Opens & Clicks)](#8-module-7-email-tracking--telemetry-system-opens--clicks)
9. [Module 8: Gmail Inbox & Reply Monitoring Background Worker](#9-module-8-gmail-inbox--reply-monitoring-background-worker)
10. [Module 9: Automated Follow-Up Workflow](#10-module-9-automated-follow-up-workflow)
11. [Module 10: Meeting Scheduling & Calendly Integration](#11-module-10-meeting-scheduling--calendly-integration)
12. [Module 11: Pipeline Orchestrator (Automatic vs Manual Modes)](#12-module-11-pipeline-orchestrator-automatic-vs-manual-modes)
13. [Module 12: Real-time Telemetry & Frontend Dashboard UI](#13-module-12-real-time-telemetry--frontend-dashboard-ui)
14. [Module 13: Security, Authorization & Row-Level Security (RLS)](#14-module-13-security-authorization--row-level-security-rls)
15. [Module 14: System Resilience, Concurrency & Edge Cases](#15-module-14-system-resilience-concurrency--edge-cases)
16. [Production Deployment Pre-Flight Checklist](#16-production-deployment-pre-flight-checklist)

---

## 1. Test Execution Taxonomy & Severity Classification

### Severity Levels
- **P0 (Blocker):** Critical failure preventing core system operation (e.g., Auth failure, email queue leak, database crash, data corruption).
- **P1 (Critical):** Significant feature failure without a clean workaround (e.g., Scraper halting prematurely, Sheet sync failing, AI generation error).
- **P2 (Major):** Functionality impaired under specific edge cases or non-ideal network conditions.
- **P3 (Minor):** Cosmetic, telemetry discrepancy, or minor latency issues that do not disrupt workflow.

---

## 2. Module 1: User Authentication & OAuth2 Permissions

### Scope
Verifies Google OAuth2 flow, Supabase auth integration, required permission scopes (`gmail.send`, `gmail.readonly`, `gmail.modify`, `spreadsheets`), token persistence in `user_tokens`, and token refresh handling.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AUTH-001** | First-Time Google OAuth2 Sign-In | Unauthenticated user | 1. Click "Sign in with Google".<br>2. Grant all requested scopes (Gmail, Sheets, Profile). | Redirected to dashboard; session created in Supabase Auth; access token & refresh token upserted into `user_tokens`. | P0 | [ ] |
| **AUTH-002** | OAuth Scope Verification | New Google Account | Inspect consent screen scopes. | Must include:<br>- `https://www.googleapis.com/auth/gmail.send`<br>- `https://www.googleapis.com/auth/gmail.readonly`<br>- `https://www.googleapis.com/auth/gmail.modify`<br>- `https://www.googleapis.com/auth/spreadsheets`<br>- `openid`, `profile`, `email`. | P0 | [ ] |
| **AUTH-003** | Partial / Denied Scope Handling | User on OAuth consent screen | User unchecks one or more permissions (e.g., unchecks Gmail Send). | System detects missing permissions upon token validation, displays a warning toast prompting re-authentication with full permissions. | P1 | [ ] |
| **AUTH-004** | Automatic Access Token Refresh | Expired `google_access_token` (> 1 hr old) | Trigger an action requiring Google API (e.g., scrape to sheet or check replies). | `getAuthenticatedClient()` detects token expiration, invokes OAuth2 refresh flow using `google_refresh_token`, updates `user_tokens`, and proceeds without error. | P0 | [ ] |
| **AUTH-005** | Revoked Google App Permissions | User revokes access from Google Account Security | Trigger any Google API operation. | Backend catches `invalid_grant` error, cleans up invalid session, and prompts user to re-authenticate with a clear UI message. | P1 | [ ] |
| **AUTH-006** | Session Expiry & Protected Route Guard | Expired Supabase JWT | Navigate directly to `/` or trigger `/api/scraper/trigger`. | Next.js middleware redirects to `/login`; backend returns `401 Unauthorized`. | P0 | [ ] |
| **AUTH-007** | Concurrent Multi-Tab Login | User logged in on 2 browser tabs | Perform actions simultaneously on Tab A and Tab B. | Tokens and WebSocket rooms synchronize seamlessly without desync or duplicate auth inserts. | P2 | [ ] |

---

## 3. Module 2: Advanced Lead Scraping & Intelligence Engine

### Scope
Verifies Google Search dork generation across US, UK, and CA, Serper API integration, Cheerio & Playwright fallback crawling, JSON-LD structured data extraction, obfuscated email decoding (Cloudflare hex, regex, mailto), phone number extraction, deduplication, and scraper lifecycle controls.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCRP-001** | Multi-Country Dork Generation | Valid user session | Select countries: `United Kingdom`, `United States`, `Canada` with keyword `"Dentist"`. | Generates localized dorks using `COUNTRY_MAP` (e.g., `intext:"@gmail.com"`, `site:.co.uk`, `site:.ca`, `site:.com`). | P1 | [ ] |
| **SCRP-002** | Default Batch Execution | User clicks "Start Getting Leads" | Submit without custom inputs (uses 5 default keywords & 3 countries). | Backend creates campaign, initializes CRM sheet, and sequentially iterates through all query permutations. | P0 | [ ] |
| **SCRP-003** | Parallel Search & Playwright Extraction | Active scraper run | Scraper finds search result URLs. | Concurrently visits target URLs (up to max concurrency), fetches HTML, and checks sub-pages (`/contact`, `/about`, `/contact-us`). | P0 | [ ] |
| **SCRP-004** | Cloudflare Protected Email Decoding | Target website uses Cloudflare Email Obfuscation | Crawler encounters `<span data-cfemail="a8cbd1dcccd1e8...">`. | `decodeCloudflareEmail()` extracts and decodes the obfuscated hex string into the exact plain-text email address. | P1 | [ ] |
| **SCRP-005** | JSON-LD Structured Data Extraction | Target site has Schema.org JSON-LD | Crawl website with Schema.org `LocalBusiness` / `Organization`. | Extracts `company_name`, `telephone`, `email` from `<script type="application/ld+json">`. | P1 | [ ] |
| **SCRP-006** | Phone Number Normalization | Target site has varied phone formats | Crawl pages with `(555) 123-4567`, `+44 20 7946 0912`, `1-800-555-0199`. | Extracts and stores valid phone numbers matching country-specific regex while ignoring numeric noise (e.g., timestamps, zip codes). | P2 | [ ] |
| **SCRP-007** | Lead Deduplication (Same Campaign) | Search query returns same domain multiple times | Process 2 search results linking to `example.com/page1` and `example.com/page2`. | Normalizes domain, extracts email once, increments duplicate count, and does NOT insert duplicate row into CRM. | P0 | [ ] |
| **SCRP-008** | Cross-Campaign User Deduplication | Lead email already exists in Supabase `leads` table for user | Scrape a lead with an email already collected in an earlier campaign. | Supabase unique constraint `(user_id, email)` prevents duplicate DB insert; marked as duplicate in telemetry. | P1 | [ ] |
| **SCRP-009** | Scraper Pause Control | Scraper actively running | Click "Pause" button on frontend. | Active worker completes current pending page, updates status to `paused`, halts further search queries until resumed. | P1 | [ ] |
| **SCRP-010** | Scraper Resume Control | Scraper currently `paused` | Click "Resume" button on frontend. | Worker resumes execution from the exact paused query index without re-scraping completed keywords. | P1 | [ ] |
| **SCRP-011** | Scraper Cancel / Stop Control | Scraper currently `running` | Click "Cancel" / "Stop" button. | Active run flags `isCancelled = true`, cleans up Playwright browser instances, and sets status to `idle`. | P1 | [ ] |
| **SCRP-012** | Serper API Quota Exhaustion | Serper API returns HTTP 403 / 429 quota error | Run scraper with depleted Serper credits. | Emits `quota_exceeded` status over WebSocket, logs error clearly, and shows "Search API quota exceeded" alert banner on UI. | P0 | [ ] |
| **SCRP-013** | Anti-Bot & Captcha Wall Evasion | Target site returns Cloudflare 403 / Bot Block | Crawler accesses heavily protected site. | Playwright handles timeout gracefully, logs warning, skips gracefully without crashing worker process. | P2 | [ ] |
| **SCRP-014** | Invalid Domain / Timeout Resilience | Search result contains dead or unreachable domain | Scrape domain with DNS resolution failure or 30s timeout. | Timeout caught within 10s per page, skipped cleanly, continues to next candidate. | P2 | [ ] |

---

## 4. Module 3: Google Sheets CRM Integration & Cache Synchronization

### Scope
Verifies automatic sheet creation, 38-column standard header initialization, batch appending, atomic cell updates, in-memory caching to avoid Google API 60 req/min rate limit, and error recovery.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SHT-001** | Live CRM Sheet Creation | New campaign triggered | Trigger scraper. | Creates new Google Sheet named `Live CRM Tracker - {campaignId} - {YYYY-MM-DD}` in user's Google Drive. | P0 | [ ] |
| **SHT-002** | 38-Column Header Initialization | New sheet created | Inspect row 1 of newly created sheet. | Exactly matches `CRM_HEADERS` (A: Company Name -> AL: AI Website Analysis) with zero missing or misaligned columns. | P0 | [ ] |
| **SHT-003** | Real-Time Row Sync on Scrape | Scraper extracts valid lead | Complete extraction of a company lead. | Appends row with columns A-J populated, including status `Collected`, date, keyword, country, and query. | P0 | [ ] |
| **SHT-004** | Atomic Multi-Column Cell Updates | AI Analysis or Delivery stage updates row | Update status from `Pending` to `Completed` for Row 5. | Updates targeted ranges (e.g., Column K, L, M, AI) without overwriting adjacent columns or causing row shifts. | P0 | [ ] |
| **SHT-005** | Google Sheets Quota Guard (60 req/min) | Rapid read operations across dashboard | Multiple UI components request leads data simultaneously. | `leadsCache` and `campaignsCache` serve cached data within TTL, preventing `429 RESOURCE_EXHAUSTED` errors from Google. | P1 | [ ] |
| **SHT-006** | Cache Invalidation on Mutation | Data updated in Sheet | Update lead status via worker. | `invalidateSheetCache(spreadsheetId)` clears stale cache so subsequent reads reflect fresh data. | P1 | [ ] |
| **SHT-007** | Transient Google 503 / 429 Retry | Google Sheets API returns transient 503 | Backend sends batch update during Google API hiccup. | Retries with exponential backoff; if persistent, logs error and queues update without crashing server. | P1 | [ ] |
| **SHT-008** | User Deletes or Moves Sheet | User manually deletes the sheet in Google Drive | Trigger subsequent campaign stage. | API detects missing spreadsheet ID, logs descriptive warning, and prevents app crash. | P2 | [ ] |

---

## 5. Module 4: AI Website Analysis Engine (Groq + Playwright)

### Scope
Verifies website rendering for SPAs, text extraction & sanitization (capped at 3,500 chars), Groq LLM API integration (`openai/gpt-oss-120b`), design & UX flaw detection, and status updates.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AI-001** | Single / Batch Website Analysis | Leads with `ai_analysis_status = 'Pending'` | Trigger "Analyze Websites" stage. | Playwright loads target websites, extracts visible text, sends prompt to Groq. | P0 | [ ] |
| **AI-002** | SPA & Client-Side Rendered Sites | Target site is built with Next.js / React / Vue | Crawl SPA website with client-rendered markup. | Playwright waits for DOM network idle, extracting rendered text rather than empty root divs. | P1 | [ ] |
| **AI-003** | Input Sanitization & 3,500 Char Truncation | Target site contains 50,000 words of text | Send text to `analyzeWebsite()`. | Text sliced to first 3,500 chars before prompt creation to conserve tokens and prevent Groq context overflow. | P1 | [ ] |
| **AI-004** | Structured Insight Extraction | Normal business website | Evaluate Groq response. | Response provides 2-3 concise bullet points identifying real UX/design flaws, responsiveness gaps, or CTA weaknesses. | P1 | [ ] |
| **AI-005** | Groq API Timeout / Failure Fallback | Groq API unavailable or invalid API key | Trigger analysis during LLM outage. | Catches error, provides high-quality fallback summary ("Site looks basic and could benefit from modern redesign"), updates column K & AL. | P1 | [ ] |
| **AI-006** | AI Stage Pause & Stop Controls | AI Analysis running on 50 leads | Click "Pause" or "Stop" on AI Analysis stage. | Active loop cleanly breaks, releases Playwright browser instances, updates stage state to `paused` / `stopped`. | P1 | [ ] |

---

## 6. Module 5: AI Cold Email Generation & Copywriting Engine

### Scope
Verifies personalized email drafting based on website analysis, strict HTML formatting (`<p>`, `<b>`, `<i>`), anti-spam compliance, unique subject line generation, tracking pixel injection, and fallback copy.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **EML-001** | Personalized Cold Email Generation | Completed website analysis available | Trigger "Generate AI Emails" stage. | Groq produces clean JSON `{ "subject": "...", "body": "..." }` referencing company name and specific website observations. | P0 | [ ] |
| **EML-002** | HTML Tag Formatting Validation | Generated email body | Inspect HTML structure of generated body. | Uses strictly `<p>`, `<b>`, `<i>`, `<br>`, `<ul>`, `<li>` without unsupported tags or broken syntax. | P1 | [ ] |
| **EML-003** | Anti-Spam Compliance Check | Generated email body | Analyze subject and body text. | Subject is 4-7 words; no all-caps, no spam trigger words ("FREE MONEY", "ACT NOW"), natural consultative tone. | P1 | [ ] |
| **EML-004** | Open Tracking Pixel Injection | Lead ID provided (`campaignId__userId__rowIndex`) | Inspect final generated HTML body. | Suffixes `<img src=".../api/track/open/{leadId}" width="1" height="1" style="display:none;" />` to body. | P0 | [ ] |
| **EML-005** | Malformed LLM JSON Response Recovery | Groq returns non-JSON text or markdown block | Groq returns ```json ... ``` with trailing commas. | Parsing handles cleanup or catches syntax error, seamlessly invoking fallback email template with tracking pixel. | P1 | [ ] |
| **EML-006** | Special Characters & Entity Normalization | Business name contains `&`, `'`, `"`, or `<>` | Business name = `Johnson & O'Connor Dental`. | Subject and body cleanly decode `&amp;`, `&#39;`, `&quot;` without exposing raw HTML entity strings. | P2 | [ ] |

---

## 7. Module 6: Email Delivery Engine, Queue & Rate Guard (30s Delay / 24h Cooldown)

### Scope
Verifies per-user delivery queue isolation, 30-second delay between dispatches, 5 emails/day default limit, automatic 24-hour cooldown lock, Gmail API 403 / mailer-daemon bounce detection, and campaign auto-pausing.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DELV-001** | Single Email Dispatch via Gmail API | User authenticated with Gmail scope | Send email to valid recipient. | Email created as base64 RFC 2822 MIME message, sent via `gmail.users.messages.send()`, Sheet Column M -> `Sent`. | P0 | [ ] |
| **DELV-002** | 30-Second Rate Delay Verification | Campaign with 5 queued leads | Start campaign delivery. | Exactly 30 seconds delay between Email #1 and Email #2, logged and observable in queue telemetry. | P0 | [ ] |
| **DELV-003** | Daily Limit Enforcement (5 Emails/Day) | Daily limit set to 5 | Send 5 emails sequentially. | After 5th email, system blocks further sending, sets `isCooldownActive = true`, emits `email:limit_reached`. | P0 | [ ] |
| **DELV-004** | 24-Hour Cooldown Activation | 5th email sent successfully | Attempt to send a 6th email. | `canSend()` returns `{ allowed: false, reason: "Daily limit reached..." }`; blocks execution, sets status `daily_limit_reached`. | P0 | [ ] |
| **DELV-005** | Custom Rate Limit Configuration | User opens Sending Settings modal | Update daily limit to 10 and delay to 45s. | `accountSendingTracker.updateSettings()` saves config; queue respects new parameters immediately. | P1 | [ ] |
| **DELV-006** | Gmail 403 `dailyLimitExceeded` Detection | Gmail API throws 403 quota error | Dispatch email when Google account daily limit hit. | Classified as `ACCOUNT_SEND_LIMIT`, marks `isFatalForAccount = true`, activates 24h cooldown, pauses all active campaigns. | P0 | [ ] |
| **DELV-007** | User Queue Isolation | User A and User B running campaigns concurrently | Start delivery on both accounts simultaneously. | User A's queue and daily counter are completely isolated from User B's state in `userStates` Map. | P0 | [ ] |
| **DELV-008** | Skip Invalid / Already Sent Leads | Sheet contains rows with `N/A` email or `Sent` status | Start delivery. | Filter strictly skips `N/A`, missing emails, and previously sent leads, processing only pending valid leads. | P1 | [ ] |

---

## 8. Module 7: Email Tracking & Telemetry System (Opens & Clicks)

### Scope
Verifies invisible 1x1 GIF tracking pixel endpoint (`/api/track/open/:leadId`), link click redirect endpoint (`/api/track/click/:leadId?url=...`), composite ID parsing (`campaignId__userId__rowIndex`), atomic Sheet column updates (R, S, T, U, V, W), and real-time WebSocket notifications.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TRK-001** | First-Time Email Open Tracking | Email sent with tracking pixel | Recipient email client loads `/api/track/open/{leadId}`. | Returns 200 OK with 1x1 transparent GIF; updates Sheet (Open Status: `Opened`, Open Count: `1`, First/Last Open Time); emits `lead:opened`. | P0 | [ ] |
| **TRK-002** | Repeat Email Open Tracking | Email already opened once | Recipient opens email a 2nd and 3rd time. | Returns GIF immediately; increments Open Count to `2` and `3`; updates `Last Open Time` while preserving `First Open Time`. | P1 | [ ] |
| **TRK-003** | Link Click Tracking & 302 Redirect | Email contains wrapped tracking link | Recipient clicks `.../api/track/click/{leadId}?url=https://calendly.com/demo`. | Responds immediately with HTTP 302 redirect to destination URL; updates Sheet (Click Status: `Clicked`, Click Count: `+1`); emits `lead:clicked`. | P0 | [ ] |
| **TRK-004** | Missing Target URL Parameter | Invalid click request | Access `/api/track/click/{leadId}` without `?url=`. | Returns `400 Bad Request: Missing target URL` without throwing unhandled exception. | P2 | [ ] |
| **TRK-005** | Composite ID Format Parsing | Pixel loaded with `camp123__user456__7` | Pixel endpoint called with valid composite lead ID. | Correctly parses `campaignId`, `userId`, `rowIndex = 7`; updates row 7 in Google Sheet directly. | P0 | [ ] |
| **TRK-006** | Supabase Lead ID Fallback | Pixel loaded with standard UUID `c3f8...` | Pixel endpoint called with Supabase UUID. | Queries `public.leads` by UUID, updates `open_status` and `open_count` in PostgreSQL, emits WebSocket event. | P1 | [ ] |

---

## 9. Module 8: Gmail Inbox & Reply Monitoring Background Worker

### Scope
Verifies 30-second polling worker, fetching `is:unread` messages, classifying mailer-daemon bounce notifications vs real replies, sentiment analysis, generating contextual AI responses, and updating CRM columns.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RPLY-001** | Background Inbox Polling Cycle | Worker running | Check server logs every 30 seconds. | Polling iterates over all users with valid Google tokens, queries `users.messages.list(q: 'is:unread')`. | P0 | [ ] |
| **RPLY-002** | Mailer-Daemon Bounce Detection | Inbox receives "Delivery Status Notification (Failure)" or sending limit warning | Worker processes bounce message. | Identifies `mailer-daemon` / `reached a limit for sending mail`; triggers cooldown, pauses user's campaigns, emits `email:limit_reached`. | P0 | [ ] |
| **RPLY-003** | Real Prospect Reply Ingestion | Prospect replies: "Hi, how much does a redesign cost?" | Worker processes prospect email. | Marks message as read (`removeLabelIds: ['UNREAD']`), matches sender email to Sheet lead, updates Reply Status: `Reply Received`. | P0 | [ ] |
| **RPLY-004** | Contextual AI Auto-Reply Generation | Prospect expresses interest in web services | AI worker triggers response generation. | Generates consultative reply answering questions, offers Calendly link, updates AI Reply Status: `Replied`. | P1 | [ ] |
| **RPLY-005** | Unread-to-Read State Transition | 3 new unread emails in inbox | Worker finishes processing cycle. | All 3 messages modified with `UNREAD` label removed so they are never processed repeatedly on subsequent cycles. | P0 | [ ] |
| **RPLY-006** | Unmatched Sender Handling | Unrelated newsletter received in inbox | Worker receives email from unknown address. | Skips gracefully without modifying any campaign sheets or creating ghost leads. | P2 | [ ] |

---

## 10. Module 9: Automated Follow-Up Workflow

### Scope
Verifies follow-up scheduling, reply suppression checks, multi-sequence execution, and counter increments.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FOL-001** | Follow-Up Eligibility Filter | Sent leads with no reply after interval | Trigger "Run Follow-ups" stage. | Identifies leads where `Email Sent = 'Yes'` and `Reply Status != 'Reply Received'`, queues follow-up draft. | P0 | [ ] |
| **FOL-002** | Reply Suppression Safety Check | Lead replied 1 hour ago | Trigger follow-up cycle. | Follow-up is strictly suppressed; lead skipped to prevent emailing prospects who already replied. | P0 | [ ] |
| **FOL-003** | Follow-Up Dispatch & Sheet Sync | Eligible lead for Follow-up #1 | Send follow-up email via Gmail. | Updates Sheet Column AB -> `Sent`, Column AC (`Follow-up Count`) -> `1`, Column AD -> current timestamp. | P1 | [ ] |
| **FOL-004** | Max Follow-Up Limit (Cap at 3) | Lead has `Follow-up Count = 3` | Trigger follow-up cycle. | Lead excluded from future follow-up batches once maximum sequence depth reached. | P2 | [ ] |

---

## 11. Module 10: Meeting Scheduling & Calendly Integration

### Scope
Verifies meeting intent detection, Calendly link insertion, status progression (`Meeting Requested` -> `Calendly Booked`), and sales handoff notification.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **MEET-001** | Meeting Intent Detection | Prospect replies: "Let's set up a quick 10 min call this Thursday" | AI processes incoming email text. | AI classifies intent as `MEETING_REQUESTED`, generates response including Calendly booking URL. | P0 | [ ] |
| **MEET-002** | CRM Meeting Status Progression | Meeting intent confirmed | Update CRM Sheet. | Column AE updated to `Meeting Requested`, Column AF updated with Calendly link reference. | P1 | [ ] |
| **MEET-003** | Calendly Booking Webhook / Confirmation | Prospect completes Calendly booking | Booking confirmed event received. | Column AE updated to `Calendly Booked`; emits `lead:meeting_booked` to notify human sales rep for closing. | P1 | [ ] |

---

## 12. Module 11: Pipeline Orchestrator (Automatic vs Manual Modes)

### Scope
Verifies end-to-end automatic chaining vs manual step-by-step execution, mode inheritance, pause/resume/stop state machine, and race condition prevention.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ORCH-001** | Full Automatic Chaining Workflow | Global Mode = `Automatic` | Trigger scraper via "Start Getting Leads". | Automatically chains: Scraping -> Sheet Sync -> AI Analysis -> Email Gen -> Email Delivery -> Reply Monitor without manual intervention. | P0 | [ ] |
| **ORCH-002** | Manual Mode Stage-Gate Execution | Global Mode = `Manual` | Trigger scraper. | Scraping finishes, status transitions to `Ready for AI Analysis`; halts until user clicks "Run AI Analysis". | P0 | [ ] |
| **ORCH-003** | Per-Campaign Mode Override | Global Mode = `Automatic` | Set Campaign A mode to `Manual`. | Campaign A respects manual mode; other campaigns continue automatic execution. | P1 | [ ] |
| **ORCH-004** | Stage Pause Propagation | Active stage in progress | Call `/api/campaigns/:id/pause-stage`. | Orchestrator pauses target worker; downstream stages remain in hold state. | P1 | [ ] |
| **ORCH-005** | Stage Stop Without Cascade | Active stage in progress | Call `/api/campaigns/:id/stop-stage`. | Orchestrator aborts stage execution cleanly; does NOT trigger subsequent automated stages. | P1 | [ ] |
| **ORCH-006** | Duplicate Concurrent Execution Lock | Stage already `Running` | User clicks "Run Stage" button repeatedly. | Request ignored or returns 400 "Stage is already active", preventing duplicate worker instances. | P1 | [ ] |

---

## 13. Module 12: Real-time Telemetry & Frontend Dashboard UI

### Scope
Verifies WebSocket room join/leave events, progress bar metrics, terminal logs stream, data viewer modal pagination/search, rate guard modal, and responsive layouts.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **UI-001** | WebSocket User Room Connection | Authenticated session | Load dashboard in browser. | Socket connects, joins room `userId`, listens to `scraper:progress`, `scraper:log`, `email:sent`, `campaign:progress`. | P0 | [ ] |
| **UI-002** | Real-Time Terminal Log Stream | Scraper / AI Worker running | View terminal console on dashboard. | Logs stream in real time; auto-scrolls to bottom; retains last 200 log entries without memory leaks. | P1 | [ ] |
| **UI-003** | Live Metrics & Progress Counter | 100 keywords processing | Monitor Scraper tab. | Progress %, Websites Crawled, Emails Found, Valid/Invalid/Duplicate counters update in real time without page reload. | P1 | [ ] |
| **UI-004** | Lead Data Viewer Modal Pagination | Campaign with 150 leads | Open "View Leads" modal, change pages (1 -> 2 -> 3). | Fetches paginated leads (50 per page), updates table rows cleanly with accurate row indices. | P1 | [ ] |
| **UI-005** | Client-Side / Server-Side Search Filter | Leads table open | Type search query "dentist" or "gmail.com". | Filters table rows in real time matching company name, business name, email, or website. | P2 | [ ] |
| **UI-006** | Rate Guard Settings Modal | Click "Sending Settings" icon | View and modify Daily Limit and Send Delay. | Inputs validated (min 1, max 500); saves configuration; updates status badge (Active / Inactive). | P1 | [ ] |
| **UI-007** | Responsive Mobile Viewport (375px - 768px) | Open on mobile device / simulator | Resize viewport to 375px width. | Navigation tabs, stat cards, action buttons, and logs collapse cleanly into single-column responsive layout without horizontal overflow. | P2 | [ ] |

---

## 14. Module 13: Security, Authorization & Row-Level Security (RLS)

### Scope
Verifies Supabase RLS policies across `leads`, `user_tokens`, and `campaigns`, Express rate limiting, CORS configuration, and sensitive token protection.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-001** | Cross-Tenant Lead Data Isolation (RLS) | User A and User B exist in Supabase | User A queries `supabase.from('leads').select('*')`. | User A receives ONLY their own leads; User B's records are completely inaccessible via RLS policy `auth.uid() = user_id`. | P0 | [ ] |
| **SEC-002** | User Tokens Table RLS | User A authenticated | User A attempts to read or update User B's record in `user_tokens`. | RLS blocks query with 0 records or permission denied. | P0 | [ ] |
| **SEC-003** | Express API Rate Limiting (100 req/15min) | Client IP | Send 105 rapid requests to `/api/*` within 1 minute. | First 100 requests succeed; requests 101+ receive `429 Too Many Requests: Too many requests from this IP...`. | P1 | [ ] |
| **SEC-004** | CORS Protection | Request from unauthorized origin `http://malicious-site.com` | Send fetch request with CORS headers. | Request blocked by CORS policy; allowed origins strictly match `FRONTEND_URL`. | P1 | [ ] |
| **SEC-005** | Token Sanitization in Logs | Google API authentication error | Inspect server log outputs. | Bearer tokens, refresh tokens, and Groq API keys are NEVER logged in plaintext. | P0 | [ ] |

---

## 15. Module 14: System Resilience, Concurrency & Edge Cases

### Scope
Verifies server restart recovery, database connection drops, memory leak prevention in Playwright, and unexpected payload handling.

| Test ID | Test Scenario | Preconditions | Steps / Input | Expected Result | Severity | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-001** | Backend Process Crash & Auto-Restart | Server running under PM2 / Docker | Kill node process (`SIGTERM` / `SIGKILL`). | PM2 / Docker restarts process; background workers (`GmailMonitor`, `AIWorker`) re-initialize cleanly. | P0 | [ ] |
| **RES-002** | Playwright Browser Leak Prevention | Run 10 consecutive scraping / AI analysis jobs | Monitor system memory & active Chromium processes. | All Chromium instances close upon job completion or failure (`browser.close()`); memory returns to baseline. | P0 | [ ] |
| **RES-003** | Supabase Connection Drop Recovery | Database network disconnects momentarily | Trigger query during momentary DB blip. | Query throws retryable error; connection pool auto-reconnects on next request without requiring server restart. | P1 | [ ] |
| **RES-004** | Malformed Country / Keyword Payload | Post invalid payload to `/api/scraper/trigger` | Send `{ "countries": ["Mars"], "keywords": [] }`. | Server validation catches invalid countries, rejects with `400 No valid countries selected`, returns allowed list. | P2 | [ ] |
| **RES-005** | Zero Valid Leads Found in Scraping | Scraper searches obscure/invalid keyword | Scrape finishes with 0 emails found. | Orchestrator handles empty dataset gracefully, marks stage completed, avoids crashing downstream AI workers. | P1 | [ ] |

---

## 16. Production Deployment Pre-Flight Checklist

Before deploying the platform into production, verify each configuration requirement:

- [ ] **1. Environment Variables Configured:**
  - `PORT=5000` (or production port)
  - `NODE_ENV=production`
  - `FRONTEND_URL=https://your-production-domain.com`
  - `BACKEND_URL=https://api.your-production-domain.com`
  - `SUPABASE_URL=https://your-project.supabase.co`
  - `SUPABASE_SERVICE_ROLE_KEY=ey...`
  - `GROQ_API_KEY=gsk_...`
  - `SERPER_API_KEY=...` (or DuckDuckGo fallback enabled)
  - `GOOGLE_CLIENT_ID=...`
  - `GOOGLE_CLIENT_SECRET=...`
  - `GOOGLE_REDIRECT_URI=https://your-production-domain.com/auth/callback`

- [ ] **2. Google Cloud Console Configuration:**
  - OAuth 2.0 Client ID configured with exact production Authorized Javascript Origins & Redirect URIs.
  - OAuth Consent Screen published to Production (or target users added as test users).
  - Gmail API and Google Sheets API enabled in Google Cloud Console.

- [ ] **3. Supabase Migrations Applied:**
  - `20260716_create_leads_table.sql`
  - `20260716_create_user_tokens.sql`
  - `20260716_update_leads_ai_n8n.sql`
  - `20260821_add_lead_contact_phone.sql`
  - `20260822_create_campaigns_table.sql`
  - Row Level Security (RLS) active and tested on all tables.

- [ ] **4. Production Server & Browser Dependencies:**
  - Playwright Chromium binaries installed on server (`npx playwright install --with-deps chromium`).
  - Redis / In-memory queue limits verified.
  - SSL / TLS certificates active for both frontend and backend domains.
  - Health check endpoint `/api/health` returning `200 OK`.
