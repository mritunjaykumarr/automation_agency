'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/authStore';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  Play,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Search,
  Filter,
  Download,
  RotateCcw,
  BookOpen,
  Layers,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Database,
  Mail,
  Send,
  FileSpreadsheet,
  Globe,
  MessageSquare,
  Calendar,
  Zap,
  Lock,
  Server,
  Activity,
  Check,
  Sliders,
  ExternalLink,
  Code2,
  Terminal,
  RefreshCw,
  HelpCircle,
  BarChart3,
  Cpu
} from 'lucide-react';

interface TestCase {
  id: string;
  module: string;
  name: string;
  severity: 'P0' | 'P1' | 'P2' | 'P3';
  automated: boolean;
  description: string;
}

interface DiagnosticAssertion {
  name: string;
  passed: boolean;
  expected?: any;
  actual?: any;
  error?: string;
}

interface DiagnosticResult {
  id: string;
  module: string;
  name: string;
  status: 'passed' | 'failed' | 'warning' | 'skipped';
  durationMs: number;
  details: string;
  assertions: DiagnosticAssertion[];
}

interface DiagnosticResponse {
  timestamp: string;
  totalDurationMs: number;
  summary: {
    totalTests: number;
    passedCount: number;
    failedCount: number;
    warningCount: number;
    healthScore: number;
    status: string;
  };
  results: DiagnosticResult[];
}

