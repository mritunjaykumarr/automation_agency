# Production Readiness Audit Report

## System Status

**Not Ready for Production**

The application builds and the highest-risk local defects found during static review were fixed, but live end-to-end acceptance is blocked until provider credentials are rotated and supplied through a staging environment. The repository also still contains architectural and operational gaps that require verification before sending real email.

## Test Summary

- Total QA matrix cases: 91
- Passed: 4 local validation checks
- Failed: 0 after fixes
- Blocked: 91 live/integration cases requiring Google, Supabase, Serper, Groq, Gmail, Calendly, n8n, or controlled test accounts
- Skipped: 0

Local checks completed:

- Backend `npx tsc --noEmit`: passed
- Frontend `npm run build`: passed
- Frontend `get_errors` on touched files: passed
- `git diff --check`: passed

The existing frontend lint command remains failing on 45 pre-existing errors and 20 warnings across QA/test UI components. The production build still succeeds.

## P0 Issues

- Credentials were committed in `backend/.env`, including Groq, Calendly, Google OAuth, Supabase service-role, n8n webhook, and Serper values. Values were redacted locally and `.gitignore` was added, but the credentials must be revoked and regenerated in each provider. Git history must also be scrubbed if this repository has been shared.
- Live authentication, multi-user isolation, Google permissions, Google Sheets, Gmail sending, and production smoke testing were not executable after credential redaction. Do not treat local compilation as integration readiness.
- n8n contains no workflow files in the workspace, so the n8n sending path cannot be audited or validated.

## P1 Issues

- The original dashboard root used `overflow-hidden`, preventing normal document scrolling during long runs. It now uses horizontal-only overflow containment.
- AI pause/stop controls looked up the wrong key. Workers stored controls as `${campaignId}-analysis` and `${campaignId}-generation`, while stop used only `campaignId`; pause/stop therefore did not control active AI work. The lookup is corrected and duplicate starts are ignored.
- Automatic stage transitions could race a stop request. Completion handlers now refuse to chain when the campaign stage has been marked stopped.
- The crawler only rejected `localhost`; it did not reliably block private IP ranges, metadata hosts, DNS-resolved internal addresses, credentials-bearing URLs, or unsafe subresources/redirects. URL resolution checks and Playwright request interception were added.
- Tracking endpoints reset open/click counts to `1` and overwrote first-open time. They now read the current Sheet row and increment counters while preserving the first-open timestamp.
- Scraper `maxPages` and `concurrency` were user-controlled without bounds. They are now clamped to 1-10 pages and 1-5 workers.
- Scraping previously continued after CRM Sheet creation failed, risking a successful-looking run with no source-of-truth storage. It now fails closed and emits an error.

## P2 Issues

- Frontend API URLs are hardcoded to `http://localhost:5000` in several screens instead of consistently using the configured backend environment variable.
- Frontend lint has substantial existing debt: explicit `any`, unescaped JSX entities, unused imports, and hook dependency warnings.
- The QA diagnostic controller uses the service-role Supabase client to inspect tenant tables; its results are not an independent RLS test.
- Google Sheet tracking updates use read-then-write increments, which can still lose events under concurrent opens/clicks. A server-side atomic event ledger or serialized update mechanism is needed.
- Sending counters, cooldowns, queue state, and pipeline state are primarily in memory. Process restart loses active queue/control state and cannot satisfy restart recovery requirements.
- Campaign and lead authorization relies largely on the authenticated user's Google token and Sheet access. Direct campaign-id authorization should be enforced consistently before every stage mutation.
- The AI prompt embeds scraped website text without an explicit untrusted-content delimiter/instruction hierarchy and has broad fallback copy. Prompt-injection tests remain required.
- Email generation and reply handling contain hardcoded business identity, portfolio, and Calendly fallback values that should be tenant-configured.

## Bugs Fixed

