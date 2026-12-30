'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../store/authStore';
import { Play, BarChart3, LogOut, Loader2, StopCircle, Pause, RefreshCw, Search, FileSpreadsheet, Settings2, CheckCircle2, AlertTriangle, X, Download, Users, FolderOpen, FlaskConical, BookOpen, ChevronDown, ExternalLink, Flame, MessageSquareReply } from 'lucide-react';
import { socket } from '../lib/socket';
import { api } from '../lib/api';
import { BACKEND_URL } from '../lib/api';
import { MyLeads } from '../components/MyLeads';
import { Analytics } from '../components/Analytics';
import { SettingsTab } from '../components/SettingsTab';
import { SetupChecklist } from '../components/SetupChecklist';
import { CollectedData } from '../components/CollectedData';
import { CountryFlag } from '../components/CountryFlag';
import { TestModeTab } from '../components/TestModeTab';
import { LandingPage } from '../components/LandingPage';
import { DownloadApkButton, InstallAppButton } from '../components/AppInstall';
import { KeywordPicker } from '../components/KeywordPicker';
import { PhoneTabBar } from '../components/PhoneTabBar';
import { currentSubscription, playTone } from '../lib/notifications';
import { AppSplash } from '../components/AppSplash';
import { NotifyPrompt } from '../components/NotifyPrompt';
import { RepliesPage } from '../components/RepliesPage';
import { NoAccess } from '../components/NoAccess';
import { SenderPrompt } from '../components/SenderSettings';
import { WarmupTab } from '../components/WarmupTab';
import type { EmailFilterKey } from '../components/insightsTypes';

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



type Tab = 'scraper' | 'leads' | 'campaigns' | 'replies' | 'analytics' | 'warmup' | 'settings' | 'test-mode';

