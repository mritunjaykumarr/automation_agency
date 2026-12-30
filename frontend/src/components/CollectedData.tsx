'use client';

import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import {
  Play,
  FileSpreadsheet,
  Eye,
  RefreshCw,
  Loader2,
  Database,
  Search,
  ArrowRight,
  BarChart,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar,
  Filter,
  Pause,
  StopCircle,
  Sparkles,
  Mail,
  Send,
  MessageSquare,
  Zap,
  Sliders,
  Settings,
  ShieldAlert,
  Check,
  AlertCircle,
  X
} from 'lucide-react';
import { socket } from '../lib/socket';
import { api, BACKEND_URL } from '../lib/api';
import { ViewDataModal } from './ViewDataModal';


export interface Campaign {
  id: string;
  name: string;
  country: string;
  keywords: string;
  status: string;
  spreadsheet_id: string | null;
  total_leads: number;
  valid_emails: number;
  invalid_emails: number;
  duplicate_emails: number;
  ai_pending: number;
  /** Leads each step still has to do (and how many of those failed before). Missing on older servers. */
  ai_todo?: number;
  ai_failed?: number;
  write_todo?: number;
  write_failed?: number;
  send_todo?: number;
  ai_completed: number;
  /** The server's latest progress for this campaign (kept while you are on other pages). */
  live_progress?: {
    campaignId: string; stage: string; status: string; total: number; completed: number;
    failed?: number; blocked?: number; reason?: string; currentEmail?: string; nextAt?: string | null; updatedAt?: string;
  };
  /** Leads without an email: never analysed. */
  ai_skipped?: number;
  emails_generated: number;
  emails_sent: number;
  emails_blocked: number;
  emails_remaining: number;
  needs_review?: number;
  replies_received: number;
  meetings_scheduled: number;
  meetings_requested?: number;
  scraping_status: string;
  ai_status: string;
  email_generation_status: string;
  email_campaign_status: string;
  reply_status: string;
  meeting_status: string;
  next_stage: string;
  next_action_label: string;
  automation_mode?: 'automatic' | 'manual';
  send_limit_reached?: boolean;
  last_error_message?: string;
  created_at: string;
  updated_at: string;
}

export interface SendingSettings {
  gmailAccount: string;
  emailsSentToday: number;
  dailyLimit: number;
  remainingDailyLimit: number;
  sendDelaySeconds: number;
  cooldownStatus: string;
  cooldownStartTime?: string | null;
  nextAvailableTime: string;
  isCooldownActive: boolean;
  currentSendingStatus: string;
}

type SortOption = 'date' | 'leads' | 'emails' | 'status' | 'updated';