- Dashboard vertical scrolling restored while preserving horizontal clipping.
- Gmail OAuth scope now includes `gmail.modify` in login and callback token metadata.
- AI stage duplicate execution guard added.
- AI pause/stop control keying corrected.
- Post-stop automatic chaining guard added.
- Tracking redirect limited to valid HTTP(S) URLs.
- Tracking open/click counts made cumulative.
- SSRF protections added for private IPv4, loopback, link-local, private IPv6, metadata hostnames, DNS resolution, unsafe redirects, and subresources.
- Scraper resource limits added.
- CRM creation failure now stops the scraper rather than continuing without storage.
- Committed environment values replaced with placeholders and local env files added to `.gitignore`.

## Remaining Issues

- No controlled two-account OAuth test was run.
- No live Sheet/Drive/Gmail/Serper/Groq/Calendly test was run.
- No real 200+ keyword scrape was run.
- No controlled email dispatch was run; this was intentionally avoided for safety.
- No browser E2E or mobile scroll test was available in the repository test scripts.
- No restart, worker recovery, duplicate webhook, or concurrent multi-process test was run.
- No n8n workflow was present to inspect.

## Security Findings

- **Critical:** exposed secrets were present in a tracked environment file. Rotate all affected secrets immediately; redaction in the working tree does not revoke them.
- **High fixed:** SSRF boundary was incomplete. The crawler now checks DNS-resolved addresses and Playwright requests.
- **High remaining:** tracking composite IDs contain campaign/user/row identity and are accepted without a signed token. An attacker who guesses an ID may cause writes or event emission. Replace composite IDs with signed, expiring tracking tokens.
- **Medium remaining:** tracking endpoints are intentionally public, but need rate limiting and event deduplication.
- **Medium remaining:** production CORS and backend URLs depend on environment configuration and fall back to localhost defaults.

## Performance Findings

- Scraper crawl concurrency is bounded at five query workers and three site pages per batch after the fix.
- Playwright browser cleanup exists in `finally` blocks, but long-run memory and orphan-process behavior remain unmeasured.
- Google Sheet caching exists, but cache invalidation and read-then-write counters can create stale or lost telemetry under concurrent activity.
- In-memory queues and workers are not restart-safe and are unsuitable for multi-instance deployment without a durable queue/lock.

## Integration Status

- Google OAuth: **Not validated; credentials redacted and `gmail.modify` scope fixed locally**
- Google Drive: **Not validated**
- Google Sheets: **Not validated; local source-of-truth paths statically traced**
- Serper: **Not validated**
- Playwright: **Static hardening applied; live crawl not validated**
- Groq: **Not validated; prompt-injection and malformed-response tests pending**
- Gmail: **Not validated; controlled recipient test required**
- n8n: **Blocked; no workflow files present**
- Calendly: **Not validated; hardcoded fallback remains**
- Socket.IO: **Static room wiring found; reconnect and refresh reconstruction not validated**

## Production Blockers

1. Rotate every credential exposed in the old `backend/.env`, then provide a staging-only environment through a secret manager or ignored local file.
2. Run the 91-case QA matrix against two isolated Google accounts and controlled recipients.
3. Replace in-memory queue/control state with durable jobs and locks before multi-instance deployment.
4. Add signed tracking tokens and atomic event persistence.
5. Provide and audit the actual n8n workflows, or remove the n8n branch and use the directly authenticated Gmail provider.
6. Resolve the remaining hardcoded tenant identity and Calendly fallback behavior.

## Recommended Next Steps

1. Revoke and regenerate all leaked provider credentials.
2. Add a `.env.example` with required variables and deployment-specific validation.
3. Build automated unit tests for SSRF URL classification, stage state transitions, tracking counters, and duplicate start/stop behavior.
4. Add Playwright browser tests for scroll behavior before/during/after scraping and for Socket.IO reconnect/refresh recovery.
5. Add staging integration tests for OAuth refresh/revocation, Sheet mutations, Gmail quota errors, reply handling, follow-ups, Calendly webhooks, and two-user isolation.
6. Move queue, cooldown, idempotency, and stage locks to durable storage before production traffic.
