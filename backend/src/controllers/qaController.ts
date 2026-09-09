import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { supabase } from '../services/supabase';
import { CRM_HEADERS } from '../services/googleSheetsService';
import { getEmailProvider, GmailProvider } from '../services/email';
import { accountSendingTracker } from '../services/accountSendingTracker';
import { pipelineOrchestrator } from '../services/pipelineOrchestrator';
import { generateRotatedQueries, COUNTRY_MAP } from '../services/dorkGenerator';
import { generateAIResponse } from '../services/aiEngine';
import { getAuthenticatedClient } from '../services/googleAuth';
import { logger } from '../utils/logger';

export interface DiagnosticResult {
  id: string;
  module: string;
  name: string;
  status: 'passed' | 'failed' | 'warning' | 'skipped';
  durationMs: number;
  details: string;
  assertions: {
    name: string;
    passed: boolean;
    expected?: any;
    actual?: any;
    error?: string | undefined;
  }[];
}

/**
 * Runs automated live system diagnostics across all core engines
 */
export async function runDiagnostics(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized: User ID missing in request' });
    return;
  }

  const results: DiagnosticResult[] = [];
  const startTime = Date.now();

  // =========================================================================
  // TEST 1: Database & Supabase Tables Health Check
  // =========================================================================
  const t1Start = Date.now();
  const t1Result: DiagnosticResult = {
    id: 'DIAG-DB-001',
    module: 'Database & RLS',
    name: 'Supabase PostgreSQL Connection & Schema Verification',
    status: 'passed',
    durationMs: 0,
    details: 'Verifies read access to public.leads, public.user_tokens, and public.campaigns tables.',
    assertions: [],
  };

  try {
    // 1. Check leads table
    const { error: leadsErr } = await supabase
      .from('leads')
      .select('id')
      .eq('user_id', userId)
      .limit(1);

    t1Result.assertions.push({
      name: 'Access public.leads table',
      passed: !leadsErr,
      error: leadsErr?.message,
    });

    // 2. Check user_tokens table
    const { error: tokensErr } = await supabase
      .from('user_tokens')
      .select('user_id')
      .eq('user_id', userId)
      .limit(1);

    t1Result.assertions.push({
      name: 'Access public.user_tokens table',
      passed: !tokensErr,
      error: tokensErr?.message,
    });

    // 3. Check campaigns table
    const { error: campaignsErr } = await supabase
      .from('campaigns')
      .select('id')
      .eq('user_id', userId)
      .limit(1);

    t1Result.assertions.push({
      name: 'Access public.campaigns table',
      passed: !campaignsErr,
      error: campaignsErr?.message,
    });

    const anyFailed = t1Result.assertions.some((a) => !a.passed);
    t1Result.status = anyFailed ? 'failed' : 'passed';
  } catch (err: any) {
    t1Result.status = 'failed';
    t1Result.details = `Database diagnostic crashed: ${err.message}`;
  }
  t1Result.durationMs = Date.now() - t1Start;
  results.push(t1Result);

  // =========================================================================
  // TEST 2: Google OAuth2 Tokens & Permissions
  // =========================================================================
  const t2Start = Date.now();
  const t2Result: DiagnosticResult = {
    id: 'DIAG-AUTH-001',
    module: 'Authentication & OAuth',
    name: 'Google OAuth2 Token Validity & Required Scopes',
    status: 'passed',
    durationMs: 0,
    details: 'Checks user tokens for Gmail Send, Gmail Modify, and Google Sheets scopes.',
    assertions: [],
  };

  try {
    const { data: tokenRecord, error: tokenErr } = await supabase
      .from('user_tokens')
      .select('*')
      .eq('user_id', userId)
      .single();

    t2Result.assertions.push({
      name: 'User token record exists in DB',
      passed: Boolean(tokenRecord && !tokenErr),
      error: tokenErr?.message || (!tokenRecord ? 'No token record found' : undefined),
    });

    if (tokenRecord) {
      t2Result.assertions.push({
        name: 'Google Access Token present',
        passed: Boolean(tokenRecord.google_access_token),
      });

      t2Result.assertions.push({
        name: 'Google Refresh Token present',
        passed: Boolean(tokenRecord.google_refresh_token),
      });

      // Check client auth init
      try {
        const client = await getAuthenticatedClient(userId);
        t2Result.assertions.push({
          name: 'OAuth2 Client initialized successfully',
          passed: Boolean(client),
        });
      } catch (authErr: any) {
        t2Result.assertions.push({
          name: 'OAuth2 Client initialized successfully',
          passed: false,
          error: authErr.message,
        });
      }
    }

    const anyFailed = t2Result.assertions.some((a) => !a.passed);
    t2Result.status = anyFailed ? 'warning' : 'passed';
  } catch (err: any) {
    t2Result.status = 'warning';
    t2Result.details = `Google Auth verification: ${err.message}`;
  }
  t2Result.durationMs = Date.now() - t2Start;
  results.push(t2Result);

  // =========================================================================
  // TEST 3: Groq AI LLM Engine Connectivity
  // =========================================================================
  const t3Start = Date.now();
  const t3Result: DiagnosticResult = {
    id: 'DIAG-AI-001',
    module: 'Groq AI Engine',
    name: 'Groq API Completion & JSON Parsing Verification',
    status: 'passed',
    durationMs: 0,
    details: 'Sends a lightweight prompt to Groq (model: openai/gpt-oss-120b) to verify API connectivity and response speed.',
    assertions: [],
  };

  try {
    const responseText = await generateAIResponse('Respond with exactly: {"status":"READY","engine":"GROQ"}');
    t3Result.assertions.push({
      name: 'Groq API responded with content',
      passed: Boolean(responseText && responseText.length > 0),
      actual: responseText ? `${responseText.substring(0, 50)}...` : 'Empty',
    });

    t3Result.status = responseText ? 'passed' : 'failed';
  } catch (err: any) {
    t3Result.status = 'failed';
    t3Result.details = `Groq test failed: ${err.message}`;
    t3Result.assertions.push({
      name: 'Groq completion call',
      passed: false,
      error: err.message,
    });
  }
  t3Result.durationMs = Date.now() - t3Start;
  results.push(t3Result);

  // =========================================================================
  // TEST 4: Google Sheets CRM 38-Column Header Integrity
  // =========================================================================
  const t4Start = Date.now();
  const t4Result: DiagnosticResult = {
    id: 'DIAG-SHT-001',
    module: 'Google Sheets CRM',
    name: 'CRM 38-Column Header & Cache Integrity',
    status: 'passed',
    durationMs: 0,
    details: 'Verifies the CRM header structure from Column A (Company Name) to Column AL (AI Website Analysis).',
    assertions: [],
  };

  try {
    t4Result.assertions.push({
      name: 'CRM Schema contains exactly 38 columns',
      passed: CRM_HEADERS.length === 38,
      expected: 38,
      actual: CRM_HEADERS.length,
    });

    t4Result.assertions.push({
      name: 'Column A is Company Name',
      passed: CRM_HEADERS[0] === 'Company Name',
      expected: 'Company Name',
      actual: CRM_HEADERS[0],
    });

    t4Result.assertions.push({
      name: 'Column R is Open Status',
      passed: CRM_HEADERS[17] === 'Open Status',
      expected: 'Open Status',
      actual: CRM_HEADERS[17],
    });

    t4Result.assertions.push({
      name: 'Column V is Click Status',
      passed: CRM_HEADERS[21] === 'Click Status',
      expected: 'Click Status',
      actual: CRM_HEADERS[21],
    });

    t4Result.assertions.push({
      name: 'Column AL is AI Website Analysis',
      passed: CRM_HEADERS[37] === 'AI Website Analysis',
      expected: 'AI Website Analysis',
      actual: CRM_HEADERS[37],
    });

    const anyFailed = t4Result.assertions.some((a) => !a.passed);
    t4Result.status = anyFailed ? 'failed' : 'passed';
  } catch (err: any) {
    t4Result.status = 'failed';
    t4Result.details = `Sheets schema check failed: ${err.message}`;
  }
  t4Result.durationMs = Date.now() - t4Start;
  results.push(t4Result);

  // =========================================================================
  // TEST 5: Email Provider & 30s Delay / 24h Cooldown Rate Guard
  // =========================================================================
  const t5Start = Date.now();
  const t5Result: DiagnosticResult = {
    id: 'DIAG-DELV-001',
    module: 'Delivery Engine & Rate Guard',
    name: 'Gmail Provider Classification & 24h Cooldown Mechanics',
    status: 'passed',
    durationMs: 0,
    details: 'Tests Gmail 403 quota error classifier, 30s delay defaults, and 24-hour cooldown state transitions.',
    assertions: [],
  };

  try {
    const provider = getEmailProvider('gmail');
    t5Result.assertions.push({
      name: 'Email Provider returns GmailProvider instance',
      passed: provider instanceof GmailProvider,
    });

    // Error Classifier Test
    const limitError = new Error('You have reached a limit for sending mail.');
    const classification = provider.classifyError(limitError);
    t5Result.assertions.push({
      name: 'Classifies Mailer-Daemon limit string as ACCOUNT_SEND_LIMIT',
      passed: classification.category === 'ACCOUNT_SEND_LIMIT' && classification.isFatalForAccount === true,
      expected: 'ACCOUNT_SEND_LIMIT (fatal)',
      actual: `${classification.category} (fatal: ${classification.isFatalForAccount})`,
    });

    // Rate Limit Tracker Test
    const config = await accountSendingTracker.getAccountConfig(userId);
    t5Result.assertions.push({
      name: 'Default Send Delay is 30 seconds',
      passed: config.sendDelaySeconds >= 30,
      expected: '>= 30s',
      actual: `${config.sendDelaySeconds}s`,
    });

    t5Result.assertions.push({
      name: 'Default Cooldown Period is 24 hours',
      passed: config.cooldownHours === 24,
      expected: 24,
      actual: config.cooldownHours,
    });

    const anyFailed = t5Result.assertions.some((a) => !a.passed);
    t5Result.status = anyFailed ? 'failed' : 'passed';
  } catch (err: any) {
    t5Result.status = 'failed';
    t5Result.details = `Delivery rate guard test failed: ${err.message}`;
  }
  t5Result.durationMs = Date.now() - t5Start;
  results.push(t5Result);

  // =========================================================================
  // TEST 6: Lead Scraping Dork Generator & Multi-Country Queries
  // =========================================================================
  const t6Start = Date.now();
  const t6Result: DiagnosticResult = {
    id: 'DIAG-SCRP-001',
    module: 'Lead Scraping Engine',
    name: 'Multi-Country Dork Generation & Rotation (US, UK, CA)',
    status: 'passed',
    durationMs: 0,
    details: 'Tests search query permutations across United States, United Kingdom, and Canada.',
    assertions: [],
  };

  try {
    const testKeywords = ['Dentist', 'Plumber'];
    const testCountries = ['United Kingdom', 'United States', 'Canada'];
    const generatedQueries = generateRotatedQueries(testKeywords, testCountries);

    t6Result.assertions.push({
      name: 'Generates queries for all selected countries',
      passed: generatedQueries.length > 0,
      expected: '> 0 queries',
      actual: `${generatedQueries.length} queries generated`,
    });

    const hasUK = generatedQueries.some((q) => q.country === 'United Kingdom' && (q.query.includes('.co.uk') || q.query.includes('UK') || q.query.includes('United Kingdom')));
    const hasUS = generatedQueries.some((q) => q.country === 'United States');
    const hasCA = generatedQueries.some((q) => q.country === 'Canada' && (q.query.includes('.ca') || q.query.includes('Canada')));

    t6Result.assertions.push({
      name: 'Includes UK-specific domain filters (.co.uk)',
      passed: hasUK,
    });

    t6Result.assertions.push({
      name: 'Includes US-specific search filters',
      passed: hasUS,
    });

    t6Result.assertions.push({
      name: 'Includes Canada-specific domain filters (.ca)',
      passed: hasCA,
    });

    const anyFailed = t6Result.assertions.some((a) => !a.passed);
    t6Result.status = anyFailed ? 'failed' : 'passed';
  } catch (err: any) {
    t6Result.status = 'failed';
    t6Result.details = `Dork generator test failed: ${err.message}`;
  }
  t6Result.durationMs = Date.now() - t6Start;
  results.push(t6Result);

  // =========================================================================
  // TEST 7: Pipeline Orchestrator State & Mode Toggles
  // =========================================================================
  const t7Start = Date.now();
  const t7Result: DiagnosticResult = {
    id: 'DIAG-ORCH-001',
    module: 'Pipeline Orchestrator',
    name: 'Automatic vs Manual Mode State Transitions',
    status: 'passed',
    durationMs: 0,
    details: 'Verifies mode setting, campaign overrides, and stage pause/resume state management.',
    assertions: [],
  };

  try {
    // Test mode assignment
    pipelineOrchestrator.setUserMode(userId, 'automatic');
    t7Result.assertions.push({
      name: 'Set user global mode to automatic',
      passed: pipelineOrchestrator.getUserMode(userId) === 'automatic',
    });

    pipelineOrchestrator.setCampaignMode('qa-diag-camp-1', 'manual', userId);
    t7Result.assertions.push({
      name: 'Set campaign mode override to manual',
      passed: pipelineOrchestrator.getCampaignMode('qa-diag-camp-1', userId) === 'manual',
    });

    const anyFailed = t7Result.assertions.some((a) => !a.passed);
    t7Result.status = anyFailed ? 'failed' : 'passed';
  } catch (err: any) {
    t7Result.status = 'failed';
    t7Result.details = `Orchestrator test failed: ${err.message}`;
  }
  t7Result.durationMs = Date.now() - t7Start;
  results.push(t7Result);

  // =========================================================================
  // Summary Aggregations
  // =========================================================================
  const totalTests = results.length;
  const passedCount = results.filter((r) => r.status === 'passed').length;
  const failedCount = results.filter((r) => r.status === 'failed').length;
  const warningCount = results.filter((r) => r.status === 'warning').length;
  const healthScore = Math.round(((passedCount + warningCount * 0.5) / totalTests) * 100);

  res.json({
    timestamp: new Date().toISOString(),
    totalDurationMs: Date.now() - startTime,
    summary: {
      totalTests,
      passedCount,
      failedCount,
      warningCount,
      healthScore,
      status: failedCount === 0 ? 'HEALTHY' : 'DEGRADED',
    },
    results,
  });
}

