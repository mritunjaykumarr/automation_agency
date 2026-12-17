'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../store/authStore';
import { motion } from 'framer-motion';
import { Play, BarChart3, LogOut, Sparkles, Database, Shield, ShieldCheck, Loader2, StopCircle, Clock, Pause, RefreshCw, Globe, Search, Layers, FileSpreadsheet, FileText, Settings2, LayoutDashboard, CheckCircle2, AlertTriangle, Copy, X, MapPin, Terminal, Zap, ArrowUpRight, Mail, Activity, Download } from 'lucide-react';
import { socket } from '../lib/socket';
import { BACKEND_URL } from '../lib/api';
import { MyLeads } from '../components/MyLeads';
import { Analytics } from '../components/Analytics';
import { SettingsTab } from '../components/SettingsTab';
import { SetupChecklist } from '../components/SetupChecklist';
import { CollectedData } from '../components/CollectedData';
import { CountryFlag } from '../components/CountryFlag';
import { TestModeTab } from '../components/TestModeTab';
import { LandingPage } from '../components/LandingPage';
import { AiInsights } from '../components/AiInsightsPanel';
import type { EmailFilterKey, EmailStatsShape } from '../components/insightsTypes';

interface ScraperState {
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
  emailsSent: number;
  emailsReplied: number;
  meetingsBooked: number;
  progressPercent: number;
  estimatedTimeRemaining: string;
  googleSheetUrl?: string;
  // Diagnostics funnel (business discovery vs email discovery)
  searchResultsFound?: number;
  businessesDiscovered?: number;
  pagesCrawled?: number;
  businessesWithEmail?: number;
  businessesWithoutEmail?: number;
  rawEmailsFound?: number;
  phoneNumbersFound?: number;
  finalBusinessLeads?: number;
  contactableLeads?: number;
  failedWebsites?: number;
  campaignId?: string;
  spreadsheetId?: string;
  maxLeads?: number;
  alreadyKnownLeads?: number;
  message?: string;
}

interface RawEmailRecord {
  id: string;
  email: string | null;
  validation_status: 'valid' | 'invalid' | 'duplicate' | 'without_email';
  validation_reason?: string | null;
  source_website: string;
  source_page?: string | null;
  business_name?: string | null;
  discovered_at: string;
}