export function CollectedData() {
  const { session } = useAuthStore();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [globalMode, setGlobalMode] = useState<'automatic' | 'manual'>('automatic');

  // Account Sending & Rate Guard Settings
  const [sendingSettings, setSendingSettings] = useState<SendingSettings>({
    gmailAccount: 'Authenticated Gmail Account',
    emailsSentToday: 0,
    dailyLimit: 5,
    remainingDailyLimit: 5,
    sendDelaySeconds: 30,
    cooldownStatus: 'Inactive',
    nextAvailableTime: 'Available Now',
    isCooldownActive: false,
    currentSendingStatus: 'idle',
  });
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [editDailyLimit, setEditDailyLimit] = useState(5);
  const [editDelaySeconds, setEditDelaySeconds] = useState(30);
  const [savingSettings, setSavingSettings] = useState(false);

  // UI State
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date');
  const [selectedCampaignForData, setSelectedCampaignForData] = useState<Campaign | null>(null);
  const [dataModalFilter, setDataModalFilter] = useState<'all' | 'blocked' | 'sent' | 'replies' | 'review'>('all');
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  };

  // Action State
  const [confirmModal, setConfirmModal] = useState<{
    campaignId: string;
    stage: string;
    title: string;
    description: string;
    actionLabel: string;
    actionFn: () => void;
  } | null>(null);
  const [triggering, setTriggering] = useState<string | null>(null);
  const [progressData, setProgressData] = useState<
    Record<
      string,
      {
        stage: string;
        status: string;
        total: number;
        completed: number;
        failed?: number;
        blocked?: number;
        reason?: string;
        currentEmail?: string;
        nextAt?: string | null;
        /** When the server recorded it, to tell newer from older. */
        updatedAt?: string;
      }
    >
  >({});

  // Which address emails go out from: the current choice, and per campaign what was really used.
  const [sender, setSender] = useState<{ current: string; ok: boolean; names: Record<string, string> } | null>(null);
  const [campaignFrom, setCampaignFrom] = useState<Record<string, Record<string, { sent: number }>>>({});
  const fetchSenders = async () => {
    try {
      const [info, per] = await Promise.all([
        api<{ addresses: Array<{ email: string; name?: string }>; primary: string; current: string; currentOk: boolean }>('/api/sender', session?.access_token),
        api<{ campaigns: Record<string, Record<string, { sent: number }>> }>('/api/sender/campaigns', session?.access_token),
      ]);
      const names: Record<string, string> = { '': info.primary };
      for (const a of info.addresses) names[a.email.toLowerCase()] = a.name ? `${a.name} <${a.email}>` : a.email;
      if (info.primary) names[''] = names[info.primary.toLowerCase()] || info.primary;
      setSender({ current: (info.current || info.primary || '').toLowerCase(), ok: info.currentOk !== false, names });
      setCampaignFrom(per.campaigns || {});
    } catch {
      // The card simply leaves the line out.
    }
  };
  const senderLabel = (email: string) => sender?.names[email.toLowerCase()] || email || sender?.names[''] || 'your Gmail';

  const fetchCampaigns = async () => {
    try {
      const data = await api<Campaign[]>('/api/campaigns', session?.access_token);
      setCampaigns(data);
      // After leaving the page and coming back, show what is running from the server's record.
      setProgressData((prev) => {
        const next = { ...prev };
        for (const c of data) {
          const live = c.live_progress;
          if (!live) continue;
          const mine = next[c.id];
          // A newer update that arrived over the live connection wins.
          if (mine && mine.updatedAt && live.updatedAt && mine.updatedAt > live.updatedAt) continue;
          const status = live.status === 'blocked_limit' ? live.status : live.status.charAt(0).toUpperCase() + live.status.slice(1);
          next[c.id] = { ...live, status };
        }
        return next;
      });
      setLoadError(null);
      if (data[0]?.automation_mode) setGlobalMode(data[0].automation_mode);
    } catch (err) {
      // Shown to the user. This used to appear as "No campaigns found".
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const fetchSendingSettings = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/sending-settings`, {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSendingSettings(data);
        // Campaigns waiting for their leads' morning, so the card shows it after a page reload.
        const schedule = (data.schedule || {}) as Record<string, { waiting: number; nextAt: string | null; reason: string }>;
        setProgressData((prev) => {
          const next = { ...prev };
          for (const [id, plan] of Object.entries(schedule)) {
            if (!next[id] || next[id].status === 'Scheduled') {
              next[id] = { stage: 'Email Campaign', status: 'Scheduled', total: plan.waiting, completed: 0, reason: plan.reason, nextAt: plan.nextAt };
            }
          }
          return next;
        });
        setEditDailyLimit(data.dailyLimit || 5);
        setEditDelaySeconds(data.sendDelaySeconds || 30);
      }
    } catch (err) {
      console.error('Failed to fetch sending settings:', err);
    }
  };

  useEffect(() => {
    if (session) {
      fetchCampaigns();
      fetchSendingSettings();
      fetchSenders();
    }
  }, [session]);

  useEffect(() => {
    type Progress = {
      campaignId: string; stage: string; status: string; total: number; completed: number;
      failed?: number; blocked?: number; reason?: string; currentEmail?: string; nextAt?: string | null;
    };
    const refresh = () => {
      fetchCampaigns();
      fetchSendingSettings();
      fetchSenders();
    };
    const onProgress = (update: Progress) => {
      // The server sends both "running" and "Running".
      const status = update.status === 'blocked_limit' ? update.status : update.status.charAt(0).toUpperCase() + update.status.slice(1);
      setProgressData((prev) => ({ ...prev, [update.campaignId]: { ...update, status } }));
      if (['Completed', 'Failed', 'blocked_limit', 'Stopped', 'Paused'].includes(status)) refresh();
    };
    const onLimit = (data: { campaignId: string; reason: string; sent: number; remaining: number }) => {
      setProgressData((prev) => ({
        ...prev,
        [data.campaignId]: {
          stage: 'Email Campaign', status: 'blocked_limit', total: data.sent + data.remaining, completed: data.sent, reason: data.reason,
        },
      }));
      refresh();
    };
    const onSettings = (data: SendingSettings) => setSendingSettings(data);

    // Removed by reference: socket.off(name) alone also removed the dashboard's listeners.
    socket.on('campaign:progress', onProgress);
    socket.on('email:limit_reached', onLimit);
    socket.on('account:sending_config_updated', onSettings);
    socket.on('email:sent', refresh);
    socket.on('lead:replied', fetchCampaigns);
    socket.on('lead:meeting_booked', fetchCampaigns);
    return () => {
      socket.off('campaign:progress', onProgress);
      socket.off('email:limit_reached', onLimit);
      socket.off('account:sending_config_updated', onSettings);
      socket.off('email:sent', refresh);
      socket.off('lead:replied', fetchCampaigns);
      socket.off('lead:meeting_booked', fetchCampaigns);
    };
    // Subscribed again when the session changes, so requests use the current token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const saveSendingSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/sending-settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          dailyLimit: Number(editDailyLimit),
          sendDelaySeconds: Number(editDelaySeconds),
        }),
      });
      if (res.ok) {
        await fetchSendingSettings();
        setShowSettingsModal(false);
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleGlobalMode = async (newMode: 'automatic' | 'manual') => {
    setGlobalMode(newMode);
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/global/mode`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ automation_mode: newMode, is_global: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (newMode === 'automatic') showToast(data.started ? `Auto mode is on. Started: ${data.started}.` : 'Auto mode is on. Every step runs by itself from now on.', 'success');
      fetchCampaigns();
    } catch (err) {
      console.error('Failed to update global mode:', err);
    }
  };

  const toggleCampaignMode = async (campaignId: string, currentMode: 'automatic' | 'manual') => {
    const nextMode = currentMode === 'automatic' ? 'manual' : 'automatic';
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/mode`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ automation_mode: nextMode }),
      });
      const data = await res.json().catch(() => ({}));
      if (nextMode === 'automatic') {
        showToast(data.started ? `Auto mode is on. Started ${data.started}; the next steps follow by themselves.` : 'Auto mode is on. Nothing is waiting right now; new leads go through every step by themselves.', 'success');
      }
      fetchCampaigns();
    } catch (err) {
      console.error('Failed to update campaign mode:', err);
    }
  };

  const executeStage = async (campaignId: string, endpoint: string) => {
    setConfirmModal(null);
    setTriggering(campaignId);
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/${endpoint}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(data.message || `Started ${endpoint}!`, 'success');

        // Automatically open the Replies & Meetings modal when checking replies
        if (endpoint === 'check-replies') {
          const targetCampaign = campaigns.find((c) => c.id === campaignId);
          if (targetCampaign) {
            setDataModalFilter('replies');
            setSelectedCampaignForData(targetCampaign);
          }
        }

        setTimeout(() => {
          fetchCampaigns();
          fetchSendingSettings();
        }, 1200);
      } else {
        showToast(data.error || data.message || `Failed to start ${endpoint}`, 'error');
      }
    } catch (err: any) {
      console.error('Error triggering stage:', err);
      showToast(err.message || 'Error triggering stage', 'error');
    } finally {
      setTriggering(null);
    }
  };

  const pauseRunningStage = async (campaignId: string, stage: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/pause-stage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ stage }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(data.message || `${stage} paused.`, 'info');
      }
      fetchCampaigns();
    } catch (err: any) {
      console.error('Failed to pause stage:', err);
      showToast(err.message || 'Failed to pause stage', 'error');
    }
  };

  const stopRunningStage = async (campaignId: string, stage: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/stop-stage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ stage }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(data.message || `${stage} stopped.`, 'info');
      }
      fetchCampaigns();
    } catch (err: any) {
      console.error('Failed to stop stage:', err);
      showToast(err.message || 'Failed to stop stage', 'error');
    }
  };

  const resumeRunningStage = async (
    campaignId: string,
    stage: string,
    options?: { force?: boolean; scheduleLater?: boolean }
  ) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/resume-stage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ stage, force: options?.force, scheduleLater: options?.scheduleLater }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(data.message || `${stage} resumed successfully!`, 'success');
        fetchCampaigns();
        fetchSendingSettings();
      } else {
        showToast(data.error || data.message || `Failed to resume ${stage}`, 'error');
      }
    } catch (err: any) {
      console.error('Failed to resume stage:', err);
      showToast(err.message || 'Failed to resume stage', 'error');
    }
  };

  const openConfirmModal = (
    c: Campaign,
    endpoint: string,
    title: string,
    description: string,
    actionLabel: string
  ) => {
    setConfirmModal({
      campaignId: c.id,
      stage: endpoint,
      title,
      description,
      actionLabel,
      actionFn: () => executeStage(c.id, endpoint),
    });
  };

  const getFilteredAndSortedCampaigns = () => {
    let filtered = campaigns;
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          (c.keywords && c.keywords.toLowerCase().includes(q)) ||
          (c.country && c.country.toLowerCase().includes(q))
      );
    }

    return filtered.sort((a, b) => {
      switch (sortBy) {
        case 'date':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case 'updated':
          return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
        case 'leads':
          return b.total_leads - a.total_leads;
        case 'emails':
          return b.valid_emails - a.valid_emails;
        case 'status':
          return a.status.localeCompare(b.status);
        default:
          return 0;
      }
    });
  };

  if (loading) {
    return (
      <div className="p-16 text-center text-zinc-500">
        <Loader2 className="animate-spin mx-auto h-8 w-8 text-violet-500" />
        <span className="text-xs font-mono mt-3 block">Loading campaigns from Google Sheets...</span>
      </div>
    );
  }

  const errorBox = loadError && (
    <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-900/40 bg-red-950/40 px-5 py-4">
      <span className="flex items-center gap-2 text-sm text-red-200"><AlertTriangle className="h-4 w-4 shrink-0" />Your campaigns could not be loaded. {loadError}</span>
      <button type="button" onClick={() => { if (campaigns.length === 0) setLoading(true); fetchCampaigns(); }} className="rounded-lg bg-red-900/60 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-800 cursor-pointer">Try again</button>
    </div>
  );
  if (errorBox && campaigns.length === 0) return errorBox;

  if (campaigns.length === 0) {
    return (
      <div className="p-16 text-center bg-zinc-900/20 rounded-2xl border border-zinc-800/80 mt-8">
        <div className="bg-zinc-800/50 p-4 rounded-full w-fit mx-auto mb-4 border border-zinc-700/50">
          <Database className="h-8 w-8 text-zinc-500" />
        </div>
        <h3 className="text-xl font-bold text-white mb-2">No campaigns found</h3>
        <p className="text-zinc-500 text-sm">Start a lead discovery workflow in the New Discovery tab.</p>
      </div>
    );
  }

  const displayedCampaigns = getFilteredAndSortedCampaigns();

  return (
    <div className="space-y-6 mt-6">
      {errorBox}
      {/* Top Global Control & Safety Guard Dashboard */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Pipeline Automation Switch */}
        <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-400 border border-violet-500/20">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-white uppercase tracking-wider block">Automation Mode</span>
              <span className="text-[11px] text-zinc-400">
                {globalMode === 'automatic'
                  ? 'Auto Chaining Active: stages trigger autonomously.'
                  : 'Manual Mode: stages wait for user confirmation.'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 mt-4">
            <button
              onClick={() => toggleGlobalMode('automatic')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                globalMode === 'automatic'
                  ? 'bg-violet-600 text-white shadow-[0_0_15px_rgba(124,58,237,0.3)]'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
              }`}
            >
              <Zap className="h-3.5 w-3.5" /> Auto Mode
            </button>
            <button
              onClick={() => toggleGlobalMode('manual')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                globalMode === 'manual'
                  ? 'bg-zinc-800 text-white border border-zinc-700 shadow-md'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" /> Manual Mode
            </button>
          </div>
        </div>

        {/* Card 2 & 3: Gmail Sending Safety & Rate Control Card (Requirements 1, 2, 5, 6, 7 in PRD) */}
        <div className="lg:col-span-2 bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white uppercase tracking-wider block">
                  Gmail Rate & Account Safety Guard
                </span>
                <span className="text-[11px] text-zinc-400 font-mono">
                  Account: {sendingSettings.gmailAccount}
                </span>
              </div>
            </div>

            <button
              onClick={() => setShowSettingsModal(true)}
              className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5 text-zinc-400" /> Configure Safety Limits
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-zinc-800/60">
            <div className="bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/60">
              <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Sent Today</span>
              <span className="text-lg font-black text-white mt-0.5 block">
                {sendingSettings.emailsSentToday}{' '}
                <span className="text-xs text-zinc-500 font-normal">/ {sendingSettings.dailyLimit}</span>
              </span>
            </div>

            <div className="bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/60">
              <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Daily Remaining</span>
              <span className="text-lg font-black text-emerald-400 mt-0.5 block">
                {sendingSettings.remainingDailyLimit}
              </span>
            </div>

            <div className="bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/60">
              <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Send Delay</span>
              <span className="text-lg font-black text-blue-400 mt-0.5 block">
                {sendingSettings.sendDelaySeconds}s
              </span>
            </div>

            <div className="bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/60">
              <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">24h Cooldown</span>
              <span
                className={`text-xs font-bold mt-1.5 block truncate ${
                  sendingSettings.isCooldownActive ? 'text-amber-400 animate-pulse' : 'text-emerald-400'
                }`}
                title={sendingSettings.nextAvailableTime}
              >
                {sendingSettings.isCooldownActive ? 'Active (Limit Reached)' : 'Ready / Inactive'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Toolbar: Search and Filter */}
      <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-zinc-900/20 p-4 rounded-xl border border-zinc-800/80">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search campaigns or keywords..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-violet-500/50"
          />
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <Filter className="h-4 w-4 text-zinc-500" />
          <span className="text-xs font-semibold text-zinc-400">Sort:</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 rounded-lg px-3 py-2 outline-none focus:border-violet-500/50"
          >
            <option value="date">Created Date</option>
            <option value="updated">Last Updated</option>
            <option value="leads">Total Leads</option>
            <option value="emails">Valid Emails</option>
            <option value="status">Status</option>
          </select>
        </div>
      </div>

      {/* Campaigns Grid */}
      <div className="grid gap-6">
        {displayedCampaigns.map((c) => {
          const liveProg = progressData[c.id];
          const hasLiveProg = !!liveProg;
          const isRunning =
            liveProg?.status === 'Running' ||
            c.scraping_status === 'Running' ||
            c.ai_status === 'Running' ||
            c.email_generation_status === 'Running' ||
            c.email_campaign_status === 'Running' ||
            triggering === c.id;

          const isBlockedLimit =
            c.send_limit_reached ||
            c.email_campaign_status === 'Blocked' ||
            liveProg?.status === 'blocked_limit' ||
            sendingSettings.isCooldownActive;

          const campaignMode = c.automation_mode || globalMode;

          // Compute Dynamic "Run Next Step"
          let dynamicNextLabel = c.next_action_label || 'Run Next Step';
          let dynamicNextEndpoint = 'analyze';

          if (c.scraping_status === 'Completed' && c.ai_status !== 'Completed') {
            dynamicNextLabel = 'Run AI Analysis';
            dynamicNextEndpoint = 'analyze';
          } else if (c.ai_status === 'Completed' && c.email_generation_status !== 'Completed') {
            dynamicNextLabel = 'Generate Emails';
            dynamicNextEndpoint = 'generate-emails';
          } else if (c.email_generation_status === 'Completed' && c.email_campaign_status !== 'Completed') {
            dynamicNextLabel = isBlockedLimit ? 'Resume Campaign (Limit Reached)' : 'Run Email Campaign';
            dynamicNextEndpoint = 'run-campaign';
          } else if (c.email_campaign_status === 'Completed' && c.reply_status !== 'Replied') {
            dynamicNextLabel = 'Check Replies';
            dynamicNextEndpoint = 'check-replies';
          } else {
            dynamicNextLabel = 'Process Follow-ups';
            dynamicNextEndpoint = 'run-followups';
          }

          const progPct =
            hasLiveProg && liveProg.total > 0
              ? Math.min(100, Math.round((liveProg.completed / liveProg.total) * 100))
              : 0;

          const pipelineNodes = [
            { label: 'Scraping', status: c.scraping_status },
            { label: 'AI Analysis', status: c.ai_status },
            { label: 'Email Gen', status: c.email_generation_status },
            { label: 'Campaign', status: isBlockedLimit ? 'Blocked' : c.email_campaign_status },
            { label: 'Replies', status: c.reply_status },
            { label: 'Meetings', status: c.meeting_status },
          ];

          return (
            <div
              key={c.id}
              className={`relative p-6 bg-[#fff] border rounded-2xl flex flex-col gap-5 overflow-hidden group shadow-xl transition-all ${
                isBlockedLimit
                  ? 'border-amber-500/40 bg-amber-950/5'
                  : isRunning
                  ? 'border-violet-500/40 bg-violet-950/5'
                  : 'border-zinc-800/80 hover:border-zinc-700'
              }`}
            >
              {/* Header: Name, Mode Tag, and Overall Status */}
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                <div className="flex gap-4">
                  <div className="mt-1 self-start p-2.5 bg-violet-500/10 border border-violet-500/20 rounded-xl text-violet-400">
                    <BarChart className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-xl font-bold text-white tracking-tight">{c.name}</h3>
                      <button
                        onClick={() => toggleCampaignMode(c.id, campaignMode)}
                        title="Toggle Automatic / Manual mode for this campaign"
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono uppercase tracking-wider border transition-all cursor-pointer ${
                          campaignMode === 'automatic'
                            ? 'bg-violet-500/10 border-violet-500/30 text-violet-300 hover:bg-violet-500/20'
                            : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                        }`}
                      >
                        {campaignMode === 'automatic' ? '⚡ Auto Mode' : '✋ Manual Mode'}
                      </button>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-zinc-500 mt-2 font-mono">
                      <span className="flex items-center gap-1">
                        <FileSpreadsheet className="h-3.5 w-3.5 text-zinc-400" /> Google Sheets
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-zinc-400" /> Created:{' '}
                        {new Date(c.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    {sender && (() => {
                      const used = Object.entries(campaignFrom[c.id] || {})
                        .map(([email, v]) => ({ email: email || '', sent: v.sent }))
                        .filter((u) => u.sent > 0)
                        .sort((a, b) => b.sent - a.sent);
                      return (
                        <div className="mt-2 space-y-0.5 text-[13px] text-zinc-400">
                          <p className="flex flex-wrap items-center gap-1.5">
                            <Mail className="h-3.5 w-3.5 text-zinc-400" />
                            New emails go from <strong className="font-semibold text-zinc-200">{senderLabel(sender.current)}</strong>
                            {!sender.ok && <span className="font-semibold text-red-300">(not usable: fix it in Settings)</span>}
                            <span className="text-zinc-500">· change it in Settings</span>
                          </p>
                          {used.length > 0 && (
                            <p className="pl-5">
                              Sent so far from: {used.map((u, i) => (
                                <span key={u.email}>{i > 0 && ', '}{senderLabel(u.email)} ({u.sent})</span>
                              ))}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-300">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isBlockedLimit
                        ? 'bg-amber-400 animate-pulse'
                        : isRunning
                        ? 'bg-violet-400 animate-pulse'
                        : c.email_campaign_status === 'Completed'
                        ? 'bg-emerald-400'
                        : 'bg-blue-400'
                    }`}
                  />
                  {isBlockedLimit ? 'Limit Reached / Paused' : isRunning ? 'Running' : c.status}
                </div>
              </div>

              {/* Gmail Send-Limit Alert Banner (Section 11, 15, 16 in PRD) */}
              {isBlockedLimit && (
                <div className="p-4 bg-amber-950/40 border border-amber-500/40 rounded-xl space-y-2 text-amber-200">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-amber-400 flex-shrink-0" />
                    <span className="font-bold text-sm">⚠ Gmail Sending Limit Reached</span>
                  </div>
                  <div className="text-xs text-amber-300/90 leading-relaxed font-mono">
                    Emails Sent Today: <span className="font-bold text-white">{sendingSettings.emailsSentToday}</span> /{' '}
                    {sendingSettings.dailyLimit} | Remaining in Campaign:{' '}
                    <span className="font-bold text-white">{c.emails_remaining}</span> | Status:{' '}
                    <span className="font-bold text-amber-400">Paused</span>
                  </div>
                  <p className="text-xs text-zinc-300">
                    Reason: Account has reached its safety limit of {sendingSettings.dailyLimit} emails per day. 24-hour
                    cooldown is active. Next available sending time:{' '}
                    <span className="text-amber-300 font-mono">{sendingSettings.nextAvailableTime}</span>.
                  </p>
                  <div className="pt-2 flex flex-wrap gap-2.5 items-center">
                    <button
                      onClick={() => resumeRunningStage(c.id, 'Email Campaign', { scheduleLater: true })}
                      className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 text-black font-bold text-xs rounded-lg transition-all shadow-md cursor-pointer flex items-center gap-1.5"
                    >
                      <Clock className="h-3.5 w-3.5" /> Resume Later (Auto-Schedule)
                    </button>
                    <button
                      onClick={() => resumeRunningStage(c.id, 'Email Campaign', { force: true })}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg transition-all shadow-md cursor-pointer flex items-center gap-1.5"
                    >
                      <Zap className="h-3.5 w-3.5" /> Reset Cooldown &amp; Send Now
                    </button>
                    <button
                      onClick={() => {
                        setDataModalFilter('blocked');
                        setSelectedCampaignForData(c);
                      }}
                      className="px-4 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-semibold rounded-lg border border-zinc-700 transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <Eye className="h-3.5 w-3.5" /> View Blocked Rows
                    </button>
                  </div>
                </div>
              )}

              {/* Stats Metrics Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                <div className="p-3 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Total Leads</span>
                  <span className="text-xl font-black text-white mt-0.5 block">{c.total_leads}</span>
                </div>
                <div className="p-3 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Valid Emails</span>
                  <span className="text-xl font-black text-emerald-400 mt-0.5 block">{c.valid_emails}</span>
                </div>
                <div className="p-3 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">AI Analyzed</span>
                  <span className="text-xl font-black text-violet-400 mt-0.5 block">
                    {c.ai_completed} <span className="text-[10px] text-zinc-500">/ {c.valid_emails}</span>
                  </span>
                  {(c.ai_skipped ?? 0) > 0 && (
                    <span className="mt-0.5 block text-[11px] text-zinc-500">{c.ai_skipped} skipped, no email</span>
                  )}
                </div>
                <div className="p-3 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Emails Ready</span>
                  <span className="text-xl font-black text-blue-400 mt-0.5 block">{c.emails_generated}</span>
                </div>
                <div className="p-3 bg-zinc-950/60 border border-zinc-800/60 rounded-xl">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider block">Emails Sent</span>
                  <span className="text-xl font-black text-emerald-400 mt-0.5 block">{c.emails_sent}</span>
                </div>
                <div
                  onClick={() => {
                    setDataModalFilter('replies');
                    setSelectedCampaignForData(c);
                  }}
                  className="p-3 bg-zinc-950/60 border border-zinc-800/60 hover:border-amber-500/50 hover:bg-zinc-900/60 rounded-xl cursor-pointer transition-all group"
                  title="Click to view all replied leads and scheduled meetings"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-zinc-500 group-hover:text-amber-400 uppercase font-bold tracking-wider block transition-colors">
                      Replies / Meets
                    </span>
                    <span className="text-[10px] text-amber-500/80 font-mono group-hover:text-amber-300">View ↗</span>
                  </div>
                  <span className="text-xl font-black text-amber-400 mt-0.5 block">
                    {c.replies_received}{' '}
                    {c.meetings_scheduled > 0 ? (
                      <span className="text-xs text-emerald-400 font-normal">
                        ({c.meetings_scheduled} booked)
                      </span>
                    ) : (c.meetings_requested || 0) > 0 ? (
                      <span className="text-xs text-violet-400 font-normal">
                        ({c.meetings_requested} link sent)
                      </span>
                    ) : (
                      <span className="text-xs text-zinc-500 font-normal">(0 booked)</span>
                    )}
                  </span>
                </div>
              </div>

              {(c.needs_review || 0) > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3">
                  <span className="text-sm text-violet-100">{c.needs_review} emails need your review before they can be sent.</span>
                  <button
                    onClick={() => { setDataModalFilter('review'); setSelectedCampaignForData(c); }}
                    className="rounded-lg bg-violet-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-violet-500 cursor-pointer"
                  >
                    Review emails
                  </button>
                </div>
              )}

              {/* Independent Pipeline Node Visualizer */}
              <div className="flex items-center gap-2 text-xs font-bold font-mono overflow-x-auto pb-1">
                {pipelineNodes.map((node, i) => {
                  const isDone = node.status === 'Completed' || node.status === 'Replied' || node.status === 'Booked';
                  const isRun =
                    node.status === 'Running' ||
                    node.status === 'Generating' ||
                    node.status === 'Analyzing' ||
                    node.status === 'Link Sent' ||
                    node.status === 'Requested';
                  const isFail = node.status === 'Failed' || node.status === 'Blocked';

                  return (
                    <React.Fragment key={node.label}>
                      <span
                        className={`flex items-center gap-1.5 whitespace-nowrap ${
                          isDone
                            ? 'text-emerald-400'
                            : isRun
                            ? 'text-violet-400'
                            : isFail
                            ? 'text-amber-400'
                            : 'text-zinc-500'
                        }`}
                      >
                        {node.label === 'Meetings' && node.status === 'Link Sent' ? (
                          <>
                            <Calendar className="h-3.5 w-3.5 text-violet-400 animate-pulse" />
                            Meetings (Link Sent)
                          </>
                        ) : (
                          <>
                            {isDone ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : isRun ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isFail ? (
                              <AlertTriangle className="h-3.5 w-3.5" />
                            ) : (
                              <span className="h-3.5 w-3.5 rounded-full border-2 border-zinc-700" />
                            )}
                            {node.label}
                          </>
                        )}
                      </span>
                      {i < pipelineNodes.length - 1 && <ArrowRight className="h-3 w-3 text-zinc-700" />}
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Live Stage Progress Indicator & Running Controls */}
              {hasLiveProg && (
                <div className="p-4 bg-zinc-950/80 rounded-xl border border-zinc-800 space-y-2">
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="text-zinc-200 font-bold flex items-center gap-2">
                      {liveProg.status === 'Running' && <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />}
                      Stage: {liveProg.stage} ({liveProg.status === 'Scheduled' ? 'waiting for the right time' : liveProg.status})
                    </span>
                    <span className="text-zinc-400">
                      {liveProg.completed} / {liveProg.total} completed ({progPct}%)
                    </span>
                  </div>

                  <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden border border-zinc-800">
                    <div
                      className="bg-gradient-to-r from-violet-600 to-emerald-500 h-full transition-all duration-300"
                      style={{ width: `${progPct}%` }}
                    />
                  </div>

                  {liveProg.reason && (
                    <p className="text-xs text-amber-200">
                      {liveProg.reason}
                      {liveProg.status === 'Scheduled' && liveProg.nextAt && (
                        <> That is {new Date(liveProg.nextAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} your time.</>
                      )}
                    </p>
                  )}

                  {liveProg.currentEmail && (
                    <span className="text-[10px] text-zinc-500 font-mono block truncate">
                      Paced Sending to: {liveProg.currentEmail} ({sendingSettings.sendDelaySeconds}s delay between sends)
                    </span>
                  )}

                  {/* Stage Pause / Stop Buttons */}
                  <div className="flex gap-2 pt-1">
                    {(liveProg.status === 'Running' || liveProg.status === 'Scheduled') && (
                      <>
                        <button
                          onClick={() => pauseRunningStage(c.id, liveProg.stage)}
                          className="px-3 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <Pause className="h-3 w-3 text-amber-400" /> Pause Stage
                        </button>
                        <button
                          onClick={() => stopRunningStage(c.id, liveProg.stage)}
                          className="px-3 py-1 bg-red-950/50 hover:bg-red-900 border border-red-800 text-red-300 text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <StopCircle className="h-3 w-3" /> Stop Stage
                        </button>
                      </>
                    )}

                    {(liveProg.status === 'Paused' || liveProg.status === 'paused') && (
                      <button
                        onClick={() => resumeRunningStage(c.id, liveProg.stage)}
                        className="px-3 py-1 bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="h-3 w-3" /> Resume Stage ({liveProg.total - liveProg.completed} pending)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Dedicated Manual Action Toolbar (Section 17 in PRD) */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800/60">
                <span className="text-[10px] text-zinc-500 font-mono self-center mr-2 uppercase font-semibold">
                  Steps:
                </span>
                {(() => {
                  // The three steps in order. A finished step is ticked and locked; the next one is highlighted.
                  const live = progressData[c.id];
                  const busyStage = live && ['Running', 'Scheduled'].includes(live.status) ? live.stage : null;
                  const limitReached = c.status === 'Limit Reached';
                  const steps = [
                    {
                      action: 'analyze', stage: 'AI Analysis', label: '1. AI analysis', icon: Sparkles, todo: c.ai_todo, failed: c.ai_failed,
                      confirm: ['Run AI analysis?', `The AI reads the website of each lead that is not analysed yet in "${c.name}".`, 'Run AI analysis'],
                    },
                    {
                      action: 'generate-emails', stage: 'Email Generation', label: '2. Write emails', icon: Mail, todo: c.write_todo, failed: c.write_failed,
                      confirm: [
                        'Write emails?',
                        (c.ai_todo || 0) > 0
                          ? `${c.ai_todo} ${c.ai_todo === 1 ? 'lead is' : 'leads are'} not analysed yet. The AI analyses them first, then writes an email for every lead that needs one. Nothing is sent.`
                          : 'The AI writes an email for each lead that does not have one yet. Nothing is sent.',
                        'Write emails',
                      ],
                    },
                    {
                      action: 'run-campaign', stage: 'Email Campaign', label: '3. Send emails', icon: Send, todo: c.send_todo, failed: 0,
                      confirm: ['Send emails?', `Approved emails are sent from your Gmail, each in its lead's morning, one every ${sendingSettings.sendDelaySeconds} seconds, at most ${sendingSettings.dailyLimit} a day.`, 'Send emails'],
                    },
                  ] as const;
                  const next = steps.find((s) => s.todo === undefined || s.todo > 0)?.action;
                  return steps.map((step) => {
                    const Icon = step.icon;
                    const running = busyStage === step.stage;
                    const analyseFirst = step.action === 'generate-emails' ? c.ai_todo || 0 : 0;
                    const done = step.todo === 0 && analyseFirst === 0;
                    const sendBlocked = step.action === 'run-campaign' && limitReached && !done;
                    // Nothing to send yet because emails are still being written or reviewed.
                    const nothingYet =
                      step.action === 'run-campaign' && done && (c.emails_sent === 0 || (c.write_todo || 0) > 0 || (c.ai_todo || 0) > 0 || (c.needs_review || 0) > 0);
                    let note: string;
                    if (running) note = live?.status === 'Scheduled' ? 'waiting for send time' : 'running…';
                    else if (nothingYet) note = (c.needs_review || 0) > 0 ? `${c.needs_review} to review first` : 'nothing ready yet';
                    else if (done) note = 'done';
                    else if (sendBlocked) note = 'daily limit reached';
                    else if (step.todo === undefined) note = '';
                    else if (analyseFirst && !step.todo) note = `${analyseFirst} to analyse first`;
                    else if (step.failed && step.failed === step.todo) note = `${step.todo} to retry${analyseFirst ? `, ${analyseFirst} to analyse first` : ''}`;
                    else note = `${step.todo} left${step.failed ? `, ${step.failed} to retry` : ''}${analyseFirst ? `, ${analyseFirst} to analyse first` : ''}`;
                    const locked = running || done || sendBlocked;
                    const style = done && !nothingYet
                      ? 'border-emerald-500/40 text-emerald-300'
                      : locked
                      ? 'border-zinc-800 text-zinc-500'
                      : step.action === next
                      ? 'bg-violet-600 border-violet-600 text-white hover:bg-violet-500'
                      : 'border-zinc-700 text-zinc-200 hover:border-violet-500';
                    return (
                      <button
                        key={step.action}
                        type="button"
                        disabled={locked}
                        aria-label={`${step.label}${note ? `: ${note}` : ''}`}
                        title={done && !nothingYet ? 'Finished for every lead in this campaign' : undefined}
                        onClick={() => openConfirmModal(c, step.action, step.confirm[0], step.confirm[1], step.confirm[2])}
                        className={`px-3 py-1.5 border text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed ${style}`}
                      >
                        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : done && !nothingYet ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                        {step.label}
                        {note && <span className="font-normal opacity-80">({note})</span>}
                      </button>
                    );
                  });
                })()}

                <button
                  onClick={() => executeStage(c.id, 'check-replies')}
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-amber-500/40 text-zinc-300 hover:text-amber-300 text-xs rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
                  title="Check Gmail inbox for new replies and open reply viewer"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-amber-400" /> Check Replies
                </button>

                <button
                  onClick={() => executeStage(c.id, 'run-followups')}
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Clock className="h-3.5 w-3.5 text-sky-400" /> Run Follow-ups
                </button>
              </div>

              {/* Bottom Actions: Open Sheet, View Data, Dynamic Next Step */}
              <div className="flex flex-col sm:flex-row justify-between items-end sm:items-center pt-3 mt-1 border-t border-zinc-800/60">
                <div className="text-[10px] text-zinc-600 font-mono flex items-center gap-1.5 mb-4 sm:mb-0">
                  <Clock className="h-3 w-3" /> Updated {new Date(c.updated_at).toLocaleTimeString()}
                </div>

                <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                  {c.spreadsheet_id && (
                    <a
                      href={`https://docs.google.com/spreadsheets/d/${c.spreadsheet_id}/edit`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-bold rounded-lg transition-all border border-zinc-800 hover:border-zinc-700"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-emerald-400" /> Google Sheet ↗
                    </a>
                  )}

                  <button
                    onClick={() => {
                      setDataModalFilter('all');
                      setSelectedCampaignForData(c);
                    }}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-bold rounded-lg transition-all border border-zinc-800 hover:border-zinc-700 cursor-pointer"
                  >
                    <Eye className="h-4 w-4" /> View Data
                  </button>

                  {/* Dynamic "Run Next Step →" Button (Section 10 in PRD) */}
                  {!isRunning && (
                    <button
                      onClick={() =>
                        openConfirmModal(
                          c,
                          dynamicNextEndpoint,
                          `${dynamicNextLabel}?`,
                          `Execute ${dynamicNextLabel} for campaign "${c.name}".`,
                          dynamicNextLabel
                        )
                      }
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-bold rounded-lg shadow-[0_0_20px_rgba(124,58,237,0.3)] transition-all cursor-pointer"
                    >
                      {dynamicNextLabel} <ArrowRight className="h-4 w-4" />
                    </button>
                  )}

                  {isRunning && !hasLiveProg && (
                    <button
                      disabled
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-2 bg-zinc-800 text-zinc-500 text-xs font-bold rounded-lg transition-all cursor-not-allowed"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" /> Processing...
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Settings Modal for Rate & Safety Guard (Requirement 1, 2, 5, 15) */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setShowSettingsModal(false)} />
          <div className="relative w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl p-8 transform transition-all">
            <div className="flex justify-between items-center mb-6">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-400 border border-violet-500/20">
                  <Settings className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Gmail Rate & Safety Guard</h3>
                  <span className="text-xs text-zinc-500">Configure client limits and sending pace</span>
                </div>
              </div>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="text-zinc-500 hover:text-white p-1 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-zinc-300 block mb-1.5">
                  Delay Between Every Email (Seconds)
                </label>
                <input
                  type="number"
                  min="5"
                  max="300"
                  value={editDelaySeconds}
                  onChange={(e) => setEditDelaySeconds(Number(e.target.value))}
                  className="w-full px-4 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500"
                />
                <span className="text-[10px] text-zinc-500 mt-1 block">
                  Default: 30 seconds. Prevents firing rapid Gmail requests.
                </span>
              </div>

              <div>
                <label className="text-xs font-semibold text-zinc-300 block mb-1.5">
                  Maximum Emails Per Day (Daily Limit)
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={editDailyLimit}
                  onChange={(e) => setEditDailyLimit(Number(e.target.value))}
                  className="w-full px-4 py-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500"
                />
                <span className="text-[10px] text-zinc-500 mt-1 block">
                  Default: 5 emails/day. Triggers 24-hour safety cooldown upon reaching limit.
                </span>
              </div>

              <div className="p-3 bg-zinc-900/60 rounded-xl border border-zinc-800/80 text-xs text-zinc-400 space-y-1 font-mono">
                <div className="flex justify-between">
                  <span>Cooldown Period:</span>
                  <span className="text-white font-bold">24 Hours</span>
                </div>
                <div className="flex justify-between">
                  <span>Current Status:</span>
                  <span className={sendingSettings.isCooldownActive ? 'text-amber-400' : 'text-emerald-400'}>
                    {sendingSettings.cooldownStatus}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowSettingsModal(false)}
                className="flex-1 px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-sm font-bold rounded-xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={saveSendingSettings}
                disabled={savingSettings}
                className="flex-1 px-4 py-2.5 bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setConfirmModal(null)} />
          <div className="relative w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl p-8 transform transition-all">
            <h3 className="text-xl font-bold text-white mb-2">{confirmModal.title}</h3>
            <p className="text-sm text-zinc-400 mb-8 leading-relaxed whitespace-pre-wrap">{confirmModal.description}</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmModal(null)}
                className="flex-1 px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-sm font-bold rounded-xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmModal.actionFn}
                className="flex-1 px-4 py-2.5 bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold rounded-xl shadow-lg transition-all cursor-pointer"
              >
                {confirmModal.actionLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Data Modal */}
      {selectedCampaignForData && (
        <ViewDataModal
          campaignId={selectedCampaignForData.id}
          campaignName={selectedCampaignForData.name}
          spreadsheetUrl={
            selectedCampaignForData.spreadsheet_id
              ? `https://docs.google.com/spreadsheets/d/${selectedCampaignForData.spreadsheet_id}/edit`
              : undefined
          }
          initialFilter={dataModalFilter}
          onClose={() => {
            setSelectedCampaignForData(null);
            setDataModalFilter('all');
          }}
        />
      )}

      {/* Floating Action / Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[80] px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 transition-all animate-in slide-in-from-bottom-5 ${
            toast.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
              : toast.type === 'error'
              ? 'bg-red-950/90 border-red-500/50 text-red-200'
              : 'bg-zinc-900 border-zinc-700 text-zinc-200'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 text-red-400 flex-shrink-0" />
          ) : (
            <Zap className="h-4 w-4 text-violet-400 flex-shrink-0" />
          )}
          <span className="text-xs font-semibold">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 text-zinc-400 hover:text-white p-0.5 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