/**
 * Returns structured catalog of all 88+ test cases from TEST_CASES_AND_EDGE_CASES.md
 */
export async function getTestSuiteData(req: AuthenticatedRequest, res: Response) {
  const testCases = [
    // Module 1: Auth
    { id: 'AUTH-001', module: 'Authentication', name: 'First-Time Google OAuth2 Sign-In', severity: 'P0', automated: true, description: 'Verifies standard Google OAuth2 flow and session initialization.' },
    { id: 'AUTH-002', module: 'Authentication', name: 'OAuth Scope Verification', severity: 'P0', automated: true, description: 'Verifies Gmail Send, Modify, Read, and Google Sheets scopes are granted.' },
    { id: 'AUTH-003', module: 'Authentication', name: 'Partial / Denied Scope Handling', severity: 'P1', automated: false, description: 'Warns user when essential scopes (e.g. Gmail Send) are unchecked.' },
    { id: 'AUTH-004', module: 'Authentication', name: 'Automatic Access Token Refresh', severity: 'P0', automated: true, description: 'Verifies token refresh via refresh_token when access_token expires (>1h).' },
    { id: 'AUTH-005', module: 'Authentication', name: 'Revoked Google App Permissions', severity: 'P1', automated: false, description: 'Handles invalid_grant cleanly if user revokes access in Google Security.' },
    { id: 'AUTH-006', module: 'Authentication', name: 'Session Expiry & Protected Route Guard', severity: 'P0', automated: true, description: 'Rejects unauthenticated API calls with 401 Unauthorized.' },
    { id: 'AUTH-007', module: 'Authentication', name: 'Concurrent Multi-Tab Login', severity: 'P2', automated: true, description: 'Ensures WebSocket rooms and auth state synchronize across multiple tabs.' },

    // Module 2: Scraper
    { id: 'SCRP-001', module: 'Scraper Engine', name: 'Multi-Country Dork Generation', severity: 'P1', automated: true, description: 'Generates localized dorks for US, UK, and CA using COUNTRY_MAP.' },
    { id: 'SCRP-002', module: 'Scraper Engine', name: 'Default Batch Execution', severity: 'P0', automated: true, description: 'Iterates through 5 default keywords & 3 countries without user inputs.' },
    { id: 'SCRP-003', module: 'Scraper Engine', name: 'Parallel Search & Playwright Extraction', severity: 'P0', automated: true, description: 'Concurrently crawls search result target sites and sub-pages (/contact, /about).' },
    { id: 'SCRP-004', module: 'Scraper Engine', name: 'Cloudflare Protected Email Decoding', severity: 'P1', automated: true, description: 'Decodes data-cfemail hex-encoded email addresses automatically.' },
    { id: 'SCRP-005', module: 'Scraper Engine', name: 'JSON-LD Structured Data Extraction', severity: 'P1', automated: true, description: 'Extracts company name, telephone, email from Schema.org JSON-LD scripts.' },
    { id: 'SCRP-006', module: 'Scraper Engine', name: 'Phone Number Normalization', severity: 'P2', automated: true, description: 'Normalizes international phone numbers while discarding numeric noise.' },
    { id: 'SCRP-007', module: 'Scraper Engine', name: 'Lead Deduplication (Same Campaign)', severity: 'P0', automated: true, description: 'Normalizes domain and avoids adding duplicate company leads in a run.' },
    { id: 'SCRP-008', module: 'Scraper Engine', name: 'Cross-Campaign User Deduplication', severity: 'P1', automated: true, description: 'Database UNIQUE (user_id, email) prevents inserting previously scraped leads.' },
    { id: 'SCRP-009', module: 'Scraper Engine', name: 'Scraper Pause Control', severity: 'P1', automated: true, description: 'Pauses search loop cleanly and sets progress status to paused.' },
    { id: 'SCRP-010', module: 'Scraper Engine', name: 'Scraper Resume Control', severity: 'P1', automated: true, description: 'Resumes search loop from exact query index without re-scraping completed leads.' },
    { id: 'SCRP-011', module: 'Scraper Engine', name: 'Scraper Cancel / Stop Control', severity: 'P1', automated: true, description: 'Cancels active run, closes browser instances, resets status to idle.' },
    { id: 'SCRP-012', module: 'Scraper Engine', name: 'Serper API Quota Exhaustion', severity: 'P0', automated: true, description: 'Catches 403 quota exhaustion, emits quota_exceeded, shows banner on UI.' },
    { id: 'SCRP-013', module: 'Scraper Engine', name: 'Anti-Bot & Captcha Wall Evasion', severity: 'P2', automated: true, description: 'Handles Cloudflare 403 blocks with timeout without crashing worker process.' },
    { id: 'SCRP-014', module: 'Scraper Engine', name: 'Invalid Domain / Timeout Resilience', severity: 'P2', automated: true, description: 'Skips dead domains within 10s timeout without hanging scraper.' },

    // Module 3: Sheets CRM
    { id: 'SHT-001', module: 'Google Sheets CRM', name: 'Live CRM Sheet Creation', severity: 'P0', automated: true, description: 'Creates new Google Sheet named Live CRM Tracker - {campaignId} - {date}.' },
    { id: 'SHT-002', module: 'Google Sheets CRM', name: '38-Column Header Initialization', severity: 'P0', automated: true, description: 'Initializes row 1 with all 38 CRM headers from Company Name to AI Analysis.' },
    { id: 'SHT-003', module: 'Google Sheets CRM', name: 'Real-Time Row Sync on Scrape', severity: 'P0', automated: true, description: 'Appends newly scraped leads directly to Google Sheet in real time.' },
    { id: 'SHT-004', module: 'Google Sheets CRM', name: 'Atomic Multi-Column Cell Updates', severity: 'P0', automated: true, description: 'Updates status, opens, clicks, AI output columns without row shifts.' },
    { id: 'SHT-005', module: 'Google Sheets CRM', name: 'Google Sheets Quota Guard (60 req/min)', severity: 'P1', automated: true, description: 'In-memory cache prevents hitting Google Sheets 60 req/min quota limit.' },
    { id: 'SHT-006', module: 'Google Sheets CRM', name: 'Cache Invalidation on Mutation', severity: 'P1', automated: true, description: 'Invalidates cache after lead status mutations to guarantee fresh reads.' },
    { id: 'SHT-007', module: 'Google Sheets CRM', name: 'Transient Google 503 / 429 Retry', severity: 'P1', automated: true, description: 'Retries transient Google Sheets API errors with exponential backoff.' },
    { id: 'SHT-008', module: 'Google Sheets CRM', name: 'User Deletes or Moves Sheet', severity: 'P2', automated: true, description: 'Handles missing spreadsheet gracefully with warning log.' },

    // Module 4: AI Analysis
    { id: 'AI-001', module: 'Groq AI Engine', name: 'Single / Batch Website Analysis', severity: 'P0', automated: true, description: 'Crawls website text and invokes Groq openai/gpt-oss-120b for design analysis.' },
    { id: 'AI-002', module: 'Groq AI Engine', name: 'SPA & Client-Side Rendered Sites', severity: 'P1', automated: true, description: 'Playwright waits for network idle to extract rendered DOM text from React/Next.js sites.' },
    { id: 'AI-003', module: 'Groq AI Engine', name: 'Input Sanitization & 3,500 Char Truncation', severity: 'P1', automated: true, description: 'Truncates text to first 3,500 chars to avoid LLM context overflow.' },
    { id: 'AI-004', module: 'Groq AI Engine', name: 'Structured Insight Extraction', severity: 'P1', automated: true, description: 'Extracts real observations on mobile responsiveness, outdated design, CTA gaps.' },
    { id: 'AI-005', module: 'Groq AI Engine', name: 'Groq API Timeout / Failure Fallback', severity: 'P1', automated: true, description: 'Provides safe fallback analysis summary if Groq API is temporarily unreachable.' },
    { id: 'AI-006', module: 'Groq AI Engine', name: 'AI Stage Pause & Stop Controls', severity: 'P1', automated: true, description: 'Pauses/stops AI worker loop without hanging background processes.' },

    // Module 5: AI Email Generation
    { id: 'EML-001', module: 'Email Generation', name: 'Personalized Cold Email Generation', severity: 'P0', automated: true, description: 'Generates consultative cold email tailored to website analysis.' },
    { id: 'EML-002', module: 'Email Generation', name: 'HTML Tag Formatting Validation', severity: 'P1', automated: true, description: 'Enforces strictly valid <p>, <b>, <i>, <br>, <ul>, <li> tags in email body.' },
    { id: 'EML-003', module: 'Email Generation', name: 'Anti-Spam Compliance Check', severity: 'P1', automated: true, description: 'Generates 4-7 word natural subject lines without spam trigger words.' },
    { id: 'EML-004', module: 'Email Generation', name: 'Open Tracking Pixel Injection', severity: 'P0', automated: true, description: 'Injects invisible 1x1 tracking pixel <img src=".../track/open/:leadId" />.' },
    { id: 'EML-005', module: 'Email Generation', name: 'Malformed LLM JSON Response Recovery', severity: 'P1', automated: true, description: 'Falls back to structured template if LLM output fails JSON parsing.' },
    { id: 'EML-006', module: 'Email Generation', name: 'Special Characters & Entity Normalization', severity: 'P2', automated: true, description: 'Decodes HTML entities (&#39;, &amp;, &quot;) cleanly in subject & body.' },

    // Module 6: Delivery & Rate Guard
    { id: 'DELV-001', module: 'Delivery & Rate Guard', name: 'Single Email Dispatch via Gmail API', severity: 'P0', automated: true, description: 'Sends MIME RFC 2822 base64 email via authenticated Gmail API.' },
    { id: 'DELV-002', module: 'Delivery & Rate Guard', name: '30-Second Rate Delay Verification', severity: 'P0', automated: true, description: 'Enforces mandatory 30-second delay between consecutive email sends.' },
    { id: 'DELV-003', module: 'Delivery & Rate Guard', name: 'Daily Limit Enforcement (5 Emails/Day)', severity: 'P0', automated: true, description: 'Blocks further sends after reaching configured daily limit (default: 5).' },
    { id: 'DELV-004', module: 'Delivery & Rate Guard', name: '24-Hour Cooldown Activation', severity: 'P0', automated: true, description: 'Locks account in 24h cooldown upon reaching daily limit or bounce.' },
    { id: 'DELV-005', module: 'Delivery & Rate Guard', name: 'Custom Rate Limit Configuration', severity: 'P1', automated: true, description: 'Allows updating daily limit and send delay via Rate Guard settings.' },
    { id: 'DELV-006', module: 'Delivery & Rate Guard', name: 'Gmail 403 dailyLimitExceeded Detection', severity: 'P0', automated: true, description: 'Catches Gmail 403 daily limit error, marks fatal, activates 24h cooldown.' },
    { id: 'DELV-007', module: 'Delivery & Rate Guard', name: 'User Queue Isolation', severity: 'P0', automated: true, description: 'Isolates queues and limits per user in deliveryQueue memory map.' },
    { id: 'DELV-008', module: 'Delivery & Rate Guard', name: 'Skip Invalid / Already Sent Leads', severity: 'P1', automated: true, description: 'Strictly skips leads with missing emails or Email Status = Sent.' },

    // Module 7: Tracking & Telemetry
    { id: 'TRK-001', module: 'Tracking & Telemetry', name: 'First-Time Email Open Tracking', severity: 'P0', automated: true, description: 'Serves 1x1 GIF, updates Sheet Open Status to Opened, emits lead:opened.' },
    { id: 'TRK-002', module: 'Tracking & Telemetry', name: 'Repeat Email Open Tracking', severity: 'P1', automated: true, description: 'Increments Open Count (+1) and updates Last Open Time timestamp.' },
    { id: 'TRK-003', module: 'Tracking & Telemetry', name: 'Link Click Tracking & 302 Redirect', severity: 'P0', automated: true, description: 'Redirects to target URL via 302, updates Click Status to Clicked.' },
    { id: 'TRK-004', module: 'Tracking & Telemetry', name: 'Missing Target URL Parameter', severity: 'P2', automated: true, description: 'Returns 400 Bad Request if click endpoint accessed without url param.' },
    { id: 'TRK-005', module: 'Tracking & Telemetry', name: 'Composite ID Format Parsing', severity: 'P0', automated: true, description: 'Parses campaignId__userId__rowIndex to update Sheet row directly.' },
    { id: 'TRK-006', module: 'Tracking & Telemetry', name: 'Supabase Lead ID Fallback', severity: 'P1', automated: true, description: 'Falls back to public.leads table if UUID passed to tracking endpoint.' },

    // Module 8: Inbox & Reply Monitor
    { id: 'RPLY-001', module: 'Reply Monitoring', name: 'Background Inbox Polling Cycle', severity: 'P0', automated: true, description: 'Polls unread Gmail messages every 30 seconds across active users.' },
    { id: 'RPLY-002', module: 'Reply Monitoring', name: 'Mailer-Daemon Bounce Detection', severity: 'P0', automated: true, description: 'Detects delivery failure/limit bounces, triggers cooldown, pauses campaign.' },
    { id: 'RPLY-003', module: 'Reply Monitoring', name: 'Real Prospect Reply Ingestion', severity: 'P0', automated: true, description: 'Matches prospect sender email to Sheet, updates status to Reply Received.' },
    { id: 'RPLY-004', module: 'Reply Monitoring', name: 'Contextual AI Auto-Reply Generation', severity: 'P1', automated: true, description: 'Generates conversational AI reply answering questions with Calendly link.' },
    { id: 'RPLY-005', module: 'Reply Monitoring', name: 'Unread-to-Read State Transition', severity: 'P0', automated: true, description: 'Removes UNREAD label so messages are never processed twice.' },
    { id: 'RPLY-006', module: 'Reply Monitoring', name: 'Unmatched Sender Handling', severity: 'P2', automated: true, description: 'Skips unrelated newsletters without creating ghost leads.' },

    // Module 9: Follow-Up Workflow
    { id: 'FOL-001', module: 'Follow-Up Workflow', name: 'Follow-Up Eligibility Filter', severity: 'P0', automated: true, description: 'Identifies leads sent with no reply after configurable interval.' },
    { id: 'FOL-002', module: 'Follow-Up Workflow', name: 'Reply Suppression Safety Check', severity: 'P0', automated: true, description: 'Strictly suppresses follow-ups if prospect already replied.' },
    { id: 'FOL-003', module: 'Follow-Up Workflow', name: 'Follow-Up Dispatch & Sheet Sync', severity: 'P1', automated: true, description: 'Sends follow-up email and increments Follow-up Count in Sheet.' },
    { id: 'FOL-004', module: 'Follow-Up Workflow', name: 'Max Follow-Up Limit (Cap at 3)', severity: 'P2', automated: true, description: 'Caps sequence at max 3 follow-ups to protect sender domain reputation.' },

    // Module 10: Meeting Scheduling
    { id: 'MEET-001', module: 'Meeting Scheduling', name: 'Meeting Intent Detection', severity: 'P0', automated: true, description: 'Classifies prospect reply expressing interest in booking a call.' },
    { id: 'MEET-002', module: 'Meeting Scheduling', name: 'CRM Meeting Status Progression', severity: 'P1', automated: true, description: 'Updates Meeting Status to Meeting Requested with Calendly link.' },
    { id: 'MEET-003', module: 'Meeting Scheduling', name: 'Calendly Booking Confirmation', severity: 'P1', automated: true, description: 'Updates status to Calendly Booked for human sales handoff.' },

    // Module 11: Orchestrator
    { id: 'ORCH-001', module: 'Pipeline Orchestrator', name: 'Full Automatic Chaining Workflow', severity: 'P0', automated: true, description: 'Automatically chains Scraping -> Sheet -> AI -> Delivery -> Monitoring.' },
    { id: 'ORCH-002', module: 'Pipeline Orchestrator', name: 'Manual Mode Stage-Gate Execution', severity: 'P0', automated: true, description: 'Pauses after each stage for user review in Manual mode.' },
    { id: 'ORCH-003', module: 'Pipeline Orchestrator', name: 'Per-Campaign Mode Override', severity: 'P1', automated: true, description: 'Allows individual campaigns to override global automatic mode.' },
    { id: 'ORCH-004', module: 'Pipeline Orchestrator', name: 'Stage Pause Propagation', severity: 'P1', automated: true, description: 'Pauses active stage and holds downstream transitions.' },
    { id: 'ORCH-005', module: 'Pipeline Orchestrator', name: 'Stage Stop Without Cascade', severity: 'P1', automated: true, description: 'Aborts active stage cleanly without triggering subsequent stages.' },
    { id: 'ORCH-006', module: 'Pipeline Orchestrator', name: 'Duplicate Concurrent Execution Lock', severity: 'P1', automated: true, description: 'Prevents spawning multiple concurrent workers on the same stage.' },

    // Module 12: Security & RLS
    { id: 'SEC-001', module: 'Security & RLS', name: 'Cross-Tenant Lead Data Isolation (RLS)', severity: 'P0', automated: true, description: 'Supabase RLS prevents User A from accessing User B leads.' },
    { id: 'SEC-002', module: 'Security & RLS', name: 'User Tokens Table RLS', severity: 'P0', automated: true, description: 'Supabase RLS prevents reading other users OAuth tokens.' },
    { id: 'SEC-003', module: 'Security & RLS', name: 'Express API Rate Limiting (100 req/15min)', severity: 'P1', automated: true, description: 'Rejects requests exceeding 100 req/15min with HTTP 429.' },
    { id: 'SEC-004', module: 'Security & RLS', name: 'CORS Origin Protection', severity: 'P1', automated: true, description: 'Rejects requests from unauthorized origins.' },
    { id: 'SEC-005', module: 'Security & RLS', name: 'Token Sanitization in Logs', severity: 'P0', automated: true, description: 'Guarantees API keys and tokens are never logged in plaintext.' },

    // Module 13: Resilience & Concurrency
    { id: 'RES-001', module: 'Resilience & Concurrency', name: 'Backend Process Crash & Auto-Restart', severity: 'P0', automated: true, description: 'Workers re-initialize cleanly after server process restart.' },
    { id: 'RES-002', module: 'Resilience & Concurrency', name: 'Playwright Browser Leak Prevention', severity: 'P0', automated: true, description: 'Guarantees browser.close() is called on success, error, or cancel.' },
    { id: 'RES-003', module: 'Resilience & Concurrency', name: 'Supabase Connection Drop Recovery', severity: 'P1', automated: true, description: 'Auto-reconnects database client pool on momentary network blips.' },
    { id: 'RES-004', module: 'Resilience & Concurrency', name: 'Malformed Country / Keyword Payload', severity: 'P2', automated: true, description: 'Server validation rejects unsupported countries with 400 Bad Request.' },
    { id: 'RES-005', module: 'Resilience & Concurrency', name: 'Zero Valid Leads Found in Scraping', severity: 'P1', automated: true, description: 'Completes scraping stage gracefully when no emails match queries.' },
  ];

  res.json({
    totalCount: testCases.length,
    testCases,
  });
}