export default function QAPage() {
  const router = useRouter();
  const { session, isLoading } = useAuthStore();

  const [activeView, setActiveView] = useState<'tests' | 'handbook'>('tests');
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [selectedModule, setSelectedModule] = useState<string>('All');
  const [selectedSeverity, setSelectedSeverity] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedTestIds, setExpandedTestIds] = useState<Set<string>>(new Set());

  // Manual checklist persistence
  const [manualChecks, setManualChecks] = useState<Record<string, boolean>>({});

  // Live Diagnostic State
  const [isRunningDiagnostics, setIsRunningDiagnostics] = useState<boolean>(false);
  const [diagnosticData, setDiagnosticData] = useState<DiagnosticResponse | null>(null);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);

  // Handbook Active Chapter & Search
  const [activeChapter, setActiveChapter] = useState<number>(1);
  const [handbookSearch, setHandbookSearch] = useState<string>('');

  // Load manual checklist from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('automation_agency_qa_checks');
      if (saved) {
        setManualChecks(JSON.parse(saved));
      }
    } catch (e) {
      console.error('Failed to load manual checklist from localStorage', e);
    }
  }, []);

  // Save manual checklist to localStorage
  const toggleCheck = (id: string) => {
    setManualChecks((prev) => {
      const updated = { ...prev, [id]: !prev[id] };
      localStorage.setItem('automation_agency_qa_checks', JSON.stringify(updated));
      return updated;
    });
  };

  const resetChecks = () => {
    if (confirm('Are you sure you want to reset all manual test checkboxes?')) {
      setManualChecks({});
      localStorage.removeItem('automation_agency_qa_checks');
    }
  };

  const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  // Fetch test suite catalog
  useEffect(() => {
    if (!isLoading && !session) {
      router.push('/login');
      return;
    }

    if (session?.access_token) {
      fetch(`${API_BASE}/api/qa/suite`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.testCases) {
            setTestCases(data.testCases);
          }
        })
        .catch((err) => console.error('Failed to load test suite:', err));
    }
  }, [session, isLoading, router, API_BASE]);

  // Run live diagnostics
  const runLiveDiagnostics = async () => {
    if (!session?.access_token || isRunningDiagnostics) return;

    setIsRunningDiagnostics(true);
    setDiagnosticError(null);

    try {
      const res = await fetch(`${API_BASE}/api/qa/run-suite`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Diagnostic execution failed');
      }

      const data: DiagnosticResponse = await res.json();
      setDiagnosticData(data);

      // Auto-check passed diagnostics in manual checklist
      const updatedChecks = { ...manualChecks };
      data.results.forEach((r) => {
        if (r.status === 'passed') {
          // Map diagnostic ID to related test case if possible
          if (r.id === 'DIAG-DB-001') updatedChecks['SEC-001'] = true;
          if (r.id === 'DIAG-AUTH-001') updatedChecks['AUTH-001'] = true;
          if (r.id === 'DIAG-AI-001') updatedChecks['AI-001'] = true;
          if (r.id === 'DIAG-SHT-001') updatedChecks['SHT-002'] = true;
          if (r.id === 'DIAG-DELV-001') {
            updatedChecks['DELV-002'] = true;
            updatedChecks['DELV-003'] = true;
            updatedChecks['DELV-004'] = true;
          }
          if (r.id === 'DIAG-SCRP-001') updatedChecks['SCRP-001'] = true;
          if (r.id === 'DIAG-ORCH-001') updatedChecks['ORCH-001'] = true;
        }
      });
      setManualChecks(updatedChecks);
      localStorage.setItem('automation_agency_qa_checks', JSON.stringify(updatedChecks));
    } catch (err: any) {
      setDiagnosticError(err.message);
    } finally {
      setIsRunningDiagnostics(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedTestIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Module options
  const modules = useMemo(() => {
    const list = Array.from(new Set(testCases.map((t) => t.module)));
    return ['All', ...list];
  }, [testCases]);

  // Filtered test cases
  const filteredTests = useMemo(() => {
    return testCases.filter((t) => {
      const matchModule = selectedModule === 'All' || t.module === selectedModule;
      const matchSeverity = selectedSeverity === 'All' || t.severity === selectedSeverity;
      const matchQuery =
        searchQuery === '' ||
        t.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.description.toLowerCase().includes(searchQuery.toLowerCase());
      return matchModule && matchSeverity && matchQuery;
    });
  }, [testCases, selectedModule, selectedSeverity, searchQuery]);

  // Stats calculation
  const totalCount = testCases.length;
  const checkedCount = Object.values(manualChecks).filter(Boolean).length;
  const automatedCount = testCases.filter((t) => t.automated).length;
  const healthScore =
    diagnosticData?.summary.healthScore !== undefined
      ? diagnosticData.summary.healthScore
      : totalCount > 0
      ? Math.round((checkedCount / totalCount) * 100)
      : 100;

  // Export report
  const exportQAReport = () => {
    const report = {
      title: 'AI Automation Agency - QA Verification & Production Readiness Report',
      timestamp: new Date().toISOString(),
      summary: {
        totalTests: totalCount,
        verifiedCount: checkedCount,
        progressPercent: totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0,
        healthScore,
        diagnosticResults: diagnosticData?.summary || null,
      },
      testResults: testCases.map((t) => ({
        id: t.id,
        module: t.module,
        name: t.name,
        severity: t.severity,
        automated: t.automated,
        verified: Boolean(manualChecks[t.id]),
        description: t.description,
      })),
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QA_Verification_Report_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Handbook Chapters
  const handbookChapters = [
    {
      id: 1,
      title: '1. Authentication, OAuth2 & Token Refresh Lifecycle',
      icon: <Lock className="h-5 w-5 text-violet-400" />,
      badge: 'Core Auth',
      summary: 'How Google OAuth2 authentication, required scopes, token storage in Supabase, and transparent token refresh operate.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            The platform authenticates users via <strong>Google OAuth2</strong> to securely obtain access to Gmail and Google Sheets APIs.
          </p>
          <div className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2">
            <h4 className="font-semibold text-white text-xs uppercase tracking-wider text-violet-400">Required OAuth2 Scopes</h4>
            <ul className="list-disc list-inside space-y-1 text-xs text-zinc-400 font-mono">
              <li>https://www.googleapis.com/auth/gmail.send (Direct cold email dispatch)</li>
              <li>https://www.googleapis.com/auth/gmail.readonly (Monitoring incoming replies)</li>
              <li>https://www.googleapis.com/auth/gmail.modify (Marking processed emails as read)</li>
              <li>https://www.googleapis.com/auth/spreadsheets (Creating & updating 38-column Live CRM)</li>
              <li>openid, profile, email (User identity & session verification)</li>
            </ul>
          </div>
          <h4 className="font-semibold text-white">Token Refresh & Expiry Management:</h4>
          <p>
            Google access tokens expire every 60 minutes. Whenever any worker or service calls <code>getAuthenticatedClient(userId)</code>, the backend inspects the token expiration timestamp. If expired, it automatically calls the Google OAuth2 token endpoint using <code>google_refresh_token</code>, updates <code>public.user_tokens</code> in Supabase, and provides the valid client seamlessly without user intervention.
          </p>
          <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-300">
            <strong>Security Guarantee:</strong> Row-Level Security (RLS) is enabled on <code>public.user_tokens</code> so each user can only read/update their own OAuth tokens.
          </div>
        </div>
      ),
    },
    {
      id: 2,
      title: '2. Advanced Lead Scraping & Multi-Country Dorking',
      icon: <Globe className="h-5 w-5 text-sky-400" />,
      badge: 'Scraper Engine',
      summary: 'Query permutation dork generation for US, UK, and CA, Playwright headless crawling, Cloudflare hex decoding, and deduplication.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            The scraping engine generates localized Google search queries using the <strong>Dork Generator</strong> and crawls candidate websites in parallel.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="font-semibold text-white text-xs mb-1">🇺🇸 United States</div>
              <p className="text-[11px] text-zinc-400">Uses USA city targets, <code>intext:"@gmail.com"</code>, Yelp, YellowPages, BBB filters.</p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="font-semibold text-white text-xs mb-1">🇬🇧 United Kingdom</div>
              <p className="text-[11px] text-zinc-400">Enforces <code>site:.co.uk</code>, UK cities (London, Manchester, etc.), Yell.com filters.</p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="font-semibold text-white text-xs mb-1">🇨🇦 Canada</div>
              <p className="text-[11px] text-zinc-400">Enforces <code>site:.ca</code>, Canadian provinces and 411.ca business filters.</p>
            </div>
          </div>
          <h4 className="font-semibold text-white">Extraction Intelligence:</h4>
          <ul className="list-disc list-inside space-y-1.5 text-xs text-zinc-400">
            <li><strong>Cloudflare De-obfuscation:</strong> Detects <code>&lt;span data-cfemail="..."&gt;</code> and decodes the XOR-encoded hex string into clear text.</li>
            <li><strong>JSON-LD Schema.org:</strong> Parses <code>&lt;script type="application/ld+json"&gt;</code> to extract official company names, phone numbers, and emails.</li>
            <li><strong>Sub-Page Traversal:</strong> Automatically crawls <code>/contact</code>, <code>/contact-us</code>, and <code>/about</code> pages.</li>
            <li><strong>Dual Deduplication:</strong> In-memory domain normalization prevents intra-campaign duplicates; PostgreSQL <code>UNIQUE(user_id, email)</code> prevents cross-campaign duplicates.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 3,
      title: '3. Google Sheets 38-Column Live CRM & Quota Guard',
      icon: <FileSpreadsheet className="h-5 w-5 text-emerald-400" />,
      badge: 'CRM Integration',
      summary: 'Dynamic sheet creation, 38 standard tracking columns (A-AL), atomic cell updates, and in-memory caching for 60 req/min quota safety.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            For every scraping run, a dedicated Google Sheet is created in the user's Google Drive titled <code>Live CRM Tracker - [CampaignID] - [YYYY-MM-DD]</code>.
          </p>
          <div className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2">
            <h4 className="font-semibold text-white text-xs uppercase tracking-wider text-emerald-400">38-Column CRM Architecture</h4>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] text-zinc-400 font-mono">
              <div>A: Company Name</div>
              <div>B: Business Name</div>
              <div>C: Website</div>
              <div>D: Email</div>
              <div>E: Phone</div>
              <div>F: Search Keyword</div>
              <div>J: Overall Status</div>
              <div>K: AI Analysis Status</div>
              <div>L: Email Gen Status</div>
              <div>M: Email Status</div>
              <div>R: Open Status</div>
              <div>S: Open Count</div>
              <div>V: Click Status</div>
              <div>X: Reply Status</div>
              <div>AE: Meeting Status</div>
              <div>AL: AI Website Analysis</div>
            </div>
          </div>
          <h4 className="font-semibold text-white">Google API 60 req/min Quota Guard:</h4>
          <p>
            Google Sheets enforces a strict limit of 60 read requests per minute per user. To prevent <code>429 RESOURCE_EXHAUSTED</code> errors, the backend implements an in-memory TTL cache (<code>leadsCache</code>, <code>campaignsCache</code>). Reads are served from cache, and the cache is automatically invalidated when rows are updated.
          </p>
        </div>
      ),
    },
    {
      id: 4,
      title: '4. AI Website Analysis Engine (Groq + Playwright)',
      icon: <Sparkles className="h-5 w-5 text-amber-400" />,
      badge: 'Groq AI',
      summary: 'SPA client rendering with Playwright, text sanitization & 3,500-char truncation, and Groq LLM (openai/gpt-oss-120b) design analysis.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            The AI Website Analysis stage visits each scraped business website using a headless Playwright browser to capture rendered DOM text (including SPAs built in Next.js, React, or Vue).
          </p>
          <h4 className="font-semibold text-white">Analysis Pipeline:</h4>
          <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-400">
            <li><strong>DOM Extraction:</strong> Extracts visible body text, stripping script/style tags.</li>
            <li><strong>Token Budget Guard:</strong> Truncates scraped content to the first <strong>3,500 characters</strong> to prevent context overflow.</li>
            <li><strong>Groq LLM Inference:</strong> Sends prompt to <code>openai/gpt-oss-120b</code> at temperature 0.5.</li>
            <li><strong>Flaw Detection:</strong> Identifies mobile responsiveness gaps, outdated copyright dates, missing CTAs, cluttered copy, or SEO deficiencies.</li>
            <li><strong>CRM Update:</strong> Writes 2-3 concise summary sentences to Column AL (<code>AI Website Analysis</code>) and marks Column K as <code>Completed</code>.</li>
          </ol>
        </div>
      ),
    },
    {
      id: 5,
      title: '5. AI Cold Email Generation & Copywriting Engine',
      icon: <Mail className="h-5 w-5 text-indigo-400" />,
      badge: 'Copywriting',
      summary: 'Consultative cold email synthesis, strict HTML formatting (<p>, <b>, <i>), tracking pixel injection, and anti-spam deliverability rules.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            Using the website analysis, Groq generates a hyper-personalized, consultative cold email offering web development/design improvements.
          </p>
          <div className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2">
            <h4 className="font-semibold text-white text-xs uppercase tracking-wider text-indigo-400">Strict Copywriting Constraints</h4>
            <ul className="list-disc list-inside space-y-1 text-xs text-zinc-400">
              <li><strong>Length:</strong> 5-6 sentences maximum across 3-4 short paragraphs.</li>
              <li><strong>Subject:</strong> 4-7 words, personal, references their specific website.</li>
              <li><strong>Formatting:</strong> Strictly clean HTML using <code>&lt;p&gt;</code>, <code>&lt;b&gt;</code> for value propositions, <code>&lt;i&gt;</code> for credibility lines.</li>
              <li><strong>No Spam Phrases:</strong> Eliminates clichés ("I came across your website", "Act now", ALL CAPS).</li>
              <li><strong>Tracking Injection:</strong> Automatically appends invisible <code>&lt;img src=".../api/track/open/:leadId" width="1" height="1" /&gt;</code> pixel.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      id: 6,
      title: '6. Email Delivery Engine & Rate Guard (30s Delay / 24h Cooldown)',
      icon: <Send className="h-5 w-5 text-rose-400" />,
      badge: 'Rate Guard',
      summary: 'Per-user queue isolation, 30-second delay between emails, 5 emails/day daily limit, 24-hour automatic cooldown lock, and bounce trapping.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            To protect users' Gmail sender reputations from Google spam bans, the <strong>Delivery Queue</strong> strictly enforces automated safety guards:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="flex items-center gap-2 font-semibold text-white text-xs mb-1">
                <Clock className="h-4 w-4 text-amber-400" />
                30-Second Send Delay
              </div>
              <p className="text-[11px] text-zinc-400">Mandatory 30-second sleep between consecutive emails. Prevents burst sending triggers.</p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="flex items-center gap-2 font-semibold text-white text-xs mb-1">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                5 Emails / Day Limit
              </div>
              <p className="text-[11px] text-zinc-400">Default safety limit. Configurable in Rate Guard settings modal.</p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="flex items-center gap-2 font-semibold text-white text-xs mb-1">
                <AlertTriangle className="h-4 w-4 text-rose-400" />
                24-Hour Cooldown Lock
              </div>
              <p className="text-[11px] text-zinc-400">Triggered automatically upon reaching the daily limit or detecting a Gmail 403 quota error.</p>
            </div>
          </div>
          <h4 className="font-semibold text-white">Mailer-Daemon & Quota Bounce Trapping:</h4>
          <p>
            If Gmail responds with <code>dailyLimitExceeded</code> or a Mailer-Daemon bounce message is received, the system halts sending across all campaigns for that user and activates the 24-hour cooldown lock immediately.
          </p>
        </div>
      ),
    },
    {
      id: 7,
      title: '7. Open & Click Tracking Telemetry System',
      icon: <Activity className="h-5 w-5 text-teal-400" />,
      badge: 'Telemetry',
      summary: 'Invisible 1x1 GIF tracking pixel, wrapped click 302 redirects, composite ID parsing (campaignId__userId__rowIndex), and live WebSockets.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            Real-time engagement telemetry tracks when prospects open outreach emails or click audit/scheduling links.
          </p>
          <div className="space-y-2">
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <h5 className="font-semibold text-white text-xs mb-1">Open Tracking Endpoint (<code>/api/track/open/:leadId</code>)</h5>
              <p className="text-xs text-zinc-400">
                Immediately returns a non-blocking 1x1 transparent GIF (<code>image/gif</code>) with <code>no-cache</code> headers. Asynchronously updates Column R (<code>Opened</code>), Column S (<code>Open Count +1</code>), and emits <code>lead:opened</code> over Socket.IO.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
              <h5 className="font-semibold text-white text-xs mb-1">Click Tracking Endpoint (<code>/api/track/click/:leadId?url=...</code>)</h5>
              <p className="text-xs text-zinc-400">
                Responds with HTTP 302 redirecting to destination URL (e.g. Calendly). Asynchronously updates Column V (<code>Clicked</code>), Column W (<code>Click Count +1</code>), and emits <code>lead:clicked</code>.
              </p>
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 8,
      title: '8. Gmail Inbox & Reply Monitoring Background Worker',
      icon: <MessageSquare className="h-5 w-5 text-purple-400" />,
      badge: 'Reply Monitor',
      summary: '30-second background polling cycle, is:unread filter, unread-to-read transition, bounce classification, and sentiment-driven AI auto-replies.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            The <code>GmailMonitor</code> runs continuously in the background, polling all authenticated users every 30 seconds for unread messages (<code>is:unread</code>).
          </p>
          <h4 className="font-semibold text-white">Processing Workflow:</h4>
          <ol className="list-decimal list-inside space-y-1 text-xs text-zinc-400">
            <li>Queries <code>users.messages.list(q: 'is:unread')</code> via Gmail API.</li>
            <li>Fetches full message headers and snippet.</li>
            <li>Immediately marks email as read (<code>removeLabelIds: ['UNREAD']</code>) to prevent duplicate processing.</li>
            <li>Matches sender email to lead rows across active user campaigns.</li>
            <li>If a prospect reply is detected: updates Column X to <code>Reply Received</code>, triggers AI reply generation, and emits <code>lead:replied</code>.</li>
          </ol>
        </div>
      ),
    },
    {
      id: 9,
      title: '9. Automated Follow-Up Sequences & Reply Suppression',
      icon: <RefreshCw className="h-5 w-5 text-amber-400" />,
      badge: 'Follow-ups',
      summary: 'Configurable follow-up intervals, strict reply suppression check (never follow up if prospect replied), and sequence depth capping (max 3).',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            If a prospect does not reply after a designated interval, the follow-up engine schedules contextual follow-up nudges.
          </p>
          <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300">
            <strong>Critical Safety Rule — Reply Suppression:</strong> Before dispatching any follow-up email, the system checks Column X (<code>Reply Status</code>). If a reply was received at any point, the lead is permanently removed from the follow-up sequence.
          </div>
          <p className="text-xs text-zinc-400">
            Each follow-up increments Column AC (<code>Follow-up Count</code>). The sequence automatically caps at <strong>3 follow-ups</strong> to avoid domain blacklisting.
          </p>
        </div>
      ),
    },
    {
      id: 10,
      title: '10. Calendly Meeting Scheduling & Human Sales Handoff',
      icon: <Calendar className="h-5 w-5 text-cyan-400" />,
      badge: 'Sales Handoff',
      summary: 'Intent detection for call requests, Calendly link delivery, status transition to Calendly Booked, and human sales representative notification.',
      content: (
        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            When a prospect expresses interest in a demo or discovery call ("Let's hop on a call", "Send me your calendar"):
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-400">
            <li><strong>Intent Classification:</strong> AI classifies message as <code>MEETING_REQUESTED</code>.</li>
            <li><strong>Link Delivery:</strong> AI drafts a polite response including the authenticated user's Calendly URL.</li>
            <li><strong>CRM Update:</strong> Column AE transitions to <code>Meeting Requested</code>.</li>
            <li><strong>Booking Confirmation:</strong> Upon appointment booking, status updates to <code>Calendly Booked</code> and the human sales team takes over to close the deal.</li>
          </ol>
        </div>
      ),
    },
  ];

  // Filtered Handbook Chapters
  const filteredChapters = useMemo(() => {
    if (!handbookSearch) return handbookChapters;
    const q = handbookSearch.toLowerCase();
    return handbookChapters.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.badge.toLowerCase().includes(q)
    );
  }, [handbookChapters, handbookSearch]);

  if (isLoading || !session) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
        <RefreshCw className="h-6 w-6 animate-spin text-violet-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-black text-zinc-100 font-sans relative overflow-hidden flex flex-col">
      {/* Background glow spots */}
      <div className="absolute top-[-15%] left-[-10%] w-[700px] h-[700px] rounded-full bg-violet-600/10 blur-[160px] pointer-events-none" />
      <div className="absolute bottom-[-15%] right-[-10%] w-[700px] h-[700px] rounded-full bg-emerald-500/5 blur-[160px] pointer-events-none" />

      {/* Top Header */}
      <header className="z-10 relative flex items-center justify-between px-8 py-5 border-b border-zinc-900 bg-zinc-950/60 backdrop-blur-xl">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/')}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 hover:text-white transition-all shadow-sm"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </button>
          <div className="h-4 w-[1px] bg-zinc-800" />
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-violet-600 to-indigo-500 flex items-center justify-center text-white font-bold text-sm shadow-[0_0_15px_rgba(124,58,237,0.3)]">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <span className="font-bold text-base text-white tracking-tight">QA Verification & System Handbook</span>
              <span className="block text-[10px] text-zinc-500">Production Test Suite & Architecture Reference</span>
            </div>
          </div>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex items-center gap-2 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800">
          <button
            onClick={() => setActiveView('tests')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
              activeView === 'tests'
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-600/20'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Test Suite & Diagnostics
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-zinc-950/60 text-zinc-300 font-mono">
              {totalCount}
            </span>
          </button>
          <button
            onClick={() => setActiveView('handbook')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
              activeView === 'handbook'
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-600/20'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            System Handbook
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-zinc-950/60 text-zinc-300 font-mono">
              10 Chapters
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto px-8 py-6 z-10 space-y-6 max-w-7xl mx-auto w-full">
        {activeView === 'tests' ? (
          /* ================================================================ */
          /* VIEW 1: TEST SUITE & AUTOMATED DIAGNOSTICS                       */
          /* ================================================================ */
          <div className="space-y-6">
            {/* Top Metric Cards */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800/80 backdrop-blur-md relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400 font-medium">System Health Score</span>
                  <Activity className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-white tracking-tight">{healthScore}%</span>
                  <span className="text-xs text-emerald-400 font-medium">
                    {healthScore >= 90 ? 'Production Ready' : 'Degraded'}
                  </span>
                </div>
                <div className="mt-2 w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-500"
                    style={{ width: `${healthScore}%` }}
                  />
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800/80 backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400 font-medium">Total Test Cases</span>
                  <Layers className="h-4 w-4 text-violet-400" />
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-white tracking-tight">{totalCount}</span>
                  <span className="text-xs text-zinc-500">14 Modules</span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-400">{automatedCount} Automated Diagnostic Tests</p>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800/80 backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400 font-medium">Verified / Checked</span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-emerald-400 tracking-tight">{checkedCount}</span>
                  <span className="text-xs text-zinc-500">of {totalCount}</span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-400">
                  {totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0}% Verified
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800/80 backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400 font-medium">Automated Passes</span>
                  <Zap className="h-4 w-4 text-sky-400" />
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-sky-400 tracking-tight">
                    {diagnosticData?.summary.passedCount ?? '-'}
                  </span>
                  <span className="text-xs text-zinc-500">
                    / {diagnosticData?.summary.totalTests ?? '-'} Tests
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-400">
                  Latency: {diagnosticData?.totalDurationMs ? `${diagnosticData.totalDurationMs}ms` : 'Not run'}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800/80 backdrop-blur-md flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400 font-medium">Live Diagnostics</span>
                  <Cpu className="h-4 w-4 text-indigo-400" />
                </div>
                <button
                  onClick={runLiveDiagnostics}
                  disabled={isRunningDiagnostics}
                  className="w-full mt-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20 active:scale-95 transition-all cursor-pointer"
                >
                  {isRunningDiagnostics ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      Testing Engines...
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Run Live Diagnostics
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Diagnostic Alert Box */}
            {diagnosticError && (
              <div className="p-4 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 text-xs flex items-center gap-3">
                <XCircle className="h-5 w-5 text-rose-400 shrink-0" />
                <div>
                  <span className="font-semibold">Diagnostic Execution Error: </span>
                  {diagnosticError}
                </div>
              </div>
            )}

            {/* Diagnostic Results Summary Banner (if executed) */}
            {diagnosticData && (
              <div className="p-5 rounded-2xl bg-zinc-950/90 border border-emerald-900/60 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-lg bg-emerald-950 border border-emerald-800 flex items-center justify-center text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-white">Live Diagnostic Verification Summary</h3>
                      <p className="text-xs text-zinc-400">
                        Executed at {new Date(diagnosticData.timestamp).toLocaleTimeString()} ({diagnosticData.totalDurationMs}ms total execution time)
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                    {diagnosticData.summary.status}
                  </span>
                </div>

                {/* Diagnostic Test Items Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {diagnosticData.results.map((r) => (
                    <div
                      key={r.id}
                      className="p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800/80 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-violet-400">{r.id}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            r.status === 'passed'
                              ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/60'
                              : r.status === 'warning'
                              ? 'bg-amber-950/80 text-amber-400 border border-amber-800/60'
                              : 'bg-rose-950/80 text-rose-400 border border-rose-800/60'
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                      <div className="font-semibold text-xs text-white leading-tight">{r.name}</div>
                      <p className="text-[11px] text-zinc-400 leading-snug">{r.details}</p>
                      
                      {/* Assertions */}
                      <div className="pt-2 border-t border-zinc-800/60 space-y-1">
                        {r.assertions.map((a, idx) => (
                          <div key={idx} className="flex items-center justify-between text-[10px]">
                            <span className="text-zinc-400 truncate max-w-[200px]">{a.name}</span>
                            <span className={a.passed ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                              {a.passed ? 'PASS' : a.error || 'FAIL'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Filter & Action Toolbar */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 p-4 rounded-2xl bg-zinc-950/60 border border-zinc-800/80">
              {/* Search Bar */}
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search test cases by ID, feature name, or keyword..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-violet-500 transition-all"
                />
              </div>

              {/* Module & Severity Selectors */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
                  <Filter className="h-3.5 w-3.5 text-zinc-500" />
                  <span>Module:</span>
                  <select
                    value={selectedModule}
                    onChange={(e) => setSelectedModule(e.target.value)}
                    className="bg-transparent text-white font-medium focus:outline-none cursor-pointer text-xs"
                  >
                    {modules.map((m) => (
                      <option key={m} value={m} className="bg-zinc-900 text-white">
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
                  <span>Severity:</span>
                  <select
                    value={selectedSeverity}
                    onChange={(e) => setSelectedSeverity(e.target.value)}
                    className="bg-transparent text-white font-medium focus:outline-none cursor-pointer text-xs"
                  >
                    <option value="All" className="bg-zinc-900 text-white">All Severities</option>
                    <option value="P0" className="bg-zinc-900 text-rose-400">P0 Blocker</option>
                    <option value="P1" className="bg-zinc-900 text-amber-400">P1 Critical</option>
                    <option value="P2" className="bg-zinc-900 text-sky-400">P2 Major</option>
                    <option value="P3" className="bg-zinc-900 text-zinc-400">P3 Minor</option>
                  </select>
                </div>

                <button
                  onClick={exportQAReport}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-200 hover:text-white transition-all cursor-pointer shadow-sm"
                  title="Export Report JSON"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Report
                </button>

                <button
                  onClick={resetChecks}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-rose-400 transition-all cursor-pointer shadow-sm"
                  title="Reset Checkboxes"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Test Cases List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-2">
                <span className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">
                  Showing {filteredTests.length} of {totalCount} Test Scenarios
                </span>
                <button
                  onClick={() => {
                    if (expandedTestIds.size > 0) setExpandedTestIds(new Set());
                    else setExpandedTestIds(new Set(filteredTests.map((t) => t.id)));
                  }}
                  className="text-xs text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
                >
                  {expandedTestIds.size > 0 ? 'Collapse All' : 'Expand All'}
                </button>
              </div>

              {filteredTests.map((test) => {
                const isExpanded = expandedTestIds.has(test.id);
                const isChecked = Boolean(manualChecks[test.id]);

                return (
                  <div
                    key={test.id}
                    className={`rounded-2xl border transition-all ${
                      isChecked
                        ? 'bg-zinc-950/80 border-emerald-900/60 shadow-[0_0_15px_rgba(16,185,129,0.05)]'
                        : 'bg-zinc-950/60 border-zinc-800/80 hover:border-zinc-700'
                    }`}
                  >
                    <div className="p-4 flex items-center justify-between gap-4">
                      {/* Checkbox & ID */}
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => toggleCheck(test.id)}
                          className={`h-5 w-5 rounded-md flex items-center justify-center transition-all cursor-pointer ${
                            isChecked
                              ? 'bg-emerald-600 text-white'
                              : 'border border-zinc-700 hover:border-zinc-500 bg-zinc-900'
                          }`}
                        >
                          {isChecked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                        </button>
                        <span className="font-mono text-xs font-bold text-violet-400 bg-violet-950/40 px-2 py-0.5 rounded-md border border-violet-800/50">
                          {test.id}
                        </span>
                      </div>

                      {/* Test Title & Description */}
                      <div className="flex-1 min-w-0" onClick={() => toggleExpand(test.id)}>
                        <div className="flex items-center gap-2 cursor-pointer">
                          <h4 className="text-xs font-bold text-white tracking-tight">{test.name}</h4>
                          <span className="px-2 py-0.2 rounded-full text-[10px] font-medium bg-zinc-900 text-zinc-400 border border-zinc-800">
                            {test.module}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5 truncate">{test.description}</p>
                      </div>

                      {/* Severity & Automated Badges */}
                      <div className="flex items-center gap-3">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            test.severity === 'P0'
                              ? 'bg-rose-950 text-rose-300 border border-rose-800'
                              : test.severity === 'P1'
                              ? 'bg-amber-950 text-amber-300 border border-amber-800'
                              : test.severity === 'P2'
                              ? 'bg-sky-950 text-sky-300 border border-sky-800'
                              : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                          }`}
                        >
                          {test.severity}
                        </span>

                        {test.automated && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-violet-950 text-violet-300 border border-violet-800 flex items-center gap-1">
                            <Zap className="h-2.5 w-2.5" />
                            Auto
                          </span>
                        )}

                        <button
                          onClick={() => toggleExpand(test.id)}
                          className="p-1 text-zinc-400 hover:text-white transition-all cursor-pointer"
                        >
                          {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Test Details */}
                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2 }}
                          className="px-4 pb-4 pt-2 border-t border-zinc-900 text-xs text-zinc-300 space-y-3"
                        >
                          <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800/80 space-y-2">
                            <div>
                              <span className="font-semibold text-white">Full Scope & Objective: </span>
                              <span className="text-zinc-400">{test.description}</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-zinc-800 text-[11px]">
                              <div>
                                <span className="font-semibold text-zinc-400">Automated Execution: </span>
                                <span className="text-white">{test.automated ? 'Yes (via Backend QA API)' : 'Manual Verification / Event Driven'}</span>
                              </div>
                              <div>
                                <span className="font-semibold text-zinc-400">Verification Status: </span>
                                <span className={isChecked ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                                  {isChecked ? 'Verified & Passing' : 'Pending Verification'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* ================================================================ */
          /* VIEW 2: SYSTEM HANDBOOK & ARCHITECTURE REFERENCE                 */
          /* ================================================================ */
          <div className="space-y-6">
            {/* Interactive Flow Visualizer Card */}
            <div className="p-6 rounded-3xl bg-gradient-to-b from-zinc-900/90 to-zinc-950 border border-zinc-800 relative overflow-hidden">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-xl bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-400 font-bold">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-white tracking-tight">Autonomous Agency Pipeline Architecture</h2>
                    <p className="text-xs text-zinc-400">End-to-End Workflow & Data Transformation Lifecycle</p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-violet-950/80 text-violet-300 border border-violet-800">
                  Full Pipeline Flow
                </span>
              </div>

              {/* Step Sequence Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 pt-2">
                {[
                  { step: '1', title: 'Google OAuth', sub: 'Auth & Scopes', icon: Lock },
                  { step: '2', title: 'Scraping', sub: 'Dorks & Playwright', icon: Globe },
                  { step: '3', title: '38-Col CRM', sub: 'Google Sheets', icon: FileSpreadsheet },
                  { step: '4', title: 'AI Analysis', sub: 'Groq LLM', icon: Sparkles },
                  { step: '5', title: 'Email Gen', sub: 'HTML Synthesizer', icon: Mail },
                  { step: '6', title: 'Rate Guard', sub: '30s & 24h Lock', icon: Send },
                  { step: '7', title: 'Telemetry', sub: '1x1 Pixel & Clicks', icon: Activity },
                  { step: '8', title: 'Reply Poller', sub: '30s Polling Loop', icon: MessageSquare },
                  { step: '9', title: 'Follow-ups', sub: 'Reply Suppressed', icon: RefreshCw },
                  { step: '10', title: 'Calendly', sub: 'Human Handoff', icon: Calendar },
                ].map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={index}
                      onClick={() => setActiveChapter(Number(item.step))}
                      className={`p-3 rounded-xl border transition-all cursor-pointer ${
                        activeChapter === Number(item.step)
                          ? 'bg-violet-950/60 border-violet-500 text-white shadow-lg shadow-violet-600/10'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-violet-400">
                        <span>STAGE {item.step}</span>
                        <Icon className="h-3 w-3" />
                      </div>
                      <div className="font-semibold text-xs text-white mt-1">{item.title}</div>
                      <div className="text-[10px] text-zinc-500">{item.sub}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Handbook Chapters Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Sidebar Chapter Selector */}
              <div className="lg:col-span-4 space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="text"
                    value={handbookSearch}
                    onChange={(e) => setHandbookSearch(e.target.value)}
                    placeholder="Search chapters..."
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
                  {filteredChapters.map((chapter) => (
                    <button
                      key={chapter.id}
                      onClick={() => setActiveChapter(chapter.id)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                        activeChapter === chapter.id
                          ? 'bg-zinc-900 border-violet-500/80 shadow-md shadow-violet-600/10'
                          : 'bg-zinc-950/60 border-zinc-800/80 hover:bg-zinc-900/50 hover:border-zinc-700'
                      }`}
                    >
                      <div className="mt-0.5">{chapter.icon}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white truncate">{chapter.title}</span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">{chapter.summary}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Right Side: Active Chapter Deep Dive */}
              <div className="lg:col-span-8">
                {(() => {
                  const current = handbookChapters.find((c) => c.id === activeChapter) || handbookChapters[0];
                  return (
                    <div className="p-6 rounded-3xl bg-zinc-950/80 border border-zinc-800/80 backdrop-blur-md space-y-6">
                      <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
                            {current.icon}
                          </div>
                          <div>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-violet-950 text-violet-300 border border-violet-800">
                              {current.badge}
                            </span>
                            <h3 className="text-base font-bold text-white mt-1">{current.title}</h3>
                          </div>
                        </div>
                      </div>

                      {/* Chapter Dynamic Content */}
                      <div>{current.content}</div>

                      {/* Footer Navigation */}
                      <div className="flex items-center justify-between pt-4 border-t border-zinc-800/80">
                        <button
                          disabled={activeChapter === 1}
                          onClick={() => setActiveChapter((prev) => Math.max(1, prev - 1))}
                          className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          Previous Chapter
                        </button>
                        <span className="text-xs font-mono text-zinc-500">Chapter {activeChapter} of 10</span>
                        <button
                          disabled={activeChapter === 10}
                          onClick={() => setActiveChapter((prev) => Math.min(10, prev + 1))}
                          className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          Next Chapter
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