export default function Home() {
  const router = useRouter();
  // True inside the installed Android app (or an installed web app), where there is no landing page.
  const [installedApp, setInstalledApp] = useState(false);
  useEffect(() => {
    const installed =
      window.matchMedia('(display-mode: standalone)').matches ||
      document.referrer.startsWith('android-app://') ||
      new URLSearchParams(window.location.search).get('source') === 'app';
    const timer = window.setTimeout(() => setInstalledApp(installed), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const { user, session, isLoading, logout, loginWithGoogle } = useAuthStore();
  // The installed app goes straight to sign-in when nobody is signed in.
  useEffect(() => {
    if (installedApp && !isLoading && !session) router.replace('/login');
  }, [installedApp, isLoading, session, router]);
  const [googleReconnect, setGoogleReconnect] = useState<{ message: string } | null>(null);
  const [senderProblem, setSenderProblem] = useState<string | null>(null);
  const [askSender, setAskSender] = useState(false);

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
  const [activeTab, setActiveTab] = useState<Tab>('scraper');
  /** Replies from leads waiting for an answer (shown on the Replies menu item). */
  const [openReplies, setOpenReplies] = useState(0);
  // How many replies wait for an answer, kept fresh while any page is open.
  useEffect(() => {
    const token = session?.access_token;
    if (!token) return;
    const count = () =>
      api<{ replies: { status: string }[] }>('/api/replies', token)
        .then((data) => setOpenReplies(data.replies.filter((r) => r.status === 'draft' || r.status === 'failed').length))
        .catch(() => undefined);
    const first = window.setTimeout(count, 0);
    for (const event of ['reply:draft', 'reply:sent', 'reply:failed']) socket.on(event, count);
    return () => {
      window.clearTimeout(first);
      for (const event of ['reply:draft', 'reply:sent', 'reply:failed']) socket.off(event, count);
    };
  }, [session?.access_token]);
  // A notification can open a page: from the address (?tab=campaigns) or a message from the service worker.
  useEffect(() => {
    const pages: Tab[] = ['scraper', 'leads', 'campaigns', 'replies', 'analytics', 'warmup', 'settings', 'test-mode'];
    const open = (tab: string | null) => {
      if (tab && (pages as string[]).includes(tab)) setActiveTab(tab as Tab);
    };
    const timer = window.setTimeout(() => open(new URLSearchParams(window.location.search).get('tab')), 0);
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'open-tab') open(event.data.tab);
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      window.clearTimeout(timer);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, []);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [showRegionModal, setShowRegionModal] = useState(false);
  const [selectedRegions, setSelectedRegions] = useState<Set<string>>(new Set(['United Kingdom', 'United States', 'Canada']));
  const [selectedServices, setSelectedServices] = useState<Set<string>>(new Set());
  const [autoRecommend, setAutoRecommend] = useState<boolean>(true);
  const [researchDepth, setResearchDepth] = useState<'standard' | 'deep'>('standard');
  const [maxLeads, setMaxLeads] = useState(50);
  const [continueToEmail, setContinueToEmail] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [keywordsInput, setKeywordsInput] = useState<string>('roofing contractor, HVAC contractor, plumber');
  // One city for every business type ('' = the whole country), picked in the New search window.
  const [searchCity, setSearchCity] = useState<{ city: string; country: string } | null>(null);
  // Countries ticked before a city narrowed the search to one; brought back when the city is cleared.
  const regionsBeforeCity = useRef<Set<string> | null>(null);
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

  // Email records are stored under the sheet ID, or the run ID when there is no sheet.
  const resultsId = scraper.spreadsheetId || scraper.campaignId || '';

  const applyEmailFilter = (status: EmailFilterKey) => {
    setEmailRecordFilter(status);
    setEmailRecordPage(1);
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
      // The tone for live updates, on devices that don't get notifications (those play it from the notification).
      let pushHere = false;
      void currentSubscription().then((sub) => { pushHere = Boolean(sub); }).catch(() => undefined);
      const chime = () => { if (!pushHere) playTone(); };
      const onComplete = (data: { leadsCount: number; googleSheetUrl?: string }) => {
        chime();
        setScraper((prev) => ({ ...prev, status: 'completed', googleSheetUrl: data.googleSheetUrl }));
      };
      const onSent = () => setScraper((prev) => ({ ...prev, emailsSent: (prev.emailsSent || 0) + 1 }));
      const onReplied = () => {
        chime();
        setScraper((prev) => ({ ...prev, emailsReplied: (prev.emailsReplied || 0) + 1 }));
      };
      const onBooked = () => {
        chime();
        setScraper((prev) => ({ ...prev, meetingsBooked: (prev.meetingsBooked || 0) + 1 }));
      };
      const onError = (data: { message: string }) => setScraperError(data.message);
      const onWarning = (data: { message: string }) => setWarning(data.message);
      const onSenderProblem = (data: { message: string }) => setSenderProblem(data?.message || 'Your From address can no longer be used.');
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
        'sender:not_ready': onSenderProblem,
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

  // Is this Google account on the access list? Older backends without the
  // lock answer 404, and then the app behaves as before.
  const [access, setAccess] = useState<{ allowed: boolean; owner: boolean; email: string } | null>(null);
  useEffect(() => {
    if (!session?.access_token) { setAccess(null); return; }
    let cancelled = false;
    fetch(`${BACKEND_URL}/api/access/me`, { headers: { Authorization: `Bearer ${session.access_token}` } })
      .then(async (res) => {
        const data = res.ok ? await res.json() : null;
        if (!cancelled) setAccess(data ? { allowed: !!data.allowed, owner: !!data.owner, email: data.email || '' } : { allowed: true, owner: false, email: '' });
      })
      .catch(() => { if (!cancelled) setAccess({ allowed: true, owner: false, email: '' }); });
    return () => { cancelled = true; };
  }, [session?.access_token]);

  // After sign-in, ask which address emails come from until it has been chosen.
  useEffect(() => {
    if (!session?.access_token || !access?.allowed) return;
    let cancelled = false;
    fetch(`${BACKEND_URL}/api/sender`, { headers: { Authorization: `Bearer ${session.access_token}` } })
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (data?.choice && !data.choice.chosen) setAskSender(true);
        if (data && data.currentOk === false) setSenderProblem(`${data.choice.fromEmail} is no longer confirmed in your Gmail, so sending is paused. Choose another From address in Settings.`);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [session?.access_token, access?.allowed]);

  if (isLoading) {
    return (
      <AppSplash />
    );
  }

  // Inside the installed app, signing in comes first; the marketing page is for the website.
  if (!session) return installedApp ? <AppSplash /> : <LandingPage onStart={() => router.push('/login')} />;

  if (!access) {
    return (
      <AppSplash />
    );
  }

  if (!access.allowed) return <NoAccess email={access.email || user?.email || ''} onSignOut={logout} />;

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

  /** The business types to search, each limited to the chosen city when one is picked for a ticked country. */
  const searchKeywords = () => {
    const types = keywordsInput.split(',').map((k) => k.trim()).filter(Boolean);
    const city = searchCity && selectedRegions.has(searchCity.country) ? searchCity.city : '';
    return city ? types.map((t) => (/\sin\s/i.test(t) ? t : `${t} in ${city}`)) : types;
  };

  const confirmAndStartWorkflow = async () => {
    if (selectedRegions.size === 0) return;
    setShowRegionModal(false);
    setScraperError(null);
    setTriggerLoading(true);
    setWorkflowStartedAt(Date.now());
    setElapsedSeconds(0);
    const keywords = searchKeywords();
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
    const keywords = searchKeywords();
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

  const username = user?.email ? user.email.split('@')[0] : 'User';
  const formatElapsed = (seconds: number) => `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;

  const NAV_MAIN: { tab: Tab; label: string; icon: typeof Search; help: string }[] = [
    { tab: 'scraper', label: 'Find leads', icon: Search, help: 'Search for businesses and collect their public contact details.' },
    { tab: 'leads', label: 'My leads', icon: Users, help: 'Every lead you have saved. Pick some to research, write to and email.' },
    { tab: 'campaigns', label: 'Campaigns', icon: FolderOpen, help: 'Each search is kept as a campaign with its own Google Sheet.' },
    { tab: 'replies', label: 'Replies', icon: MessageSquareReply, help: 'Leads who wrote back. The AI writes an answer; you check it and it goes out in their working hours.' },
  ];
  const NAV_MORE: { tab: Tab; label: string; icon: typeof Search; help: string }[] = [
    { tab: 'analytics', label: 'Results', icon: BarChart3, help: 'Emails sent, replies and meetings booked.' },
    { tab: 'warmup', label: 'Warm-up', icon: Flame, help: 'Build trust for your sending address by exchanging everyday emails between your accounts.' },
    { tab: 'settings', label: 'Settings', icon: Settings2, help: 'Your details, sender name and daily email limit.' },
    { tab: 'test-mode', label: 'Test mode', icon: FlaskConical, help: 'Try every step on one business before a real run.' },
  ];
  const page = [...NAV_MAIN, ...NAV_MORE].find((item) => item.tab === activeTab) ?? NAV_MAIN[0];
  const openNewSearch = () => { setActiveTab('scraper'); setShowRegionModal(true); };

  const isActive = scraper.status === 'running' || scraper.status === 'paused';
  const canStart = !isActive;
  const hasRun = scraper.status !== 'idle' || scraper.websitesCrawled > 0 || (scraper.finalBusinessLeads ?? 0) > 0;
  const emailsFound = emailStatsLoaded ? emailStats.raw : (scraper.rawEmailsFound ?? scraper.emailsFound ?? 0);
  const regionNames = REGIONS.filter((r) => selectedRegions.has(r.key)).map((r) => r.label);
  const known = (value: string) => value && value !== 'None';

  const statusTitle =
    scraper.status === 'running' ? (known(scraper.currentKeyword) ? `Searching for ${scraper.currentKeyword}${known(scraper.currentCountry) ? ` in ${scraper.currentCountry}` : ''}` : 'Starting the search')
    : scraper.status === 'paused' ? 'Search paused'
    : scraper.status === 'completed' ? `Search finished with ${scraper.finalBusinessLeads ?? 0} leads saved`
    : scraper.status === 'quota_exceeded' ? 'Search stopped: no search credits left'
    : scraper.status === 'failed' ? 'Search stopped because of an error'
    : hasRun ? 'No search running' : 'Start your first search';
  const statusDetail =
    scraper.status === 'running' ? (known(scraper.currentWebsite) ? `Reading ${scraper.currentWebsite}` : 'Looking up businesses on Google')
    : scraper.status === 'paused' ? 'Nothing is lost. Resume to carry on from where it stopped.'
    : scraper.status === 'completed' ? (scraper.message || 'Open My leads to research them and write emails.')
    : scraper.status === 'quota_exceeded' ? 'Add credits to your Serper account, then start the search again.'
    : scraper.status === 'failed' ? (scraperError || 'Open the activity log below to see what went wrong.')
    : `Next search: ${keywordsInput || 'no business types yet'}${searchCity && selectedRegions.has(searchCity.country) ? `, in ${searchCity.city}, ${searchCity.country}` : regionNames.length ? `, in ${regionNames.join(', ')}` : ''}.`;

  // A business often lists several addresses; each lead gets the best one, so these two numbers differ.
  const keyNumbers: { label: string; value: number; note?: string }[] = [
    { label: 'Businesses found', value: scraper.businessesDiscovered ?? 0 },
    { label: 'Websites checked', value: scraper.websitesCrawled ?? 0 },
    {
      label: 'Leads with email',
      value: scraper.businessesWithEmail ?? 0,
      note: emailsFound ? `${emailsFound} ${emailsFound === 1 ? 'address' : 'addresses'} found, best one kept per business` : undefined,
    },
    { label: 'Leads saved', value: scraper.finalBusinessLeads ?? 0 },
  ];
  const moreNumbers: [string, number][] = [
    ['Google results', scraper.searchResultsFound ?? 0],
    ['Pages read', scraper.pagesCrawled ?? 0],
    ['Email addresses found', emailsFound ?? 0],
    ['Leads without an email', scraper.businessesWithoutEmail ?? 0],
    ['Phone numbers found', scraper.phoneNumbersFound ?? 0],
    ['Leads you can contact', scraper.contactableLeads ?? 0],
    ['Emails that passed the check', emailStatsLoaded ? emailStats.valid : scraper.validEmailsCount],
    ['Emails that failed the check', emailStatsLoaded ? emailStats.invalid : scraper.invalidEmailsCount],
    ['Repeated emails', emailStatsLoaded ? emailStats.duplicate : scraper.duplicateEmailsCount],
    ['Websites that would not open', scraper.failedWebsites ?? 0],
  ];
  const emailFilters: [typeof emailRecordFilter, string, number][] = [
    ['all', 'All', emailStatsLoaded ? emailStats.raw + emailStats.withoutEmail : emailsFound],
    ['valid', 'Passed', emailStatsLoaded ? emailStats.valid : scraper.validEmailsCount],
    ['invalid', 'Failed', emailStatsLoaded ? emailStats.invalid : scraper.invalidEmailsCount],
    ['duplicate', 'Repeated', emailStatsLoaded ? emailStats.duplicate : scraper.duplicateEmailsCount],
    ['without_email', 'No email', emailStatsLoaded ? emailStats.withoutEmail : scraper.businessesWithoutEmail ?? 0],
  ];
  const checkLabel: Record<RawEmailRecord['validation_status'], { text: string; dot: string }> = {
    valid: { text: 'Passed', dot: 'bg-[#1D6E44]' },
    invalid: { text: 'Failed', dot: 'bg-[#B42330]' },
    duplicate: { text: 'Repeated', dot: 'bg-[#A0600A]' },
    without_email: { text: 'No email', dot: 'bg-[#848B98]' },
  };

  const NavButton = ({ item }: { item: typeof NAV_MAIN[number] }) => {
    const on = activeTab === item.tab;
    return (
      <button
        type="button"
        onClick={() => setActiveTab(item.tab)}
        aria-current={on ? 'page' : undefined}
        className={`flex w-full items-center gap-3 rounded-[5px] px-3 py-2 text-left text-[14px] ${on ? 'bg-[#E8EDF8] font-semibold text-[#1B3272]' : 'text-[#363C47] hover:bg-[#F4F5F7]'}`}
      >
        <item.icon className={`h-[17px] w-[17px] shrink-0 ${on ? 'text-[#23408F]' : 'text-[#848B98]'}`} strokeWidth={on ? 2.2 : 1.8} />
        {item.label}
        {item.tab === 'scraper' && isActive && <span className="ml-auto text-[12px] font-medium text-[#23408F]">{scraper.progressPercent}%</span>}
        {item.tab === 'replies' && openReplies > 0 && <span className="ml-auto min-w-[20px] rounded-full bg-[#23408F] px-1.5 text-center text-[12px] font-semibold text-[#fff]">{openReplies}</span>}
      </button>
    );
  };

  return (
    <div className="desk flex min-h-screen w-full flex-col">
      <div className="airmail" aria-hidden="true" />

      {senderProblem && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3D2D4] bg-[#FBE9EA] px-5 py-2.5 text-[14px] text-[#871A22]">
          <span>{senderProblem}</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setActiveTab('settings'); setSenderProblem(null); }} className="desk-btn-quiet">Open Settings</button>
          </div>
        </div>
      )}

      {googleReconnect && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1DFC2] bg-[#FAF0DF] px-5 py-2.5 text-[14px] text-[#6F4206]">
          <span>{googleReconnect.message}</span>
          <button type="button" onClick={() => loginWithGoogle()} className="desk-btn-quiet">Reconnect Google</button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 flex-col border-r border-[#DDE0E6] bg-[#fff] md:flex">
          <div className="flex items-center gap-2.5 px-5 pb-5 pt-5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[5px] bg-[#23408F] text-[15px] font-bold text-[#fff]">D</span>
            <span className="text-[15px] font-semibold leading-tight">The Dev Scales<br /><span className="font-normal text-[#5E6573]">Outreach desk</span></span>
          </div>
          <nav className="flex flex-1 flex-col gap-0.5 px-3" aria-label="Main">
            {NAV_MAIN.map((item) => <NavButton key={item.tab} item={item} />)}
            <div className="my-3 border-t border-[#DDE0E6]" />
            {NAV_MORE.map((item) => <NavButton key={item.tab} item={item} />)}
            <a href="/handbook" target="_blank" rel="noreferrer" className="flex w-full items-center gap-3 rounded-[5px] px-3 py-2 text-left text-[14px] text-[#363C47] hover:bg-[#F4F5F7]">
              <BookOpen className="h-[17px] w-[17px] text-[#848B98]" strokeWidth={1.8} /> Handbook
            </a>
          </nav>
          <div className="border-t border-[#DDE0E6] px-5 py-4">
            <div className="truncate text-[13px] font-semibold" title={user?.email}>{username}</div>
            <div className="truncate text-[12px] text-[#5E6573]">{user?.email}</div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 text-[13px] text-[#5E6573] hover:text-[#1B1F27]">
                <LogOut className="h-3.5 w-3.5" /> Sign out
              </button>
              <InstallAppButton />
            </div>
            <DownloadApkButton className="mt-3 inline-flex items-center gap-1.5 rounded-[5px] border border-[#C5CAD3] px-2.5 py-1.5 text-[13px] font-semibold text-[#23408F] hover:bg-[#F2F5FB]" />
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <PhoneTabBar
            main={NAV_MAIN}
            more={NAV_MORE}
            active={activeTab}
            onPick={setActiveTab}
            email={user?.email}
            name={username}
            onLogout={logout}
            searchPercent={isActive ? scraper.progressPercent : null}
            badges={{ replies: openReplies }}
          />
          {/* Phones: a slim top bar here and a tab bar at the bottom, like an app */}
          <div className="sticky top-0 z-30 flex items-center justify-between border-b border-[#DDE0E6] bg-[#fff] px-4 py-2.5 md:hidden">
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] bg-[#23408F] text-[13px] font-bold text-[#fff]">D</span>
              <span className="truncate text-[15px] font-semibold">{page.label}</span>
            </span>
            {isActive && activeTab !== 'scraper' ? (
              <button type="button" onClick={() => setActiveTab('scraper')} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-[#23408F]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {scraper.progressPercent}%
              </button>
            ) : (
              <span className="flex shrink-0 items-center gap-3">
                <InstallAppButton />
                <DownloadApkButton compact androidOnly />
              </span>
            )}
          </div>

          <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:px-8 md:py-7">
            <header className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="hidden text-[26px] font-semibold leading-tight tracking-[-0.01em] md:block">{page.label}</h1>
                <p className="text-[14px] text-[#5E6573] md:mt-1">{page.help}</p>
              </div>
              {activeTab !== 'scraper' && isActive && (
                <button type="button" onClick={() => setActiveTab('scraper')} className="desk-btn-quiet hidden md:inline-flex">
                  <Loader2 className="h-4 w-4 animate-spin text-[#23408F]" /> Search running, {scraper.progressPercent}%
                </button>
              )}
            </header>

            {(activeTab === 'scraper' || activeTab === 'leads') && <SetupChecklist />}
            {warning && (
              <div role="status" className="rounded-[6px] border border-[#F1DFC2] bg-[#FAF0DF] px-4 py-3 text-[14px] text-[#6F4206]">{warning}</div>
            )}

            {activeTab === 'scraper' ? (
              <>
                {/* Status: what is happening now, and the one thing to do next */}
                <section className="desk-panel">
                  <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
                    <div className="min-w-0 max-w-[62ch]">
                      <h2 className="flex items-center gap-2 text-[18px] font-semibold">
                        {scraper.status === 'running' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#23408F]" />}
                        {scraper.status === 'completed' && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1D6E44]" />}
                        {(scraper.status === 'failed' || scraper.status === 'quota_exceeded') && <AlertTriangle className="h-4 w-4 shrink-0 text-[#B42330]" />}
                        <span className="truncate">{statusTitle}</span>
                      </h2>
                      <p className="mt-1 break-words text-[14px] text-[#5E6573]">{statusDetail}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {scraper.status === 'running' && (
                        <>
                          <button type="button" onClick={pauseWorkflow} className="desk-btn-quiet"><Pause className="h-4 w-4" /> Pause</button>
                          <button type="button" onClick={cancelWorkflow} className="desk-btn-quiet !text-[#A51F29]"><StopCircle className="h-4 w-4" /> Stop</button>
                        </>
                      )}
                      {scraper.status === 'paused' && (
                        <>
                          <button type="button" onClick={resumeWorkflow} className="desk-btn"><Play className="h-4 w-4" /> Resume</button>
                          <button type="button" onClick={cancelWorkflow} className="desk-btn-quiet !text-[#A51F29]"><StopCircle className="h-4 w-4" /> Stop</button>
                        </>
                      )}
                      {canStart && (
                        <>
                          {hasRun && (
                            <button type="button" onClick={restartWorkflow} disabled={triggerLoading} className="desk-btn-quiet" title="Run the last search again with the same settings">
                              <RefreshCw className={`h-4 w-4 ${triggerLoading ? 'animate-spin' : ''}`} /> Run again
                            </button>
                          )}
                          <button type="button" onClick={startWorkflow} disabled={triggerLoading} className="desk-btn">
                            {triggerLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} New search
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {hasRun && (
                    <div className="px-5 pb-1 sm:px-6">
                      <div className="h-[6px] overflow-hidden rounded-full bg-[#E4E7EC]" role="progressbar" aria-valuenow={scraper.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Search progress">
                        <div className={`h-full ${scraper.status === 'completed' ? 'bg-[#1D6E44]' : 'bg-[#23408F]'}`} style={{ width: `${scraper.progressPercent}%`, transition: 'width .4s' }} />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[12.5px] text-[#5E6573]">
                        <span>{scraper.progressPercent}% done{isActive && elapsedSeconds > 0 ? `, running for ${formatElapsed(elapsedSeconds)}` : ''}</span>
                        {isActive && scraper.estimatedTimeRemaining && <span>About {scraper.estimatedTimeRemaining} left</span>}
                      </div>
                    </div>
                  )}

                  {hasRun && (<>
                  <dl className="mt-4 grid grid-cols-2 border-t border-[#DDE0E6] sm:grid-cols-4">
                    {keyNumbers.map((n, i) => (
                      <div key={n.label} className={`px-5 py-4 sm:px-6 ${i % 2 === 1 ? 'border-l border-[#DDE0E6]' : ''} ${i >= 2 ? 'border-t border-[#DDE0E6] sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l' : ''}`}>
                        <dt className="text-[13px] text-[#5E6573]">{n.label}</dt>
                        <dd className="mt-0.5 text-[26px] font-semibold leading-none">{n.value}</dd>
                        {n.note && <dd className="mt-1.5 text-[12px] leading-snug text-[#5E6573]">{n.note}</dd>}
                      </div>
                    ))}
                  </dl>

                  <details className="group border-t border-[#DDE0E6]">
                    <summary className="flex cursor-pointer list-none items-center gap-1.5 px-5 py-3 text-[13.5px] text-[#363C47] hover:bg-[#F4F5F7] sm:px-6">
                      <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /> More numbers
                    </summary>
                    <div className="grid gap-x-10 px-5 pb-5 sm:grid-cols-2 sm:px-6">
                      {moreNumbers.map(([label, value]) => (
                        <div key={label} className="flex justify-between border-b border-dotted border-[#C5CAD3] py-1.5 text-[14px]">
                          <span className="text-[#4A515E]">{label}</span><span className="font-semibold">{value}</span>
                        </div>
                      ))}
                      <p className="col-span-full mt-3 text-[13px] text-[#5E6573]">A business is saved even when no email is found. Emails come only from public pages and are never guessed.</p>
                    </div>
                  </details>
                  </>)}
                </section>

                {scraperError && scraper.status !== 'failed' && (
                  <div role="alert" className="flex items-start gap-3 rounded-[6px] border border-[#F3D2D4] bg-[#FBE9EA] px-4 py-3 text-[14px] text-[#871A22]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {scraperError}
                  </div>
                )}

                {scraper.status === 'completed' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#CFE6D8] bg-[#E5F2EA] px-4 py-3">
                    <span className="text-[14px] text-[#175937]">Your new leads are ready. Next, pick the ones to research and email.</span>
                    <div className="flex gap-2">
                      {scraper.googleSheetUrl && (
                        <a href={scraper.googleSheetUrl} target="_blank" rel="noreferrer" className="desk-btn-quiet"><FileSpreadsheet className="h-4 w-4" /> Open Google Sheet</a>
                      )}
                      <button type="button" onClick={() => setActiveTab('leads')} className="desk-btn">Go to My leads</button>
                    </div>
                  </div>
                )}

                {/* Emails found in the current search */}
                <section className="desk-panel overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-6">
                    <div>
                      <h2 className="text-[17px] font-semibold">Emails from this search</h2>
                      <p className="mt-0.5 text-[13.5px] text-[#5E6573]">Each address is checked before it is used. Failed and repeated ones are kept here so you can see why.</p>
                    </div>
                    <div className="flex w-full gap-2 sm:w-auto">
                      <label className="relative flex-1 sm:w-64">
                        <span className="sr-only">Search emails</span>
                        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#848B98]" />
                        <input
                          value={emailRecordSearch}
                          onChange={(event) => { setEmailRecordSearch(event.target.value); setEmailRecordPage(1); }}
                          placeholder="Email, business or website"
                          className="w-full rounded-[5px] border border-[#C5CAD3] bg-[#fff] py-2 pl-8 pr-3 text-[14px] outline-none focus:border-[#23408F]"
                        />
                      </label>
                      <button type="button" onClick={exportEmailCsv} disabled={emailRecords.length === 0} className="desk-btn-quiet"><Download className="h-4 w-4" /> CSV</button>
                    </div>
                  </div>
                  <div className="mt-4 flex gap-5 overflow-x-auto border-b border-[#DDE0E6] px-5 sm:px-6" role="tablist" aria-label="Filter emails">
                    {emailFilters.map(([value, label, count]) => (
                      <button
                        key={value}
                        type="button"
                        role="tab"
                        aria-selected={emailRecordFilter === value}
                        onClick={() => applyEmailFilter(value)}
                        className={`-mb-px shrink-0 border-b-2 pb-2.5 text-[14px] ${emailRecordFilter === value ? 'border-[#23408F] font-semibold text-[#1B1F27]' : 'border-transparent text-[#5E6573] hover:text-[#1B1F27]'}`}
                      >
                        {label} <span className="text-[#848B98]">{count ?? 0}</span>
                      </button>
                    ))}
                  </div>
                  <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-[14px]">
                      <thead className="text-[13px] text-[#5E6573]">
                        <tr className="border-b border-[#DDE0E6]">
                          {['Email', 'Check', 'Business', 'Website', ''].map((h) => <th key={h} className="px-5 py-2.5 font-medium sm:px-6">{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {emailRecords.length === 0 ? (
                          <tr><td colSpan={5} className="px-6 py-12 text-center text-[14px] text-[#5E6573]">
                            {resultsId ? 'Nothing matches this filter.' : 'Emails appear here as soon as a search finds them.'}
                          </td></tr>
                        ) : emailRecords.map((record) => (
                          <tr key={record.id} className="border-b border-[#EDEFF2] last:border-0 hover:bg-[#F7F8FA]">
                            <td className="px-5 py-2.5 font-medium sm:px-6">{record.email || <span className="font-normal text-[#848B98]">None found</span>}</td>
                            <td className="px-5 py-2.5 sm:px-6">
                              <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${checkLabel[record.validation_status].dot}`} />{checkLabel[record.validation_status].text}</span>
                              {record.validation_reason && <span className="block text-[12.5px] text-[#5E6573]">{record.validation_reason}</span>}
                            </td>
                            <td className="px-5 py-2.5 sm:px-6">{record.business_name || <span className="text-[#848B98]">Unknown</span>}</td>
                            <td className="max-w-[240px] truncate px-5 py-2.5 text-[#4A515E] sm:px-6" title={record.source_website}>{record.source_website.replace(/^https?:\/\/(www\.)?/, '')}</td>
                            <td className="px-5 py-2.5 sm:px-6">
                              <a href={record.source_page || record.source_website} target="_blank" rel="noreferrer" className="inline-flex text-[#23408F]" title="Open the page where this was found"><ExternalLink className="h-4 w-4" /><span className="sr-only">Open source page</span></a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {emailRecordTotal > 0 && (
                    <div className="flex items-center justify-between gap-3 border-t border-[#DDE0E6] px-5 py-3 text-[13px] text-[#5E6573] sm:px-6">
                      <span>{emailRecords.length} of {emailRecordTotal}</span>
                      <div className="flex items-center gap-2">
                        <button type="button" disabled={emailRecordPage <= 1} onClick={() => setEmailRecordPage((p) => p - 1)} className="desk-btn-quiet !px-2.5 !py-1 text-[13px]">Previous</button>
                        <span>Page {emailRecordPage} of {emailRecordPages}</span>
                        <button type="button" disabled={emailRecordPage >= emailRecordPages} onClick={() => setEmailRecordPage((p) => p + 1)} className="desk-btn-quiet !px-2.5 !py-1 text-[13px]">Next</button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Activity log, for when something looks wrong */}
                <details className="desk-panel group" open={diagnosticsOpen} onToggle={(e) => setDiagnosticsOpen((e.target as HTMLDetailsElement).open)}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F7F8FA] sm:px-6">
                    <span className="flex items-center gap-2 text-[15px] font-semibold">
                      <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /> Activity log
                      <span className="font-normal text-[#848B98]">{logs.length}</span>
                    </span>
                    {hasUnreadLogs && !autoScrollLogs && diagnosticsOpen && (
                      <button type="button" onClick={(e) => { e.preventDefault(); scrollLogsToBottom(); }} className="text-[13px] text-[#23408F]">Jump to latest</button>
                    )}
                  </summary>
                  <div ref={scrollContainerRef} onScroll={handleLogsScroll} className="max-h-[320px] overflow-y-auto border-t border-[#DDE0E6] bg-[#FAFBFC] px-5 py-3 text-[13px] leading-relaxed sm:px-6">
                    {logs.length === 0 ? (
                      <p className="text-[#5E6573]">Each step of a search is written here while it runs.</p>
                    ) : logs.map((log, i) => (
                      <div key={i} className={/error|fatal|failed/i.test(log) ? 'text-[#A61E2B]' : 'text-[#363C47]'}>{log}</div>
                    ))}
                    <div ref={logsEndRef} />
                  </div>
                </details>
              </>
            ) : activeTab === 'leads' ? (
              <MyLeads onStart={openNewSearch} />
            ) : activeTab === 'campaigns' ? (
              <>
                <NotifyPrompt />
                <CollectedData />
              </>
            ) : activeTab === 'replies' ? (
              <RepliesPage onCount={setOpenReplies} />
            ) : activeTab === 'analytics' ? (
              <Analytics onStart={openNewSearch} />
            ) : activeTab === 'warmup' ? (
              <WarmupTab />
            ) : activeTab === 'settings' ? (
              <SettingsTab owner={access.owner} />
            ) : (
              <TestModeTab session={session} />
            )}
          </div>
        </main>
      </div>

      {askSender && <SenderPrompt onClose={() => setAskSender(false)} />}

      {/* New search */}
      {showRegionModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="new-search-title">
          <div className="absolute inset-0 bg-[#1B1F27]/45" onClick={() => setShowRegionModal(false)} />
          <div className="relative flex max-h-[92vh] w-full max-w-[560px] flex-col rounded-t-[8px] border border-[#DDE0E6] bg-[#fff] sm:mx-4 sm:rounded-[8px]" style={{ boxShadow: '0 24px 60px -20px rgba(27,31,39,.35)' }}>
            <div className="airmail rounded-t-[8px]" aria-hidden="true" />
            <div className="flex items-start justify-between gap-4 border-b border-[#DDE0E6] px-6 py-4">
              <div>
                <h3 id="new-search-title" className="text-[19px] font-semibold">New search</h3>
                <p className="mt-0.5 text-[13.5px] text-[#5E6573]">Tell us what kind of business to find, and where.</p>
              </div>
              <button type="button" onClick={() => setShowRegionModal(false)} className="rounded-[5px] p-1.5 text-[#5E6573] hover:bg-[#F4F5F7]" aria-label="Close"><X className="h-5 w-5" /></button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              <div>
                <label htmlFor="run-keywords" className="block text-[14px] font-semibold">Business types</label>
                <input
                  id="run-keywords"
                  value={keywordsInput}
                  onChange={(e) => setKeywordsInput(e.target.value)}
                  placeholder="Dentist, Plumber"
                  className="mt-1.5 w-full rounded-[5px] border border-[#C5CAD3] px-3 py-2.5 text-[15px] outline-none focus:border-[#23408F]"
                />
                <p className="mt-1.5 text-[13px] text-[#5E6573]">Type your own, separated by commas, or pick from the ideas below.</p>
                <KeywordPicker
                  value={keywordsInput}
                  onChange={setKeywordsInput}
                  countries={selectedRegions}
                  city={searchCity && selectedRegions.has(searchCity.country) ? searchCity.city : ''}
                  onCity={(city, country) => {
                    // A city belongs to one country: search only there, and restore the others when it is cleared.
                    if (city && country) {
                      if (!searchCity) regionsBeforeCity.current = new Set(selectedRegions);
                      setSearchCity({ city, country });
                      setSelectedRegions(new Set([country]));
                    } else {
                      setSearchCity(null);
                      if (regionsBeforeCity.current) setSelectedRegions(regionsBeforeCity.current);
                      regionsBeforeCity.current = null;
                    }
                  }}
                  onSuggestServices={(keys) => setSelectedServices(new Set(keys))}
                  servicesChosen={selectedServices.size}
                  serviceLabel={(key) => SERVICES.find((x) => x.key === key)?.label || key}
                />
              </div>

              <fieldset>
                <legend className="text-[14px] font-semibold">Countries</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {REGIONS.map((region) => {
                    const on = selectedRegions.has(region.key);
                    return (
                      <label key={region.key} className={`flex cursor-pointer items-center gap-2.5 rounded-[5px] border px-3 py-2.5 text-[14px] ${on ? 'border-[#23408F] bg-[#F2F5FB]' : 'border-[#C5CAD3] hover:bg-[#F7F8FA]'}`}>
                        <input type="checkbox" checked={on} onChange={() => toggleRegion(region.key)} className="h-4 w-4 accent-[#23408F]" />
                        <CountryFlag country={region.key} width={20} /> {region.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-[14px] font-semibold">How many leads</legend>
                <div className="mt-2 inline-flex overflow-hidden rounded-[5px] border border-[#C5CAD3]">
                  {[25, 50, 100, 250].map((amount, i) => (
                    <button key={amount} type="button" aria-pressed={maxLeads === amount} onClick={() => setMaxLeads(amount)} className={`px-5 py-2 text-[14px] ${i > 0 ? 'border-l border-[#C5CAD3]' : ''} ${maxLeads === amount ? 'bg-[#23408F] font-semibold text-[#fff]' : 'hover:bg-[#F7F8FA]'}`}>{amount}</button>
                  ))}
                </div>
                <p className="mt-1.5 text-[13px] text-[#5E6573]">The search stops at this number. More leads use more search credits.</p>
              </fieldset>

              <fieldset>
                <legend className="text-[14px] font-semibold">Services to offer them</legend>
                <p className="mt-0.5 text-[13px] text-[#5E6573]">Leave all unticked and the AI picks the best fit for each business.</p>
                <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                  {SERVICES.map((service) => (
                    <label key={service.key} className="flex cursor-pointer items-center gap-2.5 py-1 text-[14px]">
                      <input type="checkbox" checked={selectedServices.has(service.key)} onChange={() => toggleService(service.key)} className="h-4 w-4 accent-[#23408F]" />
                      {service.label}
                    </label>
                  ))}
                </div>
                <label className="mt-3 flex cursor-pointer items-center gap-2.5 border-t border-[#EDEFF2] pt-3 text-[14px]">
                  <input type="checkbox" checked={autoRecommend} onChange={() => setAutoRecommend((v) => !v)} className="h-4 w-4 accent-[#23408F]" />
                  Let the AI suggest a better service when it sees one
                </label>
              </fieldset>

              <fieldset>
                <legend className="text-[14px] font-semibold">How closely to look</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {([['standard', 'Normal', 'Home and contact pages. Faster.'], ['deep', 'Thorough', 'More pages per website. Finds more emails, takes longer.']] as const).map(([value, title, text]) => (
                    <label key={value} className={`flex cursor-pointer gap-2.5 rounded-[5px] border px-3 py-2.5 ${researchDepth === value ? 'border-[#23408F] bg-[#F2F5FB]' : 'border-[#C5CAD3] hover:bg-[#F7F8FA]'}`}>
                      <input type="radio" name="depth" checked={researchDepth === value} onChange={() => setResearchDepth(value)} className="mt-0.5 h-4 w-4 accent-[#23408F]" />
                      <span><span className="block text-[14px] font-semibold">{title}</span><span className="block text-[13px] text-[#5E6573]">{text}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-[14px] font-semibold">When the search ends</legend>
                <div className="mt-2 space-y-2">
                  {([[false, 'Just save the leads', 'You choose later who gets an email.'], [true, 'Write and send emails too', 'The AI writes to each lead and sends from your Gmail, up to your daily limit.']] as const).map(([value, title, text]) => (
                    <label key={title} className={`flex cursor-pointer gap-2.5 rounded-[5px] border px-3 py-2.5 ${continueToEmail === value ? 'border-[#23408F] bg-[#F2F5FB]' : 'border-[#C5CAD3] hover:bg-[#F7F8FA]'}`}>
                      <input type="radio" name="after" checked={continueToEmail === value} onChange={() => setContinueToEmail(value)} className="mt-0.5 h-4 w-4 accent-[#23408F]" />
                      <span><span className="block text-[14px] font-semibold">{title}</span><span className="block text-[13px] text-[#5E6573]">{text}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#DDE0E6] px-6 py-4">
              {selectedRegions.size === 0 && <span className="mr-auto text-[13px] text-[#A61E2B]">Tick at least one country.</span>}
              {selectedRegions.size > 0 && !keywordsInput.trim() && <span className="mr-auto text-[13px] text-[#A61E2B]">Add at least one business type.</span>}
              <button type="button" onClick={() => setShowRegionModal(false)} className="desk-btn-quiet">Cancel</button>
              <button type="button" onClick={confirmAndStartWorkflow} disabled={selectedRegions.size === 0 || !keywordsInput.trim() || triggerLoading} className="desk-btn">
                {triggerLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Start search
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