export default function Home() {
  const router = useRouter();
  const { user, session, isLoading, logout, loginWithGoogle } = useAuthStore();
  const [googleReconnect, setGoogleReconnect] = useState<{ message: string } | null>(null);

  const [scraper, setScraper] = useState<ScraperState>({
    status: 'idle',
    currentKeyword: 'None',
    currentCountry: 'None',
    currentQuery: 'None',
    googlePageNumber: 1,
    keywordsCompleted: 0,
    keywordsRemaining: 0,
    currentWebsite: 'None',
    websitesCrawled: 0,
    emailsFound: 0,
    validEmailsCount: 0,
    duplicateEmailsCount: 0,
    invalidEmailsCount: 0,
    emailsSent: 0,
    emailsReplied: 0,
    meetingsBooked: 0,
    progressPercent: 0,
    estimatedTimeRemaining: '0m 0s',
    googleSheetUrl: undefined
  });

  const [triggerLoading, setTriggerLoading] = useState(false);
  const [scraperError, setScraperError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'scraper' | 'leads' | 'campaigns' | 'analytics' | 'settings' | 'test-mode'>('scraper');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [showRegionModal, setShowRegionModal] = useState(false);
  const [selectedRegions, setSelectedRegions] = useState<Set<string>>(new Set(['United Kingdom', 'United States', 'Canada']));
  const [selectedServices, setSelectedServices] = useState<Set<string>>(new Set());
  const [autoRecommend, setAutoRecommend] = useState<boolean>(true);
  const [researchDepth, setResearchDepth] = useState<'standard' | 'deep'>('standard');
  const [maxLeads, setMaxLeads] = useState(50);
  const [continueToEmail, setContinueToEmail] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [keywordsInput, setKeywordsInput] = useState<string>('Toy Store, Dentist, Plumber');
  const [logs, setLogs] = useState<string[]>([]);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [autoScrollLogs, setAutoScrollLogs] = useState(true);
  const [hasUnreadLogs, setHasUnreadLogs] = useState(false);
  const [emailRecords, setEmailRecords] = useState<RawEmailRecord[]>([]);
  const [emailRecordTotal, setEmailRecordTotal] = useState(0);
  const [emailRecordPage, setEmailRecordPage] = useState(1);
  const [emailRecordPages, setEmailRecordPages] = useState(1);
  const [emailStats, setEmailStats] = useState({ raw: 0, valid: 0, invalid: 0, duplicate: 0, withoutEmail: 0 });
  const [emailStatsLoaded, setEmailStatsLoaded] = useState(false);
  const [emailRecordFilter, setEmailRecordFilter] = useState<'all' | 'valid' | 'invalid' | 'duplicate' | 'without_email'>('all');
  const [emailRecordSearch, setEmailRecordSearch] = useState('');
  const [workflowStartedAt, setWorkflowStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarActiveTab, setSidebarActiveTab] = useState('dashboard');

  // Email records are stored under the sheet ID, or the run ID when there is no sheet.
  const resultsId = scraper.spreadsheetId || scraper.campaignId || '';

  const applyEmailFilter = (status: EmailFilterKey) => {
    setEmailRecordFilter(status);
    setEmailRecordPage(1);
  };
  const loadEmailRecords = async (page: number, status: typeof emailRecordFilter, search: string) => {
    if (!session?.access_token || !resultsId) return;
    try {
      const params = new URLSearchParams({
        campaignId: resultsId,
        status,
        search,
        page: String(page),
        limit: '50',
      });
      const res = await fetch(`${BACKEND_URL}/api/scraper/email-results?${params}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setEmailRecords(data.records || []);
        setEmailRecordTotal(data.total || 0);
        setEmailRecordPages(data.totalPages || 1);
        if (data.stats) {
          setEmailStats(data.stats);
          setEmailStatsLoaded(true);
        }
      }
    } catch (error) {
      console.error('Failed to fetch raw email records:', error);
    }
  };
  const exportEmailCsv = () => {
    if (emailRecords.length === 0) return;
    const header = 'email,validation_status,validation_reason,source_website,source_page,business_name,discovered_at';
    const rows = emailRecords.map((r) => [
      r.email ?? '', r.validation_status, r.validation_reason ?? '',
      r.source_website, r.source_page ?? '', r.business_name ?? '', r.discovered_at,
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `email-records-${emailRecordFilter}-p${emailRecordPage}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (autoScrollLogs) {
      const container = scrollContainerRef.current;
      if (container) container.scrollTop = container.scrollHeight;
      setHasUnreadLogs(false);
    } else if (logs.length > 0) {
      setHasUnreadLogs(true);
    }
  }, [logs, autoScrollLogs]);

  const handleLogsScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
    setAutoScrollLogs(isNearBottom);
    if (isNearBottom) setHasUnreadLogs(false);
  };

  const scrollLogsToBottom = () => {
    setAutoScrollLogs(true);
    const container = scrollContainerRef.current;
    if (container) container.scrollTop = container.scrollHeight;
    setHasUnreadLogs(false);
  };

  useEffect(() => {
    if (!session?.access_token || !resultsId) {
      setEmailRecords([]);
      setEmailRecordTotal(0);
      setEmailStats({ raw: 0, valid: 0, invalid: 0, duplicate: 0, withoutEmail: 0 });
      setEmailStatsLoaded(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          campaignId: resultsId,
          status: emailRecordFilter,
          search: emailRecordSearch,
          page: String(emailRecordPage),
          limit: '50',
        });
        const res = await fetch(`${BACKEND_URL}/api/scraper/email-results?${params}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          setEmailRecords(data.records || []);
          setEmailRecordTotal(data.total || 0);
          setEmailRecordPages(data.totalPages || 1);
          if (data.stats) {
            setEmailStats(data.stats);
            setEmailStatsLoaded(true);
          }
        }
      } catch (error) {
        if ((error as Error).name !== 'AbortError') console.error('Failed to fetch raw email records:', error);
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [session?.access_token, resultsId, emailRecordFilter, emailRecordSearch, emailRecordPage, scraper.rawEmailsFound]);

  useEffect(() => {
    if (scraper.status === 'running' && workflowStartedAt === null) {
      setWorkflowStartedAt(Date.now());
      return;
    }
    if (scraper.status !== 'running' || workflowStartedAt === null) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - workflowStartedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [scraper.status, workflowStartedAt]);

  const REGIONS = [
    { key: 'United States', label: 'United States', flag: '🇺🇸', shortLabel: 'USA' },
    { key: 'United Kingdom', label: 'United Kingdom', flag: '🇬🇧', shortLabel: 'UK' },
    { key: 'Canada', label: 'Canada', flag: '🇨🇦', shortLabel: 'CA' },
  ];

  // Services offered — chosen in the Start Workflow modal to focus outreach.
  const SERVICES = [
    { key: 'website_development', label: 'Website Development' },
    { key: 'seo', label: 'SEO' },
    { key: 'mobile_app', label: 'Mobile App Development' },
    { key: 'virtual_assistant', label: 'Virtual Assistant' },
    { key: 'rpo_staffing', label: 'RPO / Staffing' },
    { key: 'content_writing', label: 'Content Writing' },
    { key: 'digital_marketing', label: 'Digital Marketing' },
  ];

  // Sync scraper state on mount and join socket room
  useEffect(() => {
    if (session?.user?.id) {
      const onProgress = (data: ScraperState) => {
        setScraper((prev) => ({ ...prev, ...data }));
        if (data.status === 'failed' || data.status === 'quota_exceeded') setTriggerLoading(false);
      };
      // Keep the last 200 lines
      const onLog = (msg: string) => setLogs((prev) => [...prev, msg].slice(-200));
      const onComplete = (data: { leadsCount: number; googleSheetUrl?: string }) =>
        setScraper((prev) => ({ ...prev, status: 'completed', googleSheetUrl: data.googleSheetUrl }));
      const onSent = () => setScraper((prev) => ({ ...prev, emailsSent: (prev.emailsSent || 0) + 1 }));
      const onReplied = () => setScraper((prev) => ({ ...prev, emailsReplied: (prev.emailsReplied || 0) + 1 }));
      const onBooked = () => setScraper((prev) => ({ ...prev, meetingsBooked: (prev.meetingsBooked || 0) + 1 }));
      const onError = (data: { message: string }) => setScraperError(data.message);
      const onWarning = (data: { message: string }) => setWarning(data.message);
      const onReconnect = (data: { message: string }) =>
        setGoogleReconnect({ message: data?.message || 'Your Google connection expired. Please reconnect.' });

      const listeners = {
        'scraper:progress': onProgress,
        'scraper:log': onLog,
        'scraper:complete': onComplete,
        'scraper:error': onError,
        'scraper:warning': onWarning,
        'email:sent': onSent,
        'lead:replied': onReplied,
        'lead:meeting_booked': onBooked,
        'auth:google_reconnect_required': onReconnect,
      };
      for (const [event, listener] of Object.entries(listeners)) socket.on(event, listener);
      socket.connect();

      const fetchStatus = async () => {
        try {
          const res = await fetch(`${BACKEND_URL}/api/scraper/status`, {
            headers: {
              'Authorization': `Bearer ${session.access_token}`
            }
          });
          if (res.ok) {
            const data = await res.json();
            setScraper((prev) => ({ ...prev, ...data }));
          }
        } catch (err) {
          console.error('Failed to fetch scraper status:', err);
        }
      };

      fetchStatus();

      // Only this page's own listeners are removed. Leaving some behind counted
      // every log line and email twice after the hourly session refresh.
      return () => {
        for (const [event, listener] of Object.entries(listeners)) socket.off(event, listener);
        socket.disconnect();
      };
    }
  }, [session]);

  if (isLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
      </div>
    );
  }

  if (!session) return <LandingPage onStart={() => router.push('/login')} />;

  const sendAction = async (endpoint: string, body?: unknown) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/scraper/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: body ? JSON.stringify(body) : undefined
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setScraperError(data.error || 'The server could not do this. Please try again.');
      }
      return res.ok;
    } catch (err) {
      console.error(`Failed to send action ${endpoint}:`, err);
      setScraperError(`The backend at ${BACKEND_URL} cannot be reached. Check that it is running.`);
      return false;
    }
  };

  const toggleRegion = (key: string) => {
    setSelectedRegions(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleService = (key: string) => {
    setSelectedServices(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const startWorkflow = async () => {
    if (scraper.status === 'running' || scraper.status === 'paused') return;
    // Show region selection modal first
    setShowRegionModal(true);
  };

  const confirmAndStartWorkflow = async () => {
    if (selectedRegions.size === 0) return;
    setShowRegionModal(false);
    setScraperError(null);
    setTriggerLoading(true);
    setWorkflowStartedAt(Date.now());
    setElapsedSeconds(0);
    const keywords = keywordsInput.split(',').map(k => k.trim()).filter(Boolean);
    const countries = Array.from(selectedRegions);
    const services = Array.from(selectedServices);

    setWarning(null);
    await sendAction('start', {
      keywords,
      countries,
      maxLeads,
      automationMode: continueToEmail ? 'automatic' : 'manual',
      selectedServices: services,
      autoRecommend: autoRecommend || services.length === 0,
      researchDepth,
    });
    setTriggerLoading(false);
  };

  const pauseWorkflow = () => sendAction('pause');
  const resumeWorkflow = () => sendAction('resume');
  const cancelWorkflow = () => sendAction('cancel');
  
  const restartWorkflow = async () => {
    setTriggerLoading(true);
    setWorkflowStartedAt(Date.now());
    setElapsedSeconds(0);
    const keywords = keywordsInput.split(',').map(k => k.trim()).filter(Boolean);
    const countries = Array.from(selectedRegions);
    setScraperError(null);
    await sendAction('restart', {
      keywords,
      countries,
      maxLeads,
      automationMode: continueToEmail ? 'automatic' : 'manual',
      selectedServices: Array.from(selectedServices),
      autoRecommend: autoRecommend || selectedServices.size === 0,
      researchDepth,
    });
    setTriggerLoading(false);
  };

  const userInitial = user?.email ? user.email.charAt(0).toUpperCase() : 'U';
  const username = user?.email ? user.email.split('@')[0] : 'User';
  const funnelStages = ['Search', 'Discover', 'Crawl', 'Extract', 'Validate', 'Save'];
  const currentStage = scraper.status === 'completed'
    ? 'Save'
    : (scraper.rawEmailsFound ?? 0) > 0
        ? 'Validate'
        : (scraper.pagesCrawled ?? 0) > 0
          ? 'Extract'
          : (scraper.websitesCrawled ?? 0) > 0
            ? 'Crawl'
            : (scraper.businessesDiscovered ?? 0) > 0
              ? 'Discover'
              : 'Search';
  const currentStageIndex = funnelStages.indexOf(currentStage);
  const formatElapsed = (seconds: number) => `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;

  return (
    <div className="min-h-screen w-full bg-black text-zinc-100 font-sans relative overflow-x-hidden flex flex-col">
      {/* Google reconnect banner */}
      {googleReconnect && (
        <div className="z-30 relative flex items-center justify-between gap-4 px-6 py-3 bg-amber-500/15 border-b border-amber-500/40 text-amber-200">
          <span className="text-sm font-medium">
            {googleReconnect.message}
          </span>
          <button
            onClick={() => loginWithGoogle()}
            className="shrink-0 rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-black hover:bg-amber-400 transition-colors"
          >
            Reconnect Google
          </button>
        </div>
      )}

      {/* Radial glow background spots */}
      <div className="absolute top-[-20%] left-[-10%] w-[800px] h-[800px] rounded-full bg-violet-600/10 blur-[150px] pointer-events-none" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[800px] h-[800px] rounded-full bg-emerald-500/5 blur-[150px] pointer-events-none" />
      <div className="absolute top-[30%] left-[40%] w-[600px] h-[600px] rounded-full bg-indigo-500/5 blur-[130px] pointer-events-none" />

      {/* Navigation Header */}
      <header className="z-10 relative flex items-center justify-between gap-3 px-4 sm:px-8 py-4 border-b border-zinc-900 bg-zinc-950/40 backdrop-blur-xl">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 border border-zinc-800 transition-all"
          >
            <Layers className="h-4 w-4" />
          </button>
          <motion.div
            initial={{ rotate: -10, scale: 0.9 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="h-9 w-9 shrink-0 flex items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 to-indigo-500 text-white font-bold text-base shadow-[0_0_20px_rgba(124,58,237,0.3)]"
          >
            A
          </motion.div>
          <span className="hidden sm:block font-bold tracking-tight text-white text-lg bg-clip-text text-transparent bg-gradient-to-r from-white via-zinc-200 to-zinc-400">
            AI Automation Agency
          </span>
        </div>
        
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3 px-3 py-1.5 rounded-full bg-zinc-900/60 border border-zinc-800">
            <div className={`h-2 w-2 rounded-full ${
              scraper.status === 'running' ? 'bg-amber-500 animate-pulse' :
              scraper.status === 'paused' ? 'bg-blue-500' : 'bg-emerald-500'
            }`} />
            <span className="text-xs text-zinc-400 font-medium">
              {scraper.status === 'running' ? 'Discovery Active' :
               scraper.status === 'paused' ? 'Discovery Paused' : 'System Ready'}
            </span>
          </div>

          <button
            onClick={() => { setActiveTab('test-mode'); setSidebarActiveTab('test-mode'); }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-all shadow-sm cursor-pointer active:scale-95 ${
              activeTab === 'test-mode'
                ? 'bg-violet-600 text-white border-violet-500 shadow-[0_0_12px_rgba(124,58,237,0.4)]'
                : 'bg-zinc-900/70 hover:bg-zinc-800 border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white'
            }`}
          >
            <Zap className="h-4 w-4 text-violet-400" />
            <span>Test Mode</span>
            <span className="px-1.5 py-0.2 rounded-full bg-violet-500/20 text-[10px] text-violet-300">Live</span>
          </button>

          <button
            onClick={() => router.push('/qa')}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-violet-950/40 hover:bg-violet-900/50 border border-violet-800/60 hover:border-violet-700 text-xs font-semibold text-violet-300 hover:text-white transition-all shadow-sm cursor-pointer active:scale-95"
          >
            <ShieldCheck className="h-4 w-4 text-violet-400" />
            <span>QA & Handbook</span>
            <span className="px-1.5 py-0.2 rounded-full bg-violet-600/40 text-[10px] text-violet-200">Suite</span>
          </button>

          <div className="flex items-center gap-4 border-l border-zinc-800 pl-6">
            <div className="flex flex-col text-right">
              <span className="text-xs font-semibold text-white">{username}</span>
              <span className="text-[10px] text-zinc-500">{user?.email}</span>
            </div>
            
            <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-violet-500 to-indigo-600 flex items-center justify-center text-white text-xs font-bold border border-zinc-700 shadow-md">
              {userInitial}
            </div>

            <button
              onClick={logout}
              title="Sign Out"
              className="p-2 text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-700 bg-zinc-950 hover:bg-zinc-900 rounded-xl cursor-pointer transition-all shadow-md active:scale-95"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Shell: sidebar + main */}
      <div className="z-10 flex flex-1 min-h-0">
        <aside className={`${sidebarCollapsed ? 'w-[72px]' : 'w-60'} hidden md:flex shrink-0 flex-col border-r border-zinc-900 bg-zinc-950/60 backdrop-blur-xl transition-all duration-300`}>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3">
            {[
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, tab: 'scraper' as const },
              { id: 'lead-discovery', label: 'Lead Discovery', icon: Search, tab: 'scraper' as const },
              { id: 'my-leads', label: 'My Leads', icon: Mail, tab: 'leads' as const },
              { id: 'campaigns', label: 'Campaigns', icon: FileText, tab: 'campaigns' as const },
              { id: 'analytics', label: 'Analytics', icon: BarChart3, tab: 'analytics' as const },
              { id: 'settings', label: 'Settings', icon: Settings2, tab: 'settings' as const },
              { id: 'test-mode', label: 'Test Mode', icon: Zap, tab: 'test-mode' as const },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => { setSidebarActiveTab(item.id); setActiveTab(item.tab); }}
                className={`relative flex w-full items-center rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-all ${
                  sidebarActiveTab === item.id
                    ? 'bg-violet-600/10 text-violet-200 border-violet-500/25'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-900 border-transparent'
                }`}
              >
                <item.icon className={`h-[18px] w-[18px] shrink-0 ${sidebarCollapsed ? 'mx-auto' : 'mr-3'} ${sidebarActiveTab === item.id ? 'text-violet-300' : ''}`} />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                {!sidebarCollapsed && sidebarActiveTab === item.id && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-violet-500" />}
              </button>
            ))}
          </nav>
          <div className="border-t border-zinc-900 p-3">
            {!sidebarCollapsed ? (
              <div className="rounded-xl border border-violet-500/20 bg-gradient-to-br from-violet-600/20 to-violet-600/5 p-3.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Pro Plan</span>
                  <span className="rounded bg-violet-500/30 px-1.5 py-0.5 text-[10px] text-violet-200">Active</span>
                </div>
                <div className="mb-2 text-[10px] text-zinc-400">Lead Discovery workspace</div>
                <button type="button" onClick={() => setActiveTab('scraper')} className="w-full rounded-lg bg-violet-600 py-1.5 text-xs font-semibold text-white hover:bg-violet-500">
                  New Discovery
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setSidebarCollapsed(false)} title="Expand sidebar" className="flex w-full items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 py-3 hover:border-zinc-700">
                <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
              </button>
            )}
          </div>
        </aside>

      {/* Main Layout Area */}
      <main className="flex-1 min-w-0 relative max-w-[1500px] mx-auto w-full px-4 sm:px-6 py-6 flex flex-col gap-5 overflow-y-auto">
        
        {/* Welcome Section */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4"
        >
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold tracking-wider text-violet-400 bg-violet-500/10 border border-violet-500/20 uppercase">
              <Sparkles className="h-3 w-3" /> Lead search
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              Lead Discovery Hub
            </h1>
          </div>

          <div className="flex justify-start lg:justify-end">
            <div className="flex max-w-full overflow-x-auto whitespace-nowrap bg-zinc-900/60 border border-zinc-800 p-1 rounded-xl">
              <button
                onClick={() => { setActiveTab('scraper'); setSidebarActiveTab('lead-discovery'); }}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'scraper' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                New Discovery
              </button>
              <button
                onClick={() => { setActiveTab('leads'); setSidebarActiveTab('my-leads'); }}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'leads' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                My Leads
              </button>
              <button
                onClick={() => { setActiveTab('campaigns'); setSidebarActiveTab('campaigns'); }}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'campaigns' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                Collected Data
              </button>
              <button
                onClick={() => { setActiveTab('analytics'); setSidebarActiveTab('analytics'); }}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'analytics' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                Analytics
              </button>
              <button
                onClick={() => { setActiveTab('settings'); setSidebarActiveTab('settings'); }}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all md:hidden ${activeTab === 'settings' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                Settings
              </button>
              <button
                onClick={() => { setActiveTab('test-mode'); setSidebarActiveTab('test-mode'); }}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all flex items-center gap-1.5 ${activeTab === 'test-mode' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                <Zap className="h-4 w-4" />
                <span>Test Mode</span>
              </button>
            </div>
          </div>
        </motion.div>

        {activeTab !== 'settings' && <SetupChecklist />}
        {warning && (
          <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">{warning}</div>
        )}

        {activeTab === 'scraper' ? (
          <>
            {scraper.message && (scraper.status === 'completed' || scraper.status === 'idle') && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
                <span className="text-sm text-emerald-100">{scraper.message}</span>
                <button type="button" onClick={() => { setActiveTab('leads'); setSidebarActiveTab('my-leads'); }} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 cursor-pointer">
                  View my leads
                </button>
              </div>
            )}
            <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5">
              {[
                { label: 'Workflow', value: scraper.status === 'running' ? 'RUNNING' : scraper.status.toUpperCase(), detail: scraper.status === 'running' ? 'Discovery active' : 'System ready', icon: Activity, color: scraper.status === 'running' ? 'text-amber-300' : 'text-emerald-300' },
                { label: 'Current stage', value: currentStage, detail: scraper.currentWebsite !== 'None' ? 'Website in progress' : 'Awaiting activity', icon: Layers, color: 'text-violet-300' },
                { label: 'Overall progress', value: `${scraper.progressPercent}%`, detail: `${scraper.keywordsCompleted} keywords complete`, icon: BarChart3, color: 'text-sky-300' },
                { label: 'Websites', value: `${scraper.websitesCrawled}/${scraper.businessesDiscovered ?? 0}`, detail: 'crawled / discovered', icon: Globe, color: 'text-cyan-300' },
                { label: 'Raw emails', value: emailStatsLoaded ? emailStats.raw : scraper.rawEmailsFound || scraper.emailsFound, detail: 'all extracted records', icon: Mail, color: 'text-amber-300' },
                { label: 'Valid emails', value: emailStatsLoaded ? emailStats.valid : scraper.validEmailsCount, detail: 'passed validation', icon: CheckCircle2, color: 'text-emerald-300' },
                { label: 'Leads saved', value: scraper.finalBusinessLeads ?? 0, detail: 'business records', icon: Database, color: 'text-emerald-300' },
              ].map((metric) => (
                <div key={metric.label} className="min-w-0 rounded-xl border border-zinc-800/80 bg-zinc-900/55 px-3.5 py-3 shadow-lg">
                  <div className="flex items-center gap-2 text-[9px] uppercase tracking-wider text-zinc-500"><metric.icon className={`h-3.5 w-3.5 ${metric.color}`} />{metric.label}</div>
                  <div className={`mt-1 truncate text-base font-bold ${metric.color}`}>{metric.value}</div>
                  <div className="mt-0.5 truncate text-[10px] text-zinc-600">{metric.detail}</div>
                </div>
              ))}
            </section>

            <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/45 px-4 sm:px-6 py-4 shadow-xl">
              <div className="flex items-center justify-between mb-3"><div className="flex items-center gap-2"><Activity className="h-4 w-4 text-violet-300" /><span className="text-[10px] uppercase tracking-[0.2em] font-bold text-zinc-400">Workflow progress</span></div><span className="text-xs text-zinc-500">{scraper.estimatedTimeRemaining} remaining</span></div>
              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                {funnelStages.map((stage, index) => (
                  <div key={stage} className="flex min-w-[92px] flex-1 items-center">
                    <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${index === currentStageIndex ? 'border-violet-300 bg-violet-500 text-white' : index < currentStageIndex ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300' : 'border-zinc-700 bg-zinc-950 text-zinc-600'}`}>{index + 1}</div>
                    <div className="ml-2 min-w-0"><div className={`truncate text-[10px] font-semibold ${index === currentStageIndex ? 'text-white' : index < currentStageIndex ? 'text-emerald-300' : 'text-zinc-600'}`}>{stage}</div><div className="truncate text-[9px] text-zinc-600">{index === 0 ? scraper.searchResultsFound ?? 0 : index === 1 ? scraper.businessesDiscovered ?? 0 : index === 2 ? scraper.websitesCrawled : index === 3 ? scraper.pagesCrawled ?? 0 : index === 4 ? scraper.validEmailsCount + scraper.invalidEmailsCount + scraper.duplicateEmailsCount : scraper.finalBusinessLeads ?? 0}</div></div>
                    {index < funnelStages.length - 1 && <div className={`mx-2 h-px flex-1 ${index < currentStageIndex ? 'bg-emerald-500/50' : 'bg-zinc-800'}`} />}
                  </div>
                ))}
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-950 border border-zinc-800"><motion.div className="h-full bg-violet-500" animate={{ width: `${scraper.progressPercent}%` }} transition={{ duration: 0.35 }} /></div>
            </section>

            {/* Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.7fr)] gap-5 items-start w-full">
          
          {/* Component 1: Start Getting Leads */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5 }}
            className="group relative flex flex-col justify-between p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/10 backdrop-blur-xl transition-all shadow-xl hover:border-violet-500/20"
          >
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20">
                  <Database className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Input & configuration</h3>
                  <span className="text-[10px] text-zinc-500 font-mono">What to look for and where</span>
                </div>
              </div>

              {/* Scraper configuration inputs */}
              <div className="space-y-4 pt-2">
                <div className="space-y-1.5">
                  <label className="text-[10px] text-zinc-400 uppercase tracking-wider font-semibold block">Target Keywords (comma-separated)</label>
                  <input
                    type="text"
                    disabled={scraper.status === 'running' || scraper.status === 'paused'}
                    value={keywordsInput}
                    onChange={(e) => setKeywordsInput(e.target.value)}
                    className="w-full px-4 py-2.5 bg-zinc-950/80 border border-zinc-800 rounded-xl text-zinc-200 text-xs focus:border-violet-500/50 outline-none transition-all disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] text-zinc-400 uppercase tracking-wider font-semibold block">Target Regions</label>
                  <div className="flex flex-wrap gap-2">
                    {REGIONS.filter(r => selectedRegions.has(r.key)).map(r => (
                      <span key={r.key} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-violet-500/10 border border-violet-500/30 rounded-lg text-xs text-violet-300 font-medium">
                        <CountryFlag country={r.key} width={20} /> {r.shortLabel}
                      </span>
                    ))}
                    {selectedRegions.size === 0 && (
                      <span className="text-xs text-red-400">No region selected</span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={scraper.status === 'running' || scraper.status === 'paused'}
                    onClick={() => setShowRegionModal(true)}
                    className="mt-1 inline-flex items-center gap-1 px-3 py-1.5 text-[10px] font-semibold text-zinc-400 bg-zinc-950/80 border border-zinc-800 hover:border-violet-500/30 hover:text-violet-300 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                  >
                    <MapPin className="h-3 w-3" /> Change Regions
                  </button>
                </div>
              </div>
            </div>

            {/* Action buttons (Pause, Resume, Cancel, Restart, Start) */}
            <div className="mt-8 pt-6 border-t border-zinc-800/60 flex flex-wrap gap-3 items-center justify-between">
              <span className="text-[10px] text-zinc-500 font-mono">
                Status: <span className="text-zinc-300 font-bold">{scraper.status.toUpperCase()}</span>
              </span>
              
              <div className="flex gap-2">
                {scraper.status === 'running' && (
                  <>
                    <button
                      onClick={pauseWorkflow}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 rounded-xl cursor-pointer active:scale-95 transition-all"
                    >
                      <Pause className="h-3.5 w-3.5" /> Pause
                    </button>
                    <button
                      onClick={cancelWorkflow}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-950/60 text-red-400 border border-red-900/40 hover:bg-red-900 hover:text-white rounded-xl cursor-pointer active:scale-95 transition-all"
                    >
                      <StopCircle className="h-3.5 w-3.5" /> Stop
                    </button>
                  </>
                )}

                {scraper.status === 'paused' && (
                  <>
                    <button
                      onClick={resumeWorkflow}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white rounded-xl cursor-pointer active:scale-95 transition-all"
                    >
                      <Play className="h-3.5 w-3.5" /> Resume
                    </button>
                    <button
                      onClick={cancelWorkflow}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-950/60 text-red-400 border border-red-900/40 hover:bg-red-900 hover:text-white rounded-xl cursor-pointer active:scale-95 transition-all"
                    >
                      <StopCircle className="h-3.5 w-3.5" /> Stop
                    </button>
                  </>
                )}

                {(scraper.status === 'idle' || scraper.status === 'completed' || scraper.status === 'failed' || scraper.status === 'quota_exceeded') && (
                  <button
                    onClick={startWorkflow}
                    disabled={triggerLoading}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white rounded-xl cursor-pointer shadow-lg active:scale-95 transition-all disabled:opacity-50"
                  >
                    {triggerLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    Find leads
                  </button>
                )}

                {(scraper.status === 'running' || scraper.status === 'paused' || scraper.status === 'completed' || scraper.status === 'failed' || scraper.status === 'quota_exceeded') && (
                  <button
                    onClick={restartWorkflow}
                    disabled={triggerLoading}
                    title="Restart workflow with new parameters"
                    className="p-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800 rounded-xl cursor-pointer active:scale-95 transition-all"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${triggerLoading ? 'animate-spin' : ''}`} />
                  </button>
                )}
              </div>
            </div>
          </motion.div>

          {/* Component 2: Monitoring Dashboard */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5 }}
            className="group relative flex flex-col justify-between p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/10 backdrop-blur-xl transition-all shadow-xl hover:border-emerald-500/20"
          >
            <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 blur-xl rounded-full group-hover:bg-emerald-500/10 transition-all pointer-events-none" />

            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <BarChart3 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">Crawling & extraction</h3>
                    <span className="text-[10px] text-zinc-500 font-mono">Real-Time Lead Extraction Logs</span>
                  </div>
                </div>
                {scraper.status === 'running' && (
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                )}
              </div>

              {/* Progress and Estimated Remaining Time */}
              <div className="hidden space-y-2">
                <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono">
                  <span>Crawl Progress</span>
                  <span>{scraper.progressPercent}%</span>
                </div>
                <div className="w-full bg-zinc-950 rounded-full h-1.5 overflow-hidden border border-zinc-800/40">
                  <motion.div
                    className="bg-gradient-to-r from-violet-600 to-emerald-500 h-full"
                    animate={{ width: `${scraper.progressPercent}%` }}
                    transition={{ duration: 0.5 }}
                  />
                </div>
              </div>

              {/* Error Banner */}
              {scraperError && (
                <div className="flex items-start gap-3 p-4 bg-red-950/40 border border-red-900/30 rounded-xl">
                  <AlertTriangle className="h-4 w-4 text-red-400 mt-0.5 flex-shrink-0" />
                  <div>
                    <span className="text-xs font-bold text-red-300 block">Something needs attention</span>
                    <span className="text-[11px] text-red-400/80 mt-0.5 block">{scraperError}</span>
                  </div>
                </div>
              )}

              {/* Advanced metrics panels */}
              <div className="hidden grid grid-cols-3 gap-3">
                <div className="p-3 bg-zinc-950/40 border border-zinc-800/40 rounded-xl flex flex-col justify-between">
                  <span className="text-[9px] text-zinc-500 uppercase font-semibold flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-emerald-500" /> Valid</span>
                  <span className="text-base font-bold text-white mt-1 block">{scraper.validEmailsCount}</span>
                </div>
                <div className="p-3 bg-zinc-950/40 border border-zinc-800/40 rounded-xl flex flex-col justify-between">
                  <span className="text-[9px] text-zinc-500 uppercase font-semibold flex items-center gap-1"><Copy className="h-3 w-3 text-amber-500" /> Duplicate</span>
                  <span className="text-base font-bold text-amber-500 mt-1 block">{scraper.duplicateEmailsCount}</span>
                </div>
                <div className="p-3 bg-zinc-950/40 border border-zinc-800/40 rounded-xl flex flex-col justify-between">
                  <span className="text-[9px] text-zinc-500 uppercase font-semibold flex items-center gap-1"><AlertTriangle className="h-3 w-3 text-red-500" /> Invalid</span>
                  <span className="text-base font-bold text-red-500 mt-1 block">{scraper.invalidEmailsCount}</span>
                </div>
              </div>

              {/* Diagnostics funnel — makes it obvious WHERE leads are lost
                  (search → businesses → crawl → pages → emails → contactable). */}
              <div className="hidden p-4 bg-zinc-950/30 border border-zinc-900 rounded-xl">
                <div className="flex items-center gap-1.5 mb-3">
                  <Layers className="h-3.5 w-3.5 text-violet-400" />
                  <span className="text-[10px] font-bold text-zinc-300 uppercase tracking-wider">Scraper Funnel</span>
                </div>
                <div className="space-y-1.5">
                  {[
                    { label: 'Search results', value: scraper.searchResultsFound ?? 0, color: 'text-sky-400' },
                    { label: 'Businesses discovered', value: scraper.businessesDiscovered ?? 0, color: 'text-sky-300' },
                    { label: 'Websites crawled', value: scraper.websitesCrawled ?? 0, color: 'text-violet-300' },
                    { label: 'Pages crawled', value: scraper.pagesCrawled ?? 0, color: 'text-violet-200' },
                    { label: 'Raw emails found', value: scraper.rawEmailsFound ?? scraper.emailsFound ?? 0, color: 'text-amber-300' },
                    { label: 'Business leads saved', value: scraper.finalBusinessLeads ?? 0, color: 'text-emerald-300' },
                    { label: '— with email', value: scraper.businessesWithEmail ?? 0, color: 'text-emerald-400' },
                    { label: '— without email', value: scraper.businessesWithoutEmail ?? 0, color: 'text-zinc-400' },
                    { label: 'Phone numbers found', value: scraper.phoneNumbersFound ?? 0, color: 'text-teal-300' },
                    { label: 'Contactable leads', value: scraper.contactableLeads ?? 0, color: 'text-emerald-400' },
                    { label: 'Failed websites', value: scraper.failedWebsites ?? 0, color: 'text-red-400' },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between text-[10px]">
                      <span className={`${row.label.startsWith('—') ? 'text-zinc-500 pl-3' : 'text-zinc-400'}`}>{row.label}</span>
                      <span className={`font-mono font-bold ${row.color}`}>{row.value}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 pt-2 border-t border-zinc-900 text-[9px] text-zinc-600 leading-relaxed">
                  A business is saved even when no email is found. Emails are only stored when discovered from a public source — never guessed.
                </p>
              </div>

              {scraper.googleSheetUrl && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                    <span className="text-xs font-semibold text-emerald-100">Sync Complete</span>
                  </div>
                  <a 
                    href={scraper.googleSheetUrl} 
                    target="_blank" 
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold rounded-lg transition-colors"
                  >
                    Open Google Sheet
                  </a>
                </div>
              )}

              {/* Active Task Details */}
              <div className="p-4 bg-zinc-950/30 border border-zinc-900 rounded-xl space-y-2.5 text-[10px] text-zinc-400">
                <div className="flex justify-between items-center border-b border-zinc-900 pb-1.5">
                  <span className="flex items-center gap-1"><Layers className="h-3 w-3 text-violet-400" /> Current Keyword:</span>
                  <span className="text-zinc-200 font-mono font-bold">{scraper.currentKeyword}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-900 pb-1.5">
                  <span className="flex items-center gap-1"><Globe className="h-3 w-3 text-sky-400" /> Target Country:</span>
                  <span className="text-zinc-200 font-mono">{scraper.currentCountry}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-900 pb-1.5">
                  <span className="flex items-center gap-1"><Search className="h-3 w-3 text-amber-400" /> Google Page / Query:</span>
                  <span className="text-zinc-200 font-mono truncate max-w-[180px]" title={scraper.currentQuery}>
                    (P.{scraper.googlePageNumber}) {scraper.currentQuery}
                  </span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-900 pb-1.5">
                  <span className="flex items-center gap-1"><FileSpreadsheet className="h-3 w-3 text-emerald-400" /> Websites Crawled:</span>
                  <span className="text-zinc-200 font-mono">{scraper.websitesCrawled} crawled</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="flex items-center gap-1"><Clock className="h-3 w-3 text-zinc-500" /> Remaining Time:</span>
                  <span className="text-zinc-200 font-mono font-bold">{scraper.estimatedTimeRemaining}</span>
                </div>
              </div>
            </div>

            {/* Active URL Log */}
            <div className="mt-5 pt-4 border-t border-zinc-800/40 flex items-center justify-between text-[10px] text-zinc-500">
              <span className="truncate max-w-[340px]" title={scraper.currentWebsite}>
                Active URL: <span className="text-zinc-400 font-mono">{scraper.currentWebsite}</span>
              </span>
              <span>Found: {scraper.emailsFound}</span>
            </div>
          </motion.div>

          {/* Component 3: AI Campaign & Pipeline Metrics */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6 }}
            className="group relative lg:col-span-2 flex flex-col justify-between p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/10 backdrop-blur-xl transition-all shadow-xl hover:border-blue-500/20"
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="p-3 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-white">AI Campaign & Pipeline</h3>
                    <span className="text-[10px] text-zinc-500 font-mono">Outreach & Conversion</span>
                  </div>
                </div>
              </div>

              {/* Campaign Metrics */}
              <div className="grid grid-cols-2 gap-4 mt-4">
                <div className="p-4 bg-zinc-950/40 border border-zinc-800/40 rounded-xl flex flex-col">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Emails Sent</span>
                  <span className="text-2xl font-black text-white mt-1">{scraper.emailsSent}</span>
                </div>
                <div className="p-4 bg-zinc-950/40 border border-zinc-800/40 rounded-xl flex flex-col">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Replies</span>
                  <span className="text-2xl font-black text-blue-400 mt-1">{scraper.emailsReplied}</span>
                </div>
                <div className="p-4 bg-zinc-950/40 border border-zinc-800/40 rounded-xl flex flex-col col-span-2 items-center justify-center border-l-4 border-l-emerald-500">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Meetings Booked</span>
                  <span className="text-3xl font-black text-emerald-400 mt-1">{scraper.meetingsBooked}</span>
                </div>
              </div>

              {/* Pipeline Progress Visualizer */}
              <div className="pt-4 border-t border-zinc-800/40 space-y-3">
                <h4 className="text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">Pipeline Progress</h4>
                
                <div className="flex items-center justify-between text-[10px] text-zinc-500">
                  <div className="flex flex-col items-center gap-1">
                    <div className="h-4 w-4 rounded-full bg-emerald-500/20 flex items-center justify-center"><CheckCircle2 className="h-2 w-2 text-emerald-400" /></div>
                    <span>Scraped</span>
                  </div>
                  <div className="flex-1 h-px bg-zinc-800 mx-2" />
                  <div className="flex flex-col items-center gap-1">
                    <div className={`h-4 w-4 rounded-full flex items-center justify-center ${scraper.emailsSent > 0 ? 'bg-emerald-500/20' : 'bg-zinc-800'}`}>
                      <CheckCircle2 className={`h-2 w-2 ${scraper.emailsSent > 0 ? 'text-emerald-400' : 'text-zinc-600'}`} />
                    </div>
                    <span>Sent</span>
                  </div>
                  <div className="flex-1 h-px bg-zinc-800 mx-2" />
                  <div className="flex flex-col items-center gap-1">
                    <div className={`h-4 w-4 rounded-full flex items-center justify-center ${scraper.emailsReplied > 0 ? 'bg-emerald-500/20' : 'bg-zinc-800'}`}>
                      <CheckCircle2 className={`h-2 w-2 ${scraper.emailsReplied > 0 ? 'text-emerald-400' : 'text-zinc-600'}`} />
                    </div>
                    <span>Replied</span>
                  </div>
                  <div className="flex-1 h-px bg-zinc-800 mx-2" />
                  <div className="flex flex-col items-center gap-1">
                    <div className={`h-4 w-4 rounded-full flex items-center justify-center ${scraper.meetingsBooked > 0 ? 'bg-emerald-500/20' : 'bg-zinc-800'}`}>
                      <CheckCircle2 className={`h-2 w-2 ${scraper.meetingsBooked > 0 ? 'text-emerald-400' : 'text-zinc-600'}`} />
                    </div>
                    <span>Booked</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>

        </div>

        <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 backdrop-blur-xl px-5 py-4 shadow-xl">
          <div className="flex items-center justify-between mb-3"><div className="flex items-center gap-2"><Layers className="h-4 w-4 text-violet-300" /><div><h2 className="text-sm font-bold text-white">Scraper funnel</h2><p className="text-[10px] text-zinc-600">Search through saved leads</p></div></div><span className="text-[10px] text-zinc-600">{scraper.failedWebsites ?? 0} failed websites</span></div>
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5">
            {[
              ['Search results', scraper.searchResultsFound ?? 0, 'text-sky-300'],
              ['Businesses', scraper.businessesDiscovered ?? 0, 'text-cyan-300'],
              ['Websites', scraper.websitesCrawled, 'text-violet-300'],
              ['Pages', scraper.pagesCrawled ?? 0, 'text-indigo-300'],
              ['Raw emails', scraper.rawEmailsFound ?? scraper.emailsFound, 'text-amber-300'],
              ['Valid', scraper.validEmailsCount, 'text-emerald-300'],
              ['Invalid', scraper.invalidEmailsCount, 'text-red-300'],
              ['Duplicates', scraper.duplicateEmailsCount, 'text-orange-300'],
              ['Leads saved', scraper.finalBusinessLeads ?? 0, 'text-emerald-300'],
            ].map(([label, value, color], index) => (
              <div key={String(label)} className="relative min-w-0 rounded-lg border border-zinc-800/70 bg-zinc-950/55 px-2.5 py-2">
                <div className="truncate text-[9px] uppercase tracking-wider text-zinc-600">{label}</div><div className={`mt-1 text-lg font-bold ${color}`}>{value}</div>
                {index < 8 && <div className="hidden lg:block absolute -right-1.5 top-1/2 h-px w-3 bg-zinc-700" />}
              </div>
            ))}
          </div>
        </section>

        <section className="hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/35 backdrop-blur-xl p-5 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-violet-300" />
                <span className="text-[10px] uppercase tracking-[0.2em] font-bold text-zinc-400">Live progress</span>
              </div>
              <div className="mt-2 flex items-baseline gap-3">
                <span className="text-xl font-bold text-white">{currentStage}</span>
                <span className="text-xs text-zinc-500">{scraper.currentWebsite !== 'None' ? scraper.currentWebsite : 'Waiting for workflow activity'}</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="px-4 py-2 rounded-lg bg-zinc-950/50 border border-zinc-800"><div className="text-[9px] uppercase text-zinc-600">Overall</div><div className="text-sm font-bold text-violet-300">{scraper.progressPercent}%</div></div>
              <div className="px-4 py-2 rounded-lg bg-zinc-950/50 border border-zinc-800"><div className="text-[9px] uppercase text-zinc-600">Websites</div><div className="text-sm font-bold text-sky-300">{scraper.websitesCrawled}/{scraper.businessesDiscovered ?? 0}</div></div>
              <div className="px-4 py-2 rounded-lg bg-zinc-950/50 border border-zinc-800"><div className="text-[9px] uppercase text-zinc-600">Elapsed</div><div className="text-sm font-bold text-emerald-300">{formatElapsed(elapsedSeconds)}</div></div>
            </div>
          </div>
          <div className="mt-5 flex items-center gap-1">
            {funnelStages.map((stage, index) => (
              <div key={stage} className="flex items-center flex-1 min-w-0">
                <div className={`h-2 w-2 shrink-0 rounded-full border ${index <= currentStageIndex ? 'bg-violet-400 border-violet-300' : 'bg-zinc-800 border-zinc-700'}`} />
                <span className={`ml-2 text-[10px] truncate ${index === currentStageIndex ? 'text-white font-bold' : index < currentStageIndex ? 'text-violet-300' : 'text-zinc-600'}`}>{stage}</span>
                {index < funnelStages.length - 1 && <div className={`mx-2 h-px flex-1 ${index < currentStageIndex ? 'bg-violet-500/60' : 'bg-zinc-800'}`} />}
              </div>
            ))}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-950 border border-zinc-800">
            <motion.div className="h-full bg-violet-500" animate={{ width: `${scraper.progressPercent}%` }} transition={{ duration: 0.35 }} />
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-zinc-600"><span>Current query: {scraper.currentQuery || 'None'}</span><span>ETA {scraper.estimatedTimeRemaining}</span></div>
        </section>

        {/* Raw email intelligence stays separate from outreach lead rows so invalid and duplicate discoveries remain inspectable. */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 backdrop-blur-xl shadow-xl overflow-hidden"
        >
          <div className="p-6 border-b border-zinc-800/70">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
              <div>
                <div className="flex items-center gap-2">
                  <Mail className="h-5 w-5 text-amber-300" />
                  <h2 className="text-lg font-bold text-white">Email intelligence</h2>
                </div>
                <p className="mt-1 text-xs text-zinc-500">Every extracted record is retained before outreach filtering.</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 min-w-0">
                {[
                  ['Raw found', emailStatsLoaded ? emailStats.raw : scraper.rawEmailsFound ?? scraper.emailsFound, 'text-amber-300', 'all' as EmailFilterKey],
                  ['Valid', emailStatsLoaded ? emailStats.valid : scraper.validEmailsCount, 'text-emerald-300', 'valid' as EmailFilterKey],
                  ['Invalid', emailStatsLoaded ? emailStats.invalid : scraper.invalidEmailsCount, 'text-red-300', 'invalid' as EmailFilterKey],
                  ['Duplicates', emailStatsLoaded ? emailStats.duplicate : scraper.duplicateEmailsCount, 'text-orange-300', 'duplicate' as EmailFilterKey],
                  ['Total records', emailStatsLoaded ? emailStats.raw + emailStats.withoutEmail : (scraper.rawEmailsFound ?? scraper.emailsFound ?? 0) + (scraper.businessesWithoutEmail ?? 0), 'text-white', 'all' as EmailFilterKey],
                ].map(([label, value, color, filter]) => (
                  <button
                    key={String(label)}
                    type="button"
                    onClick={() => applyEmailFilter(filter as EmailFilterKey)}
                    title={`Filter emails: ${label}`}
                    className="px-3 py-2 rounded-lg bg-zinc-950/60 border border-zinc-800/70 min-w-[88px] text-left hover:border-violet-500/40 transition-colors"
                  >
                    <div className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</div>
                    <div className={`mt-1 text-lg font-bold ${color}`}>{(value as number) ?? 0}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {[
                  ['all', 'All Emails'],
                  ['valid', 'Valid'],
                  ['invalid', 'Invalid'],
                  ['duplicate', 'Duplicates'],
                  ['without_email', 'Without Email'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => { setEmailRecordFilter(value as typeof emailRecordFilter); setEmailRecordPage(1); }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border ${emailRecordFilter === value
                      ? 'bg-violet-600/20 text-violet-200 border-violet-500/50'
                      : 'bg-zinc-950/50 text-zinc-400 border-zinc-800 hover:text-white'
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative w-full md:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-600" />
                <input
                  value={emailRecordSearch}
                  onChange={(event) => { setEmailRecordSearch(event.target.value); setEmailRecordPage(1); }}
                  placeholder="Search email, company, or website"
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-zinc-950/70 border border-zinc-800 text-xs text-white placeholder:text-zinc-600 outline-none focus:border-violet-500/50"
                />
              </div>
              <button
                type="button"
                onClick={exportEmailCsv}
                disabled={emailRecords.length === 0}
                title="Export current email view as CSV"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-950/60 text-[11px] font-semibold text-zinc-300 hover:border-violet-500/40 hover:text-white disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="bg-zinc-950/60 border-b border-zinc-800/70">
                <tr>
                  {['Email', 'Validation', 'Source website', 'Found on page', 'Business', ''].map((heading) => (
                    <th key={heading} className="px-5 py-3 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {emailRecords.length === 0 ? (
                  <tr><td colSpan={6} className="px-5 py-10 text-center text-zinc-600">{resultsId ? 'No email records match this view.' : 'Start a search to see the email addresses it finds.'}</td></tr>
                ) : emailRecords.map((record) => {
                  const statusStyle = record.validation_status === 'valid'
                    ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20'
                    : record.validation_status === 'invalid'
                      ? 'text-red-300 bg-red-500/10 border-red-500/20'
                      : record.validation_status === 'duplicate'
                        ? 'text-orange-300 bg-orange-500/10 border-orange-500/20'
                        : 'text-zinc-400 bg-zinc-800/50 border-zinc-700';
                  return (
                    <tr key={record.id} className="hover:bg-zinc-800/20">
                      <td className="px-5 py-3 font-mono text-zinc-200">{record.email || 'No email discovered'}</td>
                      <td className="px-5 py-3"><span className={`inline-flex px-2 py-1 rounded-md border text-[10px] font-semibold uppercase ${statusStyle}`}>{record.validation_status.replace('_', ' ')}</span>{record.validation_reason && <span className="block mt-1 text-[10px] text-zinc-600">{record.validation_reason}</span>}</td>
                      <td className="px-5 py-3 max-w-[220px] truncate text-zinc-400" title={record.source_website}>{record.source_website}</td>
                      <td className="px-5 py-3 max-w-[220px] truncate text-zinc-500" title={record.source_page || ''}>{record.source_page || 'Not available'}</td>
                      <td className="px-5 py-3 text-zinc-300">{record.business_name || 'Unknown business'}</td>
                      <td className="px-5 py-3"><a href={record.source_page || record.source_website} target="_blank" rel="noreferrer" className="text-violet-300 hover:text-violet-200"><ArrowUpRight className="h-4 w-4" /></a></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-zinc-800/70 text-[10px] text-zinc-600">
            <span>Showing {emailRecords.length} of {emailRecordTotal} matching records</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={emailRecordPage <= 1} onClick={() => setEmailRecordPage((page) => page - 1)} className="rounded border border-zinc-800 px-2 py-1 text-zinc-400 disabled:opacity-30">Previous</button>
              <span>Page {emailRecordPage} / {emailRecordPages}</span>
              <button type="button" disabled={emailRecordPage >= emailRecordPages} onClick={() => setEmailRecordPage((page) => page + 1)} className="rounded border border-zinc-800 px-2 py-1 text-zinc-400 disabled:opacity-30">Next</button>
            </div>
          </div>
        </motion.section>

        {/* AI Insights & Workflow Intelligence (replaces prominent Live Terminal) */}
        <AiInsights
          scraper={scraper}
          emailStats={emailStats}
          emailStatsLoaded={emailStatsLoaded}
          scraperError={scraperError}
          logs={logs}
          elapsedSeconds={elapsedSeconds}
          onFilterEmails={(status: EmailFilterKey) => applyEmailFilter(status)}
          onRefreshEmails={() => loadEmailRecords(emailRecordPage, emailRecordFilter, emailRecordSearch)}
          onRestartWorkflow={() => restartWorkflow()}
          onOpenDiagnostics={() => setDiagnosticsOpen((v: boolean) => !v)}
        />

        {/* Diagnostics: technical logs preserved in a secondary collapsible panel */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className={`mt-2 p-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 backdrop-blur-xl shadow-xl flex flex-col ${diagnosticsOpen ? 'h-[300px]' : 'h-auto'}`}
        >
          <div className={`flex items-center justify-between gap-3 ${diagnosticsOpen ? 'mb-3 pb-3 border-b border-zinc-800/60' : ''}`}>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setDiagnosticsOpen((open: boolean) => !open)} className="flex items-center gap-2 text-left">
                <Terminal className="h-4 w-4 text-zinc-400" />
                <h3 className="text-sm font-bold text-zinc-300 font-mono tracking-wider">DIAGNOSTICS</h3>
                <span className="text-[10px] text-zinc-600">{diagnosticsOpen ? 'Collapse' : 'Expand'} · {logs.length} events</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              {hasUnreadLogs && !autoScrollLogs && (
                <button
                  type="button"
                  onClick={scrollLogsToBottom}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20"
                >
                  <ArrowUpRight className="h-3 w-3 rotate-180" /> New logs
                </button>
              )}
              <button
                type="button"
                onClick={() => setAutoScrollLogs((enabled) => !enabled)}
                aria-pressed={autoScrollLogs}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-semibold ${autoScrollLogs
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                  }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${autoScrollLogs ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
                Auto-scroll {autoScrollLogs ? 'On' : 'Off'}
              </button>
            </div>
          </div>
          
          {diagnosticsOpen && <div 
            ref={scrollContainerRef}
            onScroll={handleLogsScroll}
            className="flex-1 min-h-0 overflow-y-auto space-y-1.5 font-mono text-[11px] text-zinc-400 pr-2"
          >
            {logs.length === 0 ? (
              <div className="text-zinc-600 italic">Waiting for scraper to start...</div>
            ) : (
              logs.map((log, i) => (
                <div key={i} className="flex gap-3 hover:bg-zinc-800/30 px-1 py-0.5 rounded">
                  <span className="text-zinc-600 shrink-0">[{new Date().toLocaleTimeString()}]</span>
                  <span className={log.includes('Error') || log.includes('FATAL') || log.includes('Failed') ? 'text-red-400' : log.includes('Found') || log.includes('Resolved') ? 'text-emerald-400' : 'text-zinc-300'}>{log}</span>
                </div>
              ))
            )}
            <div ref={logsEndRef} />
          </div>}
        </motion.div>
          </>
        ) : activeTab === 'leads' ? (
          <MyLeads onStart={() => { setActiveTab('scraper'); setSidebarActiveTab('lead-discovery'); setShowRegionModal(true); }} />
        ) : activeTab === 'campaigns' ? (
          <CollectedData />
        ) : activeTab === 'analytics' ? (
          <Analytics onStart={() => { setActiveTab('scraper'); setSidebarActiveTab('lead-discovery'); setShowRegionModal(true); }} />
        ) : activeTab === 'settings' ? (
          <SettingsTab />
        ) : (
          <TestModeTab session={session} />
        )}
      </main>
      </div>

      {/* SaaS Premium Footer */}
      <footer className="z-10 relative py-6 border-t border-zinc-900 text-center text-xs text-zinc-500 bg-zinc-950/20">
        <div className="flex items-center justify-center gap-2">
          <Shield className="h-3.5 w-3.5 text-violet-500/70" />
          <span>Secured with Supabase Auth & Google Cloud Security Platform</span>
        </div>
      </footer>

      {/* Region Selection Modal */}
      {showRegionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowRegionModal(false)}
          />
          {/* Modal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="relative w-full max-w-md mx-4 p-8 rounded-2xl border border-zinc-700/60 bg-zinc-900/95 backdrop-blur-xl shadow-2xl shadow-violet-500/10 max-h-[90vh] overflow-y-auto"
          >
            {/* Close button */}
            <button
              onClick={() => setShowRegionModal(false)}
              className="absolute top-4 right-4 p-1.5 text-zinc-500 hover:text-white rounded-lg hover:bg-zinc-800 transition-all cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Header */}
            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center p-3 rounded-xl bg-violet-500/10 border border-violet-500/20 mb-3">
                <Globe className="h-6 w-6 text-violet-400" />
              </div>
              <h3 className="text-xl font-bold text-white">Find leads</h3>
              <p className="text-xs text-zinc-500 mt-1">Choose what to look for and where</p>
            </div>

            <div className="mb-6 space-y-4">
              <div>
                <label htmlFor="run-keywords" className="mb-1.5 block text-sm font-bold text-white">Business types</label>
                <input
                  id="run-keywords"
                  value={keywordsInput}
                  onChange={(e) => setKeywordsInput(e.target.value)}
                  placeholder="Dentist, Plumber"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500/60"
                />
                <p className="mt-1.5 text-xs text-zinc-500">Separate with commas. To target one city, write it out: dentist in Leeds.</p>
              </div>
              <div>
                <span className="mb-1.5 block text-sm font-bold text-white">How many leads?</span>
                <div className="grid grid-cols-4 gap-2">
                  {[25, 50, 100, 250].map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      aria-pressed={maxLeads === amount}
                      onClick={() => setMaxLeads(amount)}
                      className={`rounded-lg border-2 py-2 text-sm font-semibold cursor-pointer ${maxLeads === amount ? 'border-violet-500/60 bg-violet-500/10 text-white' : 'border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700'}`}
                    >
                      {amount}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-zinc-500">The search stops at this number. More leads use more search credits.</p>
              </div>
              <div>
                <span className="mb-1.5 block text-sm font-bold text-white">After the leads are found</span>
                <div className="space-y-2">
                  {[
                    { value: false, title: 'Only save the leads', text: 'You decide later who gets an email.' },
                    { value: true, title: 'Write and send emails', text: 'AI writes the emails and sends them from your Gmail, up to your daily limit.' },
                  ].map((option) => (
                    <button
                      key={option.title}
                      type="button"
                      aria-pressed={continueToEmail === option.value}
                      onClick={() => setContinueToEmail(option.value)}
                      className={`w-full rounded-lg border-2 px-3 py-2.5 text-left cursor-pointer ${continueToEmail === option.value ? 'border-violet-500/60 bg-violet-500/10' : 'border-zinc-800 bg-zinc-950/40 hover:border-zinc-700'}`}
                    >
                      <span className="block text-sm font-semibold text-white">{option.title}</span>
                      <span className="block text-xs text-zinc-400">{option.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Region Cards */}
            <h4 className="mb-2 text-sm font-bold text-white">Countries</h4>
            <div className="space-y-3 mb-6">
              {REGIONS.map(region => {
                const isSelected = selectedRegions.has(region.key);
                return (
                  <button
                    key={region.key}
                    type="button"
                    onClick={() => toggleRegion(region.key)}
                    className={`w-full flex items-center gap-4 p-4 rounded-xl border-2 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-violet-500/60 bg-violet-500/10 shadow-[0_0_15px_rgba(124,58,237,0.15)]'
                        : 'border-zinc-800 bg-zinc-950/40 hover:border-zinc-700'
                    }`}
                  >
                    <CountryFlag country={region.key} width={40} />
                    <div className="flex-1 text-left">
                      <span className={`text-sm font-bold ${
                        isSelected ? 'text-white' : 'text-zinc-400'
                      }`}>{region.label}</span>
                      <span className="block text-[10px] text-zinc-500 font-mono">{region.shortLabel}</span>
                    </div>
                    <div className={`h-5 w-5 rounded-full border-2 flex items-center justify-center transition-all ${
                      isSelected
                        ? 'border-violet-500 bg-violet-500'
                        : 'border-zinc-700'
                    }`}>
                      {isSelected && <CheckCircle2 className="h-3 w-3 text-white" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Service Focus */}
            <div className="mb-6">
              <h4 className="text-sm font-bold text-white">Which services should we pitch?</h4>
              <p className="text-xs text-zinc-500 mt-1 mb-3">
                Pick the services to focus outreach on. Leave all unchecked to let AI recommend the best fit per lead.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SERVICES.map(service => {
                  const isSelected = selectedServices.has(service.key);
                  return (
                    <button
                      key={service.key}
                      type="button"
                      onClick={() => toggleService(service.key)}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border-2 text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-violet-500/60 bg-violet-500/10'
                          : 'border-zinc-800 bg-zinc-950/40 hover:border-zinc-700'
                      }`}
                    >
                      <div className={`h-4 w-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                        isSelected ? 'border-violet-500 bg-violet-500' : 'border-zinc-700'
                      }`}>
                        {isSelected && <CheckCircle2 className="h-2.5 w-2.5 text-white" />}
                      </div>
                      <span className={`text-xs font-semibold ${isSelected ? 'text-white' : 'text-zinc-400'}`}>
                        {service.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Let AI recommend toggle */}
              <button
                type="button"
                onClick={() => setAutoRecommend(v => !v)}
                className="w-full flex items-center gap-2 mt-3 px-3 py-2.5 rounded-lg border border-zinc-800 bg-zinc-950/40 hover:border-zinc-700 transition-all cursor-pointer"
              >
                <div className={`h-4 w-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                  autoRecommend ? 'border-violet-500 bg-violet-500' : 'border-zinc-700'
                }`}>
                  {autoRecommend && <CheckCircle2 className="h-2.5 w-2.5 text-white" />}
                </div>
                <span className="text-xs font-semibold text-zinc-300 text-left flex-1">
                  Let AI recommend the best service per lead
                </span>
              </button>

              {/* Research depth */}
              <div className="mt-3">
                <p className="text-[11px] font-semibold text-zinc-500 mb-2">Research Depth</p>
                <div className="grid grid-cols-2 gap-2">
                  {(['standard', 'deep'] as const).map(depth => (
                    <button
                      key={depth}
                      type="button"
                      onClick={() => setResearchDepth(depth)}
                      className={`px-3 py-2 rounded-lg border-2 text-xs font-semibold capitalize transition-all cursor-pointer ${
                        researchDepth === depth
                          ? 'border-violet-500/60 bg-violet-500/10 text-white'
                          : 'border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      {depth}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {selectedRegions.size === 0 && (
              <div className="flex items-center gap-2 px-3 py-2 mb-4 rounded-lg bg-red-950/40 border border-red-900/30">
                <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
                <span className="text-xs text-red-400">Select at least one region to continue</span>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex gap-3">
              <button
                onClick={() => setShowRegionModal(false)}
                className="flex-1 px-4 py-2.5 text-xs font-semibold text-zinc-400 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 rounded-xl cursor-pointer transition-all"
              >
                Cancel
              </button>
              <button
                onClick={confirmAndStartWorkflow}
                disabled={selectedRegions.size === 0 || !keywordsInput.trim() || triggerLoading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white rounded-xl cursor-pointer shadow-lg transition-all disabled:opacity-50"
              >
                {triggerLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                Find leads
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
