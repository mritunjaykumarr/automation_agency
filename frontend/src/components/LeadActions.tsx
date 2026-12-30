'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, PenLine, Search, Send, Square, Trash2, Zap } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { socket } from '../lib/socket';
import { api } from '../lib/api';

type Action = 'analyze' | 'write' | 'send' | 'all';
type Step = Exclude<Action, 'all'>;

/** The statuses My leads knows for a picked lead. */
export interface PickedLead {
  email: string | null;
  ai_analysis_status?: string | null;
  email_generation_status?: string | null;
  email_status?: string | null;
}
interface ActionState {
  action: Action;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  message: string;
  nextAt?: string;
  done: number;
  total: number;
}

interface Props {
  /** Picked lead IDs, or null when everything that matches the filter is picked. */
  ids: string[] | null;
  /** The picked leads with their statuses, when all of them are on this page. Null when unknown. */
  picks?: PickedLead[] | null;
  count: number;
  filter: { type: string; search: string };
  onClear: () => void;
  onChanged: () => void;
}

const STEPS: Array<{ action: Step; label: string; icon: typeof Search; hint: string }> = [
  { action: 'analyze', label: '1. AI analysis', icon: Search, hint: 'Studies each website and looks for a real opportunity' },
  { action: 'write', label: '2. Write emails', icon: PenLine, hint: 'Writes one email per lead. Runs the analysis first where it is missing. Sends nothing.' },
  { action: 'send', label: '3. Send emails', icon: Send, hint: 'Sends the approved emails from your Gmail, each in its lead’s working hours' },
];

const CONTACTED = ['Sent', 'Sending', 'Bounced', 'Check Manually', 'Failed'];

/** How many picked leads still need each step. Null when the statuses are not known. */
function workLeft(picks: PickedLead[] | null | undefined): Record<Step, number> | null {
  // Nothing picked: no step is done or due yet.
  if (!picks || picks.length === 0) return null;
  const open = picks.filter((l) => l.email && !CONTACTED.includes(l.email_status || ''));
  return {
    analyze: open.filter((l) => l.ai_analysis_status !== 'Completed').length,
    write: open.filter((l) => !['Ready', 'Manual Review', 'Skipped'].includes(l.email_generation_status || '')).length,
    send: open.filter((l) => l.email_generation_status === 'Ready').length,
  };
}

