'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../store/authStore';
import { motion } from 'framer-motion';
import { Play, BarChart3, LogOut, Sparkles, Database, Shield, ShieldCheck, Loader2, StopCircle, Clock, Pause, RefreshCw, Globe, Search, Layers, FileSpreadsheet, CheckCircle2, AlertTriangle, Copy, X, MapPin, Terminal, Zap, ArrowUpRight, Bot, Mail, Reply, CalendarDays } from 'lucide-react';
import { socket } from '../lib/socket';
import { CollectedData } from '../components/CollectedData';
import { TestModeTab } from '../components/TestModeTab';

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
}

function LandingPage({ onStart }: { onStart: () => void }) {
  const steps = [
    { icon: Search, label: 'Discover', text: 'Find the right companies across your target markets.' },
    { icon: Bot, label: 'Understand', text: 'Turn every website into useful, grounded context.' },
    { icon: Mail, label: 'Reach out', text: 'Send thoughtful, personal outreach from your Gmail.' },
  ];

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#f4f1e9] text-[#17221f]">
      <section className="relative isolate overflow-hidden bg-[#17221f] px-6 pb-20 pt-6 text-[#f4f1e9] sm:px-10 lg:px-16">
        <div className="pointer-events-none absolute -right-24 top-16 h-80 w-80 rounded-full border border-[#e8f1b5]/20 bg-[#bed7a8]/10 blur-2xl" />
        <div className="pointer-events-none absolute bottom-[-180px] left-1/3 h-96 w-96 rounded-full border border-[#e8f1b5]/10" />
        <nav className="relative z-10 mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e8f1b5] text-sm font-bold text-[#17221f]">R</div>
            <span className="text-lg font-semibold tracking-[-0.04em]">relay</span>
          </div>
          <div className="hidden items-center gap-8 text-sm text-[#b9c3bc] md:flex">
            <a href="#workflow" className="transition-colors hover:text-white">Workflow</a>
            <a href="#control" className="transition-colors hover:text-white">Control room</a>
            <a href="#trust" className="transition-colors hover:text-white">Built for trust</a>
          </div>
          <button onClick={onStart} className="rounded-full border border-[#b9c3bc]/30 px-4 py-2 text-sm font-medium transition-colors hover:border-[#e8f1b5] hover:text-[#e8f1b5]">
            Sign in <ArrowUpRight className="ml-1 inline h-4 w-4" />
          </button>
        </nav>

        <div className="relative z-10 mx-auto grid max-w-7xl items-end gap-14 pb-4 pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20 lg:pt-32">
          <div>
            <p className="mb-7 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#e8f1b5]"><span className="h-2 w-2 rounded-full bg-[#e8f1b5]" /> The quiet engine behind good outreach</p>
            <h1 className="max-w-4xl text-5xl font-semibold leading-[0.98] tracking-[-0.07em] sm:text-7xl lg:text-[6.5rem]">More signal.<br /><span className="text-[#e8f1b5]">Less busywork.</span></h1>
            <p className="mt-8 max-w-xl text-lg leading-8 text-[#c1cbc4]">Relay finds the right prospects, understands what matters on their websites, and helps you start conversations that feel human.</p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <button onClick={onStart} className="group rounded-full bg-[#e8f1b5] px-6 py-3.5 text-sm font-semibold text-[#17221f] transition-transform hover:-translate-y-0.5">
                Build your first campaign <ArrowUpRight className="ml-2 inline h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </button>
              <a href="#workflow" className="rounded-full border border-[#b9c3bc]/30 px-6 py-3.5 text-center text-sm font-semibold text-[#f4f1e9] transition-colors hover:border-[#e8f1b5]">See how it works</a>
            </div>
          </div>
          <div id="control" className="relative lg:pb-2">
            <div className="rounded-[2rem] border border-white/15 bg-white/[0.07] p-3 shadow-2xl backdrop-blur-sm">
              <div className="rounded-[1.5rem] bg-[#f4f1e9] p-5 text-[#17221f] sm:p-7">
                <div className="flex items-center justify-between border-b border-[#17221f]/10 pb-5"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#718078]">Campaign pulse</p><p className="mt-1 text-xl font-semibold tracking-[-0.04em]">Northstar / Q3</p></div><span className="rounded-full bg-[#dcecc9] px-3 py-1 text-xs font-semibold text-[#315b3b]">Live</span></div>
                <div className="grid grid-cols-3 gap-3 py-6"><div><p className="text-2xl font-semibold">1,248</p><p className="mt-1 text-xs text-[#718078]">Leads found</p></div><div><p className="text-2xl font-semibold">86%</p><p className="mt-1 text-xs text-[#718078]">Context ready</p></div><div><p className="text-2xl font-semibold">42</p><p className="mt-1 text-xs text-[#718078]">Replies</p></div></div>
                <div className="rounded-2xl bg-[#e9e8dc] p-4"><div className="mb-3 flex items-center justify-between text-xs font-semibold"><span>Automation flow</span><span className="text-[#718078]">3 of 4</span></div><div className="flex items-center gap-2"><span className="h-2 flex-1 rounded-full bg-[#9fbe80]" /><span className="h-2 flex-1 rounded-full bg-[#9fbe80]" /><span className="h-2 flex-1 rounded-full bg-[#9fbe80]" /><span className="h-2 flex-1 rounded-full bg-[#c9d0c6]" /></div><div className="mt-4 flex items-center gap-3 text-sm"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17221f] text-[#e8f1b5]"><Mail className="h-4 w-4" /></div><span>Personalized emails are ready to review</span><CheckCircle2 className="ml-auto h-4 w-4 text-[#467c52]" /></div></div>
              </div>
            </div>
            <div className="absolute -bottom-7 -left-7 hidden rounded-2xl border border-[#e8f1b5]/20 bg-[#2a3933] px-5 py-4 shadow-xl sm:block"><p className="text-xs text-[#b9c3bc]">Last reply</p><p className="mt-1 text-sm font-medium text-[#f4f1e9]">&ldquo;This is exactly what we need.&rdquo;</p></div>
          </div>
        </div>
      </section>

      <section id="workflow" className="mx-auto max-w-7xl px-6 py-24 sm:px-10 lg:px-16 lg:py-32">
        <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-24"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#66825e]">One connected workflow</p><h2 className="mt-5 max-w-md text-4xl font-semibold leading-tight tracking-[-0.06em] sm:text-5xl">The work moves forward. You stay in control.</h2></div><div className="grid gap-4 sm:grid-cols-3">{steps.map((step, index) => <div key={step.label} className="border-t border-[#17221f]/20 pt-5"><div className="flex items-center justify-between"><step.icon className="h-5 w-5 text-[#66825e]" /><span className="font-mono text-xs text-[#8b9890]">0{index + 1}</span></div><h3 className="mt-12 text-lg font-semibold">{step.label}</h3><p className="mt-3 text-sm leading-6 text-[#66736b]">{step.text}</p></div>)}</div></div>
      </section>

      <section id="trust" className="border-y border-[#17221f]/10 bg-[#e9e8dc] px-6 py-20 sm:px-10 lg:px-16"><div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1fr_1fr]"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#66825e]">Designed for responsible growth</p><h2 className="mt-5 max-w-xl text-4xl font-semibold leading-tight tracking-[-0.06em] sm:text-5xl">A clear trail from lead to conversation.</h2></div><div className="grid gap-5 sm:grid-cols-2"><div className="rounded-2xl bg-[#f4f1e9] p-5"><ShieldCheck className="h-5 w-5 text-[#66825e]" /><p className="mt-8 font-semibold">Human approval, where it matters</p><p className="mt-2 text-sm leading-6 text-[#66736b]">Pause, review, and resume every stage without losing your place.</p></div><div className="rounded-2xl bg-[#17221f] p-5 text-[#f4f1e9]"><FileSpreadsheet className="h-5 w-5 text-[#e8f1b5]" /><p className="mt-8 font-semibold">Your Sheet stays the source</p><p className="mt-2 text-sm leading-6 text-[#b9c3bc]">Every status, note, and next action stays visible in one shared record.</p></div></div></div></section>

      <footer className="mx-auto flex max-w-7xl flex-col gap-5 px-6 py-10 text-sm text-[#66736b] sm:px-10 md:flex-row md:items-center md:justify-between lg:px-16"><div className="flex items-center gap-2 font-semibold text-[#17221f]"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#17221f] text-xs text-[#e8f1b5]">R</span> relay</div><p>Prospecting infrastructure for teams that care about the details.</p><button onClick={onStart} className="font-semibold text-[#17221f] hover:text-[#66825e]">Start a campaign <ArrowUpRight className="ml-1 inline h-4 w-4" /></button></footer>
    </main>
  );
}

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:5000';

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
  const [activeTab, setActiveTab] = useState<'scraper' | 'campaigns' | 'test-mode'>('scraper');
  const [showRegionModal, setShowRegionModal] = useState(false);
  const [selectedRegions, setSelectedRegions] = useState<Set<string>>(new Set(['United Kingdom', 'United States', 'Canada']));
  const [keywordsInput, setKeywordsInput] = useState<string>('Toy Store, Dentist, Plumber');
  const [logs, setLogs] = useState<string[]>([]);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Only auto-scroll if the user is already near the bottom, or just forcefully scroll to bottom
    // We will just snap to bottom for simplicity but remove smooth so it doesn't fight them as much.
    if (scrollContainerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
      const isNearBottom = scrollHeight - scrollTop - clientHeight < 50;
      if (isNearBottom) {
        logsEndRef.current?.scrollIntoView({ behavior: 'auto' });
      }
    }
  }, [logs]);

  const REGIONS = [
    { key: 'United States', label: 'United States', flag: '🇺🇸', shortLabel: 'USA' },
    { key: 'United Kingdom', label: 'United Kingdom', flag: '🇬🇧', shortLabel: 'UK' },
    { key: 'Canada', label: 'Canada', flag: '🇨🇦', shortLabel: 'CA' },
  ];

  // Sync scraper state on mount and join socket room
  useEffect(() => {
    if (session?.user?.id) {
      socket.connect();
      socket.emit('join-room', session.user.id);

      socket.on('scraper:progress', (data: ScraperState) => {
        setScraper((prev) => ({ ...prev, ...data }));
        if (data.status === 'failed' || data.status === 'quota_exceeded') {
          setTriggerLoading(false);
          if (data.status === 'quota_exceeded') {
            setScraperError('Search API quota exceeded. Please check your Serper/Google balance.');
          }
        }
      });

      socket.on('scraper:log', (msg: string) => {
        setLogs((prev) => [...prev, msg].slice(-200)); // keep last 200 logs
      });

      socket.on('scraper:complete', (data: { leadsCount: number, googleSheetUrl?: string }) => {
        setScraper(prev => ({
          ...prev,
          status: 'completed',
          googleSheetUrl: data.googleSheetUrl
        }));
      });

      socket.on('email:sent', () => {
        setScraper(prev => ({ ...prev, emailsSent: prev.emailsSent + 1 }));
      });

      socket.on('lead:replied', () => {
        setScraper(prev => ({ ...prev, emailsReplied: prev.emailsReplied + 1 }));
      });

      socket.on('lead:meeting_booked', () => {
        setScraper(prev => ({ ...prev, meetingsBooked: prev.meetingsBooked + 1 }));
      });

      socket.on('scraper:error', (data: { message: string }) => {
        setScraperError(data.message);
        setScraper(prev => ({ ...prev, status: 'failed' }));
      });

      socket.on('auth:google_reconnect_required', (data: { message: string }) => {
        setGoogleReconnect({ message: data?.message || 'Your Google connection expired. Please reconnect.' });
      });

      const fetchStatus = async () => {
        try {
          const res = await fetch(`${BACKEND_URL}/api/scraper/status`, {
            headers: {
              'Authorization': `Bearer ${session.access_token}`
            }
          });
          if (res.ok) {
            const data = await res.json();
            setScraper(data);
          }
        } catch (err) {
          console.error('Failed to fetch scraper status:', err);
        }
      };

      fetchStatus();
    }

    return () => {
      socket.off('scraper:progress');
      socket.off('scraper:complete');
      socket.off('scraper:error');
      socket.off('auth:google_reconnect_required');
      socket.disconnect();
    };
  }, [session, isLoading, router]);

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
      return res.ok;
    } catch (err) {
      console.error(`Failed to send action ${endpoint}:`, err);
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
    const keywords = keywordsInput.split(',').map(k => k.trim()).filter(Boolean);
    const countries = Array.from(selectedRegions);
    
    const ok = await sendAction('start', { keywords, countries });
    if (ok) {
      setScraper(prev => ({ ...prev, status: 'running' }));
    }
    setTriggerLoading(false);
  };

  const pauseWorkflow = () => sendAction('pause');
  const resumeWorkflow = () => sendAction('resume');
  const cancelWorkflow = () => sendAction('cancel');
  
  const restartWorkflow = async () => {
    setTriggerLoading(true);
    const keywords = keywordsInput.split(',').map(k => k.trim()).filter(Boolean);
    const countries = Array.from(selectedRegions);
    
    const ok = await sendAction('restart', { keywords, countries });
    if (ok) {
      setScraper(prev => ({ ...prev, status: 'running', googleSheetUrl: undefined }));
    }
    setTriggerLoading(false);
  };

  const userInitial = user?.email ? user.email.charAt(0).toUpperCase() : 'U';
  const username = user?.email ? user.email.split('@')[0] : 'User';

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
      <header className="z-10 relative flex items-center justify-between px-8 py-5 border-b border-zinc-900 bg-zinc-950/40 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <motion.div
            initial={{ rotate: -10, scale: 0.9 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="h-9 w-9 flex items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 to-indigo-500 text-white font-bold text-base shadow-[0_0_20px_rgba(124,58,237,0.3)]"
          >
            A
          </motion.div>
          <span className="font-bold tracking-tight text-white text-lg bg-clip-text text-transparent bg-gradient-to-r from-white via-zinc-200 to-zinc-400">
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
            onClick={() => setActiveTab('test-mode')}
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

      {/* Main Layout Area */}
      <main className="z-10 flex-1 relative max-w-6xl mx-auto w-full px-8 py-10 flex flex-col gap-8">
        
        {/* Welcome Section */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center space-y-4"
        >
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold tracking-wider text-violet-400 bg-violet-500/10 border border-violet-500/20 uppercase">
              <Sparkles className="h-3 w-3" /> Advanced Dork Search Engine Active
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              Lead Discovery Hub
            </h1>
          </div>

          <div className="flex justify-center mt-4">
            <div className="flex bg-zinc-900/60 border border-zinc-800 p-1 rounded-xl">
              <button
                onClick={() => setActiveTab('scraper')}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'scraper' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                New Discovery
              </button>
              <button
                onClick={() => setActiveTab('campaigns')}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'campaigns' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                Collected Data
              </button>
              <button
                onClick={() => setActiveTab('test-mode')}
                className={`px-6 py-2 text-sm font-bold rounded-lg transition-all flex items-center gap-1.5 ${activeTab === 'test-mode' ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
              >
                <Zap className="h-4 w-4" />
                <span>Test Mode</span>
              </button>
            </div>
          </div>
        </motion.div>

        {activeTab === 'scraper' ? (
          <>
            {/* Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start w-full">
          
          {/* Component 1: Start Getting Leads */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5 }}
            className="group relative flex flex-col justify-between p-8 rounded-2xl border border-zinc-800/80 bg-zinc-900/10 backdrop-blur-xl transition-all shadow-xl hover:shadow-[0_0_30px_rgba(124,58,237,0.1)] hover:border-violet-500/20"
          >
            <div className="space-y-6">
              <div className="flex items-center gap-3.5">
                <div className="p-3 rounded-xl bg-violet-500/10 text-violet-400 border border-violet-500/20">
                  <Database className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-white">Start Getting Leads</h3>
                  <span className="text-[10px] text-zinc-500 font-mono">Dork Generation Setup</span>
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
                        <span>{r.flag}</span> {r.shortLabel}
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

                {(scraper.status === 'idle' || scraper.status === 'completed' || scraper.status === 'failed') && (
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
                    Start Workflow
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
            className="group relative flex flex-col justify-between p-8 rounded-2xl border border-zinc-800/80 bg-zinc-900/10 backdrop-blur-xl transition-all shadow-xl hover:shadow-[0_0_30px_rgba(16,185,129,0.06)] hover:border-emerald-500/20"
          >
            <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 blur-xl rounded-full group-hover:bg-emerald-500/10 transition-all pointer-events-none" />

            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <BarChart3 className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-white">Monitoring Dashboard</h3>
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
              <div className="space-y-2">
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
                    <span className="text-xs font-bold text-red-300 block">Scraping Failed</span>
                    <span className="text-[11px] text-red-400/80 mt-0.5 block">{scraperError}</span>
                  </div>
                </div>
              )}

              {/* Advanced metrics panels */}
              <div className="grid grid-cols-3 gap-3">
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
            className="group relative flex flex-col justify-between p-8 rounded-2xl border border-zinc-800/80 bg-zinc-900/10 backdrop-blur-xl transition-all shadow-xl hover:shadow-[0_0_30px_rgba(59,130,246,0.1)] hover:border-blue-500/20 h-full"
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

        {/* Live Logs Terminal */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="mt-6 p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 backdrop-blur-xl shadow-xl flex flex-col h-[300px]"
        >
          <div className="flex items-center gap-2 mb-4 pb-4 border-b border-zinc-800/60">
            <Terminal className="h-5 w-5 text-zinc-400" />
            <h3 className="text-lg font-bold text-zinc-300 font-mono tracking-wider">LIVE TERMINAL</h3>
          </div>
          
          <div 
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto space-y-1.5 font-mono text-[11px] text-zinc-400 pr-2"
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
          </div>
        </motion.div>
          </>
        ) : activeTab === 'campaigns' ? (
          <CollectedData />
        ) : (
          <TestModeTab session={session} />
        )}
      </main>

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
            className="relative w-full max-w-md mx-4 p-8 rounded-2xl border border-zinc-700/60 bg-zinc-900/95 backdrop-blur-xl shadow-2xl shadow-violet-500/10"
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
              <h3 className="text-xl font-bold text-white">Select Target Regions</h3>
              <p className="text-xs text-zinc-500 mt-1">Choose which regions to scrape for leads</p>
            </div>

            {/* Region Cards */}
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
                    <span className="text-3xl">{region.flag}</span>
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

            {/* Error message */}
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
                disabled={selectedRegions.size === 0 || triggerLoading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white rounded-xl cursor-pointer shadow-lg transition-all disabled:opacity-50"
              >
                {triggerLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                Start Scraping
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
