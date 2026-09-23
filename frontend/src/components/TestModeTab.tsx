'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mail,
  Send,
  Globe,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ExternalLink,
  Copy,
  RefreshCw,
  Bot,
  ArrowRight,
  Clock,
  Inbox,
  MessageSquare,
  Check,
  Building,
  CheckCheck,
  Zap,
  HelpCircle,
  FileSpreadsheet,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { socket } from '../lib/socket';

interface TestModeTabProps {
  session: any;
}

interface CampaignOption {
  id: string;
  name: string;
  totalLeads: number;
}

interface DispatchResult {
  messageId: string;
  sentTime: string;
  spreadsheetId: string;
  spreadsheetUrl: string;
  rowIndex: number;
  email: string;
  website: string;
  businessName: string;
  subject: string;
  body: string;
  analysis: string;
}

interface ReplyResult {
  replied: boolean;
  intent: 'MEETING' | 'QUESTION' | 'REJECTED' | 'NONE' | 'REPLIED';
  snippet?: string;
  replyText?: string;
  calendlyUrl?: string;
  aiResponse?: string;
  replyStatus?: string;
  meetingStatus?: string;
  message?: string;
}

export function TestModeTab({ session }: TestModeTabProps) {
  const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:5000';

  // Form State
  const [email, setEmail] = useState<string>('');
  const [website, setWebsite] = useState<string>('https://');
  const [businessName, setBusinessName] = useState<string>('');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState<boolean>(false);

  // Execution State
  const [isDispatching, setIsDispatching] = useState<boolean>(false);
  const [dispatchStageText, setDispatchStageText] = useState<string>('');
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<DispatchResult | null>(null);
  const [showEmailPreview, setShowEmailPreview] = useState<boolean>(true);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Reply Step State
  const [replyMode, setReplyMode] = useState<'simulate' | 'inbox'>('simulate');
  const [customReplyText, setCustomReplyText] = useState<string>(
    "Hi Mrityy, your portfolio work looks impressive. We'd love to schedule a 15-minute intro call this Thursday to discuss our website."
  );
  const [isCheckingReply, setIsCheckingReply] = useState<boolean>(false);
  const [isSimulatingReply, setIsSimulatingReply] = useState<boolean>(false);
  const [isConfirmingBooking, setIsConfirmingBooking] = useState<boolean>(false);
  const [bookingConfirmed, setBookingConfirmed] = useState<boolean>(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyResult, setReplyResult] = useState<ReplyResult | null>(null);

  // Fetch available campaigns for dropdown
  useEffect(() => {
    async function loadCampaigns() {
      if (!session?.access_token) return;
      setLoadingCampaigns(true);
      try {
        const res = await fetch(`${API_BASE}/api/campaigns`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setCampaigns(data || []);
          if (data && data.length > 0) {
            setSelectedCampaignId(data[0].id);
          }
        }
      } catch (err) {
        console.warn('Failed to load campaigns for test mode:', err);
      } finally {
        setLoadingCampaigns(false);
      }
    }
    loadCampaigns();
  }, [session?.access_token, API_BASE]);

  // Listen to Socket.io events for live updates
  useEffect(() => {
    const handleEmailSent = (data: any) => {
      if (dispatchResult && data.email === dispatchResult.email) {
        console.log('[TestMode] Socket: Email sent confirmed', data);
      }
    };

    const handleReplied = (data: any) => {
      if (dispatchResult && data.email === dispatchResult.email) {
        console.log('[TestMode] Socket: Lead replied detected', data);
        setReplyResult((prev) => ({
          replied: true,
          intent: prev?.intent || 'REPLIED',
          snippet: data.snippet,
          ...prev,
        }));
      }
    };

    const handleMeetingBooked = (data: any) => {
      if (dispatchResult && data.email === dispatchResult.email) {
        console.log('[TestMode] Socket: Meeting booked event', data);
        setReplyResult((prev) => ({
          replied: true,
          intent: 'MEETING',
          calendlyUrl: data.link,
          meetingStatus: 'Calendly Booked',
          ...prev,
        }));
      }
    };

    socket.on('email:sent', handleEmailSent);
    socket.on('lead:replied', handleReplied);
    socket.on('lead:meeting_booked', handleMeetingBooked);

    return () => {
      socket.off('email:sent', handleEmailSent);
      socket.off('lead:replied', handleReplied);
      socket.off('lead:meeting_booked', handleMeetingBooked);
    };
  }, [dispatchResult]);

  // Presets
  const applyPreset = (name: string, url: string) => {
    setBusinessName(name);
    setWebsite(url);
  };

  // 1. Dispatch Test Email
  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !email.includes('@')) {
      setDispatchError('Please enter a valid recipient email address.');
      return;
    }
    if (!website || website === 'https://') {
      setDispatchError('Please enter a valid website URL to analyze.');
      return;
    }

    setIsDispatching(true);
    setDispatchError(null);
    setReplyResult(null);
    setDispatchStageText('Step 1/4: Scraping website content...');

    try {
      setTimeout(() => setDispatchStageText('Step 2/4: Groq AI analyzing website weaknesses...'), 1200);
      setTimeout(() => setDispatchStageText('Step 3/4: Generating high-converting copy (Mrityy Dev / mritify.online)...'), 2800);
      setTimeout(() => setDispatchStageText('Step 4/4: Logging to Google Sheets CRM & dispatching via Gmail...'), 4500);

      const res = await fetch(`${API_BASE}/api/test-mode/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          email: email.trim(),
          website: website.trim(),
          businessName: businessName.trim() || undefined,
          spreadsheetId: selectedCampaignId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to dispatch test email.');
      }

      setDispatchResult(data);
    } catch (err: any) {
      setDispatchError(err.message || 'An error occurred during dispatch.');
    } finally {
      setIsDispatching(false);
      setDispatchStageText('');
    }
  };

  // 2A. Check Gmail Inbox for Reply
  const handleCheckInbox = async () => {
    if (!dispatchResult) return;
    setIsCheckingReply(true);
    setReplyError(null);

    try {
      const res = await fetch(`${API_BASE}/api/test-mode/check-reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          email: dispatchResult.email,
          spreadsheetId: dispatchResult.spreadsheetId,
          rowIndex: dispatchResult.rowIndex,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to check reply status.');
      }

      setReplyResult(data);
    } catch (err: any) {
      setReplyError(err.message || 'Failed to inspect inbox replies.');
    } finally {
      setIsCheckingReply(false);
    }
  };

  // 2B. Simulate Prospect Reply
  const handleSimulateReply = async (customText?: string) => {
    if (!dispatchResult) return;
    const textToSend = customText || customReplyText;
    if (!textToSend.trim()) {
      setReplyError('Please provide reply text to simulate.');
      return;
    }

    setIsSimulatingReply(true);
    setReplyError(null);

    try {
      const res = await fetch(`${API_BASE}/api/test-mode/simulate-reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          email: dispatchResult.email,
          replyText: textToSend,
          spreadsheetId: dispatchResult.spreadsheetId,
          rowIndex: dispatchResult.rowIndex,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to simulate prospect reply.');
      }

      setReplyResult(data);
    } catch (err: any) {
      setReplyError(err.message || 'Failed to simulate reply.');
    } finally {
      setIsSimulatingReply(false);
    }
  };

  // 2C. Confirm Client Completed Calendly Booking
  const handleConfirmBooking = async () => {
    if (!dispatchResult) return;
    setIsConfirmingBooking(true);
    try {
      const res = await fetch(`${API_BASE}/api/test-mode/confirm-booking`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          spreadsheetId: dispatchResult.spreadsheetId,
          rowIndex: dispatchResult.rowIndex,
          email: dispatchResult.email,
        }),
      });
      if (res.ok) {
        setBookingConfirmed(true);
        setReplyResult((prev) => (prev ? { ...prev, meetingStatus: 'Calendly Booked' } : null));
      }
    } catch (err: any) {
      console.warn('Failed to confirm booking:', err);
    } finally {
      setIsConfirmingBooking(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-8 w-full">
      {/* Header Banner */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="p-6 rounded-2xl border border-violet-500/30 bg-gradient-to-r from-violet-950/40 via-zinc-900/60 to-indigo-950/40 backdrop-blur-xl shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-violet-500/20 text-violet-300 border border-violet-500/30">
              Interactive Test Mode
            </span>
            <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
              Live Sandbox Ready
            </span>
          </div>
          <h2 className="text-2xl font-black tracking-tight text-white flex items-center gap-2">
            <Zap className="h-6 w-6 text-violet-400" />
            End-to-End Cold Outreach & Meeting Booking Sandbox
          </h2>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Test the entire outreach lifecycle: specify any target email and website to scrape, generate a personalized email with Founder Mrityy Dev &{' '}
            <span className="text-violet-300 underline decoration-violet-500">mritify.online</span>, track in Google Sheets, and verify real or simulated reply handling with instant Calendly booking.
          </p>
        </div>

        {dispatchResult && (
          <button
            onClick={() => {
              setDispatchResult(null);
              setReplyResult(null);
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700 cursor-pointer transition-all shadow-sm active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Start New Test
          </button>
        )}
      </motion.div>

      {/* Grid: Left Column (Dispatch) / Right Column (Reply & Meeting Workflow) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Card: Configuration & Dispatch Form */}
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="lg:col-span-5 p-6 rounded-2xl border border-zinc-800 bg-zinc-900/30 backdrop-blur-xl shadow-xl space-y-6"
        >
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-400 border border-violet-500/20">
                <Send className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Step 1: Outgoing Test Email</h3>
                <span className="text-[11px] text-zinc-500">Live Website Scraping & Gmail Dispatch</span>
              </div>
            </div>
            <span className="text-xs font-mono text-zinc-500">Step 1 of 2</span>
          </div>

          {/* Quick Presets */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-amber-400" /> Quick Website Presets
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => applyPreset('Founder Portfolio', 'https://mritify.online')}
                className="px-2.5 py-1 text-[11px] rounded-lg bg-zinc-800/80 hover:bg-violet-600/30 border border-zinc-700/80 hover:border-violet-500/40 text-zinc-300 hover:text-white transition-all cursor-pointer"
              >
                mritify.online
              </button>
              <button
                type="button"
                onClick={() => applyPreset('Stripe Payments', 'https://stripe.com')}
                className="px-2.5 py-1 text-[11px] rounded-lg bg-zinc-800/80 hover:bg-violet-600/30 border border-zinc-700/80 hover:border-violet-500/40 text-zinc-300 hover:text-white transition-all cursor-pointer"
              >
                stripe.com
              </button>
              <button
                type="button"
                onClick={() => applyPreset('DevCraft Studio', 'https://vercel.com')}
                className="px-2.5 py-1 text-[11px] rounded-lg bg-zinc-800/80 hover:bg-violet-600/30 border border-zinc-700/80 hover:border-violet-500/40 text-zinc-300 hover:text-white transition-all cursor-pointer"
              >
                vercel.com
              </button>
            </div>
          </div>

          <form onSubmit={handleDispatch} className="space-y-4">
            {/* Recipient Email */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
                <span>Tester Email Address (Recipient)</span>
                <span className="text-[10px] text-amber-400 font-normal">Must be an inbox you can inspect</span>
              </label>
              <div className="relative">
                <input
                  type="email"
                  required
                  placeholder="e.g. your_email@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isDispatching}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 text-zinc-200 text-xs focus:border-violet-500 outline-none transition-all placeholder:text-zinc-600 disabled:opacity-50"
                />
                <Mail className="h-4 w-4 text-zinc-500 absolute left-3.5 top-3" />
              </div>
            </div>

            {/* Target Website */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300">Target Website URL to Analyze</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  placeholder="https://example.com"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  disabled={isDispatching}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 text-zinc-200 text-xs focus:border-violet-500 outline-none transition-all placeholder:text-zinc-600 disabled:opacity-50"
                />
                <Globe className="h-4 w-4 text-zinc-500 absolute left-3.5 top-3" />
              </div>
            </div>

            {/* Business Name */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
                <span>Business / Company Name</span>
                <span className="text-[10px] text-zinc-500">Optional (Auto-inferred)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="e.g. Apex Innovations"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  disabled={isDispatching}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 text-zinc-200 text-xs focus:border-violet-500 outline-none transition-all placeholder:text-zinc-600 disabled:opacity-50"
                />
                <Building className="h-4 w-4 text-zinc-500 absolute left-3.5 top-3" />
              </div>
            </div>

            {/* CRM Sheet Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
                <span>Google Sheet CRM Target</span>
                <span className="text-[10px] text-zinc-500">Auto-created if empty</span>
              </label>
              <div className="relative">
                <select
                  value={selectedCampaignId}
                  onChange={(e) => setSelectedCampaignId(e.target.value)}
                  disabled={isDispatching || loadingCampaigns}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 text-zinc-200 text-xs focus:border-violet-500 outline-none transition-all appearance-none cursor-pointer disabled:opacity-50"
                >
                  <option value="">Auto-create / Use Latest Active Sheet</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.totalLeads} leads)
                    </option>
                  ))}
                </select>
                <FileSpreadsheet className="h-4 w-4 text-zinc-500 absolute left-3.5 top-3" />
              </div>
            </div>

            {dispatchError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{dispatchError}</span>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isDispatching}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-bold text-xs shadow-lg shadow-violet-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {isDispatching ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin text-white" />
                  <span>Processing Test Pipeline...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  <span>Send Real Test Cold Email Now</span>
                </>
              )}
            </button>

            {isDispatching && (
              <div className="p-3 rounded-xl bg-violet-950/30 border border-violet-800/40 text-violet-300 text-xs flex items-center gap-2 animate-pulse">
                <Sparkles className="h-4 w-4 shrink-0 text-violet-400" />
                <span>{dispatchStageText || 'Executing pipeline stages...'}</span>
              </div>
            )}
          </form>

          {/* Verification Badges */}
          <div className="pt-2 border-t border-zinc-800/60 space-y-2">
            <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider block">
              Automated Pipeline Inclusions
            </span>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-400">
              <div className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Founder: Mrityy Dev</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>mritify.online Portfolio CTA</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Google Sheets CRM Sync</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Calendly Meeting Automation</span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Right Card: Live Test Results, Real/Simulated Replies, and Meeting Scheduling */}
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          className="lg:col-span-7 space-y-6"
        >
          {/* If No Dispatch Has Occurred Yet */}
          {!dispatchResult ? (
            <div className="p-12 rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/20 flex flex-col items-center justify-center text-center gap-4">
              <div className="p-4 rounded-2xl bg-zinc-800/40 text-zinc-500 border border-zinc-700/40">
                <Mail className="h-10 w-10 stroke-1" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h4 className="text-base font-bold text-zinc-200">Awaiting Test Dispatch</h4>
                <p className="text-xs text-zinc-500">
                  Fill in your test recipient email and target website on the left, then click &quot;Send Real Test Cold Email Now&quot; to begin.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Dispatch Confirmation Card */}
              <div className="p-6 rounded-2xl border border-emerald-500/30 bg-emerald-950/10 backdrop-blur-xl shadow-xl space-y-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-base font-bold text-white flex items-center gap-2">
                        Test Email Successfully Delivered!
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 font-mono">
                          Row #{dispatchResult.rowIndex}
                        </span>
                      </h4>
                      <span className="text-xs text-zinc-400">
                        Dispatched via Gmail API to <strong className="text-emerald-300">{dispatchResult.email}</strong>
                      </span>
                    </div>
                  </div>

                  <a
                    href={dispatchResult.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-xs font-semibold text-zinc-300 hover:text-white border border-zinc-700 transition-all"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                    <span>View CRM Row</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {/* AI Insights Card */}
                <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-zinc-300">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    <span>Groq AI Website Analysis for {dispatchResult.website}</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed italic">
                    &quot;{dispatchResult.analysis}&quot;
                  </p>
                </div>

                {/* Subject & Preview Toggle */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Subject: </span>
                      <strong className="text-white">{dispatchResult.subject}</strong>
                    </div>
                    <button
                      onClick={() => setShowEmailPreview(!showEmailPreview)}
                      className="flex items-center gap-1 text-[11px] text-violet-400 hover:text-violet-300 font-semibold cursor-pointer"
                    >
                      {showEmailPreview ? (
                        <>
                          Hide HTML Preview <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Show HTML Preview <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>

                  {showEmailPreview && (
                    <div className="p-4 rounded-xl bg-white text-zinc-900 shadow-inner max-h-64 overflow-y-auto border border-zinc-300">
                      <div
                        className="prose prose-sm max-w-none text-xs"
                        dangerouslySetInnerHTML={{ __html: dispatchResult.body }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Step 2: Test Reply & Meeting Scheduling */}
              <div className="p-6 rounded-2xl border border-zinc-800 bg-zinc-900/30 backdrop-blur-xl shadow-xl space-y-6">
                <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                      <Calendar className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white">Step 2: Prospect Reply & Meeting Flow</h3>
                      <span className="text-[11px] text-zinc-500">
                        Test Reply Ingestion, AI Sentiment, and Calendly Booking
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-zinc-500">Step 2 of 2</span>
                </div>

                {/* Switcher: Live Inbox vs One-Click Simulation */}
                <div className="flex bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                  <button
                    onClick={() => setReplyMode('simulate')}
                    className={`flex-1 py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      replyMode === 'simulate'
                        ? 'bg-violet-600 text-white shadow-md'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span>Instant Reply Simulator (Recommended)</span>
                  </button>
                  <button
                    onClick={() => setReplyMode('inbox')}
                    className={`flex-1 py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      replyMode === 'inbox'
                        ? 'bg-violet-600 text-white shadow-md'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Inbox className="h-3.5 w-3.5" />
                    <span>Check Real Gmail Inbox</span>
                  </button>
                </div>

                {/* Mode A: One-Click Simulator */}
                {replyMode === 'simulate' && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                        <span>Select a Reply Intent Preset:</span>
                        <span className="text-[10px] text-zinc-500 font-normal">Triggers AI sentiment analysis</span>
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const text =
                              "Hi Mrityy, your portfolio work looks impressive. We'd love to schedule a 15-minute intro call this Thursday to discuss our website.";
                            setCustomReplyText(text);
                            handleSimulateReply(text);
                          }}
                          className="p-3 rounded-xl bg-emerald-950/20 hover:bg-emerald-900/30 border border-emerald-500/30 hover:border-emerald-500/60 text-left transition-all cursor-pointer group"
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                            <CalendarCheck className="h-4 w-4 text-emerald-400" />
                            Meeting Request
                          </span>
                          <p className="text-[10px] text-zinc-400 mt-1 line-clamp-2">
                            Expresses intent to meet / schedule a demo call.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const text =
                              'What is your typical turnaround time for a custom Next.js redesign, and what are your rates?';
                            setCustomReplyText(text);
                            handleSimulateReply(text);
                          }}
                          className="p-3 rounded-xl bg-amber-950/20 hover:bg-amber-900/30 border border-amber-500/30 hover:border-amber-500/60 text-left transition-all cursor-pointer group"
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                            <HelpCircle className="h-4 w-4 text-amber-400" />
                            Question / Rates
                          </span>
                          <p className="text-[10px] text-zinc-400 mt-1 line-clamp-2">
                            Asks technical or pricing questions.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const text =
                              'Thanks for reaching out, but our in-house team handles our web development. Please remove us from your list.';
                            setCustomReplyText(text);
                            handleSimulateReply(text);
                          }}
                          className="p-3 rounded-xl bg-red-950/20 hover:bg-red-900/30 border border-red-500/30 hover:border-red-500/60 text-left transition-all cursor-pointer group"
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold text-red-300">
                            <AlertCircle className="h-4 w-4 text-red-400" />
                            Not Interested
                          </span>
                          <p className="text-[10px] text-zinc-400 mt-1 line-clamp-2">
                            Polite rejection / unsubscribe request.
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* Custom Text Option */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-zinc-300">Or Type Any Custom Prospect Reply:</label>
                      <textarea
                        rows={3}
                        value={customReplyText}
                        onChange={(e) => setCustomReplyText(e.target.value)}
                        disabled={isSimulatingReply}
                        placeholder="Type prospect reply here..."
                        className="w-full p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs focus:border-violet-500 outline-none transition-all placeholder:text-zinc-600 resize-none disabled:opacity-50"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSimulateReply()}
                      disabled={isSimulatingReply}
                      className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                      {isSimulatingReply ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          <span>AI Analyzing Sentiment & Fetching Calendly...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="h-4 w-4" />
                          <span>Submit Custom Reply & Process Meeting Flow</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Mode B: Real Gmail Inbox Check */}
                {replyMode === 'inbox' && (
                  <div className="p-5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20">
                        <Inbox className="h-5 w-5" />
                      </div>
                      <div className="space-y-1">
                        <h5 className="text-xs font-bold text-white">How to test via real Gmail:</h5>
                        <ol className="text-xs text-zinc-400 list-decimal list-inside space-y-1">
                          <li>Open your email client ({dispatchResult.email}).</li>
                          <li>Find the email from Mrityy Dev with subject &quot;{dispatchResult.subject}&quot;.</li>
                          <li>Reply directly saying: &quot;Let&apos;s book a call this week!&quot;</li>
                          <li>Click the button below to fetch and process your real reply.</li>
                        </ol>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleCheckInbox}
                      disabled={isCheckingReply}
                      className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                      {isCheckingReply ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          <span>Checking Gmail Inbox for New Message...</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4" />
                          <span>Check Gmail Inbox for Prospect Reply</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {replyError && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{replyError}</span>
                  </div>
                )}

                {/* Step 3 & 4: Live Results & Calendly Booking Card */}
                {replyResult && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className={`p-6 rounded-2xl border ${
                      replyResult.intent === 'MEETING'
                        ? 'border-emerald-500/40 bg-gradient-to-b from-emerald-950/20 to-zinc-950/90'
                        : replyResult.intent === 'REJECTED'
                        ? 'border-red-500/30 bg-red-950/10'
                        : 'border-amber-500/30 bg-amber-950/10'
                    } space-y-5 shadow-2xl`}
                  >
                    <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                            replyResult.intent === 'MEETING'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : replyResult.intent === 'REJECTED'
                              ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          Intent: {replyResult.intent}
                        </span>
                        <span className="text-xs text-zinc-400">
                          {replyResult.replied ? 'Reply Ingested & Evaluated' : 'Status Check Complete'}
                        </span>
                      </div>

                      <span className="text-xs font-mono text-zinc-500">Live Stage Complete</span>
                    </div>

                    {/* If Meeting Intent Detected */}
                    {replyResult.intent === 'MEETING' && (
                      <div className="space-y-4">
                        {/* Status Card */}
                        <div
                          className={`p-4 rounded-xl border flex items-start gap-3 transition-all ${
                            bookingConfirmed || replyResult.meetingStatus === 'Calendly Booked'
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          }`}
                        >
                          <CalendarCheck className="h-6 w-6 shrink-0 mt-0.5 text-emerald-400" />
                          <div className="space-y-1">
                            <h4 className="text-sm font-bold text-white flex items-center gap-2">
                              {bookingConfirmed || replyResult.meetingStatus === 'Calendly Booked' ? (
                                <>
                                  <span>🎉 Meeting Confirmed &amp; Booked!</span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 font-mono">
                                    Column AE: Calendly Booked
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span>📩 Automated Reply Email Sent to Prospect!</span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-300 font-mono">
                                    Column AE: Meeting Requested
                                  </span>
                                </>
                              )}
                            </h4>
                            <p className="text-xs text-zinc-300 leading-relaxed">
                              {bookingConfirmed || replyResult.meetingStatus === 'Calendly Booked' ? (
                                <>The meeting has been confirmed on Calendly. CRM Google Sheet Column AE is updated to <strong className="text-emerald-400">&quot;Calendly Booked&quot;</strong> ready for human sales handoff!</>
                              ) : (
                                <>The system recognized the prospect&apos;s request for a call/audit and <strong>automatically dispatched a reply email</strong> to <span className="text-violet-300 underline">{dispatchResult.email}</span> with your Calendly link, Founder Mrityy Dev signature, and portfolio <a href="https://mritify.online" target="_blank" rel="noreferrer" className="text-violet-300 underline">mritify.online</a>.</>
                              )}
                            </p>
                          </div>
                        </div>

                        {/* Who schedules explanation banner */}
                        <div className="p-3.5 rounded-xl bg-zinc-950/90 border border-zinc-800 flex items-start gap-2.5">
                          <HelpCircle className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                          <div className="text-xs text-zinc-300 leading-relaxed">
                            <strong className="text-white">Who schedules the meeting?</strong> The prospect/client schedules it!
                            They receive the email in their inbox, click your Calendly booking link, and select a convenient 15-minute slot. Once booked, status updates to <strong className="text-emerald-400">&quot;Calendly Booked&quot;</strong>.
                          </div>
                        </div>

                        {/* Calendly Booking Link & Actions Box */}
                        {replyResult.calendlyUrl && (
                          <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                                <Calendar className="h-3.5 w-3.5 text-violet-400" />
                                Calendly Scheduling Link Sent in Email (Column AF)
                              </span>
                              <button
                                onClick={() => copyToClipboard(replyResult.calendlyUrl!)}
                                className="flex items-center gap-1 text-[11px] text-violet-400 hover:text-violet-300 font-semibold cursor-pointer"
                              >
                                {copiedLink ? (
                                  <>
                                    <CheckCheck className="h-3.5 w-3.5 text-emerald-400" /> Copied!
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" /> Copy Link
                                  </>
                                )}
                              </button>
                            </div>

                            <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-mono text-emerald-300 break-all select-all">
                              {replyResult.calendlyUrl}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              <a
                                href={replyResult.calendlyUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md active:scale-98 text-center"
                              >
                                <span>1. Open Calendly Page (As Client)</span>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>

                              <button
                                type="button"
                                onClick={handleConfirmBooking}
                                disabled={isConfirmingBooking || bookingConfirmed || replyResult.meetingStatus === 'Calendly Booked'}
                                className={`py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md active:scale-98 cursor-pointer ${
                                  bookingConfirmed || replyResult.meetingStatus === 'Calendly Booked'
                                    ? 'bg-emerald-600/30 border border-emerald-500/50 text-emerald-300 cursor-default'
                                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                }`}
                              >
                                {isConfirmingBooking ? (
                                  <>
                                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                    <span>Updating CRM...</span>
                                  </>
                                ) : bookingConfirmed || replyResult.meetingStatus === 'Calendly Booked' ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                                    <span>2. Meeting Booked in CRM!</span>
                                  </>
                                ) : (
                                  <>
                                    <CalendarCheck className="h-3.5 w-3.5" />
                                    <span>2. Confirm Client Booked Slot</span>
                                  </>
                                )}
                              </button>
                            </div>

                            <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-xs">
                              <span className="text-zinc-500">Live CRM Verification:</span>
                              <a
                                href={dispatchResult.spreadsheetUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-semibold"
                              >
                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                <span>Open Google Sheets CRM Row #{dispatchResult.rowIndex}</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* If Question or Rejected */}
                    {replyResult.intent !== 'MEETING' && (
                      <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                        <span className="text-xs font-bold text-zinc-300">
                          {replyResult.intent === 'REJECTED'
                            ? '🚫 Prospect Declined Outreach'
                            : '💬 Consultative Question Received'}
                        </span>
                        <p className="text-xs text-zinc-400">
                          {replyResult.intent === 'REJECTED'
                            ? 'Google Sheet column Z updated to "Not Interested" and AE to "No Meeting". Prospect will not be sent further automated follow-ups.'
                            : 'Google Sheet column Z updated to "Replied". The AI consultative response is ready for salesperson handoff.'}
                        </p>
                      </div>
                    )}

                    {/* AI Response Preview */}
                    {replyResult.aiResponse && (
                      <div className="p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80 space-y-1.5">
                        <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider block">
                          AI Evaluator Reasoning:
                        </span>
                        <pre className="text-xs text-zinc-300 font-sans whitespace-pre-wrap leading-relaxed">
                          {replyResult.aiResponse}
                        </pre>
                      </div>
                    )}
                  </motion.div>
                )}
              </div>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}