export function LeadActions({ ids, picks, count, filter, onClear, onChanged }: Props) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [state, setState] = useState<ActionState | null>(null);
  const [confirm, setConfirm] = useState<'send' | 'all' | 'remove' | null>(null);
  const [limit, setLimit] = useState<{ remainingDailyLimit: number; dailyLimit: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = state?.status === 'running';

  useEffect(() => {
    if (!token) return;
    const read = () => api<{ state: ActionState | null }>('/api/leads/action', token).then((data) => setState(data.state)).catch(() => undefined);
    const onAction = (next: ActionState) => {
      setState(next);
      onChanged();
    };
    read();
    socket.on('leads:action', onAction);
    socket.on('connect', read); // updates missed while offline
    socket.on('email:sent', onChanged);
    socket.on('email:failed', onChanged);
    return () => {
      socket.off('leads:action', onAction);
      socket.off('connect', read);
      socket.off('email:sent', onChanged);
      socket.off('email:failed', onChanged);
    };
  }, [token, onChanged]);

  const start = async (action: Action) => {
    setBusy(true);
    setError(null);
    setConfirm(null);
    try {
      const body = ids ? { action, ids } : { action, all: true, ...filter };
      const data = await api<{ state: ActionState }>('/api/leads/action', token, { method: 'POST', body: JSON.stringify(body) });
      // A live update may already have arrived and be newer.
      setState((current) => (current?.status === 'running' && current.action === action ? current : data.state));
      onClear();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const askToSend = async (kind: 'send' | 'all' = 'send') => {
    setError(null);
    setConfirm(kind);
    setLimit(null);
    setLimit(await api<{ remainingDailyLimit: number; dailyLimit: number }>('/api/campaigns/sending-settings', token).catch(() => null));
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api('/api/leads/remove', token, { method: 'POST', body: JSON.stringify({ ids }) });
      onClear();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
    setConfirm(null);
    setBusy(false);
  };

  const stop = () => api('/api/leads/action/stop', token, { method: 'POST' }).catch((err: Error) => setError(err.message));
  const leadsText = `${count} ${count === 1 ? 'lead' : 'leads'}`;
  const work = workLeft(picks);
  const nextStep: Step | null = !work ? null : work.analyze ? 'analyze' : work.write ? 'write' : work.send ? 'send' : null;
  const nextHint = !count || running || !work
    ? null
    : nextStep === 'analyze'
    ? 'Next: AI analysis. Or press Do all 3 steps and the emails go out by themselves in each lead’s working hours.'
    : nextStep === 'write'
    ? 'Analysis is done. Next: write the emails. Or press Do all 3 steps to write and send them by themselves.'
    : nextStep === 'send'
    ? 'Emails are written. Next: send them. Each goes out in its lead’s working hours, their time.'
    : 'Everything is done for the selected leads: they have been emailed, or their email needs your review.';

  return (
    <div className="sticky top-0 z-10 space-y-3 border-b border-zinc-800/70 bg-zinc-950/95 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-2 min-w-32 text-sm font-semibold text-white">{count ? `${leadsText} selected` : 'Select leads to start'}</span>
        <button
          type="button"
          title="Analyses, writes and sends in one go. Each email goes out in its lead's working hours. Emails that need review are not sent."
          disabled={!count || running || busy}
          onClick={() => void askToSend('all')}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          <Zap className="h-3.5 w-3.5" /> Do all 3 steps
        </button>
        <span className="mx-1 text-xs text-zinc-500">or one at a time:</span>
        {STEPS.map(({ action, label, icon: Icon, hint }) => {
          const left = work?.[action];
          const done = left === 0;
          const isNext = action === nextStep;
          return (
            <button
              key={action}
              type="button"
              title={done ? `Done for the selected leads` : hint}
              disabled={!count || running || busy || done}
              aria-label={done ? `${label}: done for the selected leads` : label}
              onClick={() => (action === 'send' ? void askToSend('send') : void start(action))}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer disabled:cursor-not-allowed ${
                done
                  ? 'border border-emerald-500/40 text-emerald-300'
                  : isNext
                  ? 'bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-40'
                  : 'border border-zinc-700 text-zinc-200 hover:border-violet-500 disabled:opacity-40'
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />} {label}
              {done ? <span className="font-semibold">done</span> : left !== undefined && <span className="font-semibold opacity-80">({left})</span>}
            </button>
          );
        })}
        {count > 0 && (
          <>
            {ids && (
              <button type="button" disabled={busy} onClick={() => setConfirm('remove')} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-300 hover:border-red-800 hover:text-red-300 cursor-pointer">
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            )}
            <button type="button" onClick={onClear} className="px-2 py-2 text-xs text-zinc-400 underline hover:text-white cursor-pointer">Clear</button>
          </>
        )}
      </div>

      {nextHint && <p className="text-xs text-zinc-400">{nextHint}</p>}

      {confirm && count > 0 && (
        <div role="alertdialog" aria-label="Please confirm" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-50">
          <span>
            {confirm === 'all'
              ? `Analyse, write and send emails to ${leadsText}? Each email goes out in its lead’s morning, their time. Emails that need your review are not sent. ${limit ? `Up to ${limit.remainingDailyLimit} can go out today (limit: ${limit.dailyLimit} in 24 hours); the rest stay ready to send. ` : ''}Sent emails cannot be taken back.`
              : confirm === 'send'
              ? `Send the approved emails of ${leadsText} from your Gmail? Each goes out in its lead’s morning, their time. ${limit ? `You can send ${limit.remainingDailyLimit} more today (limit: ${limit.dailyLimit} in 24 hours). ` : ''}Sent emails cannot be taken back.`
              : `Remove ${leadsText} from My Leads? They will not be found again in later searches. Your Google Sheets stay as they are.`}
          </span>
          <span className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs font-semibold cursor-pointer">Cancel</button>
            <button type="button" disabled={busy} onClick={() => (confirm === 'remove' ? void remove() : void start(confirm))} className={`rounded-lg px-3 py-1.5 text-xs font-bold text-white cursor-pointer ${confirm === 'remove' ? 'bg-red-700 hover:bg-red-600' : 'bg-emerald-600 hover:bg-emerald-500'}`}>
              {confirm === 'all' ? 'Yes, do all 3 steps' : confirm === 'send' ? 'Send' : 'Remove'}
            </button>
          </span>
        </div>
      )}

      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}

      {state && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${state.status === 'failed' ? 'border-red-900/40 bg-red-950/40 text-red-200' : running ? 'border-violet-500/30 bg-violet-500/10 text-violet-100' : /failed|limit at Groq|over your limit|Nothing was sent/i.test(state.message) ? 'border-amber-500/40 bg-amber-500/10 text-amber-100' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'}`}>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              {running && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
              {state.message}{running && state.done > 0 ? `: ${state.done} of ${state.total}` : ''}{!running && state.nextAt ? ` That is ${new Date(state.nextAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} your time.` : ''}
            </span>
            {running
              ? <button type="button" onClick={stop} className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/40 px-3 py-1.5 text-xs font-bold cursor-pointer"><Square className="h-3 w-3" /> Stop</button>
              : <button type="button" onClick={() => setState(null)} className="text-xs underline cursor-pointer">Close</button>}
          </div>
          {running && state.total > 0 && (
            <div className="mt-2 h-1.5 rounded-full bg-violet-950"><div className="h-full rounded-full bg-violet-400 transition-[width]" style={{ width: `${(state.done / state.total) * 100}%` }} /></div>
          )}
        </div>
      )}
    </div>
  );
}
