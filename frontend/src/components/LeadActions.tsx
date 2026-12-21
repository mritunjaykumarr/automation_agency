'use client';

import { useEffect, useState } from 'react';
import { Loader2, PenLine, Search, Send, Square, Trash2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { socket } from '../lib/socket';
import { api } from '../lib/api';

type Action = 'analyze' | 'write' | 'send';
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
  count: number;
  filter: { type: string; search: string };
  onClear: () => void;
  onChanged: () => void;
}

const STEPS: Array<{ action: Action; label: string; icon: typeof Search; hint: string }> = [
  { action: 'analyze', label: '1. AI analysis', icon: Search, hint: 'Studies each website and looks for a real opportunity' },
  { action: 'write', label: '2. Write emails', icon: PenLine, hint: 'Writes one email per lead. Runs the analysis first where it is missing. Sends nothing.' },
  { action: 'send', label: '3. Send emails', icon: Send, hint: 'Sends the approved emails from your Gmail' },
];

export function LeadActions({ ids, count, filter, onClear, onChanged }: Props) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [state, setState] = useState<ActionState | null>(null);
  const [confirm, setConfirm] = useState<'send' | 'remove' | null>(null);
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

  const askToSend = async () => {
    setError(null);
    setConfirm('send');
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

  return (
    <div className="sticky top-0 z-10 space-y-3 border-b border-zinc-800/70 bg-zinc-950/95 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-2 min-w-32 text-sm font-semibold text-white">{count ? `${leadsText} selected` : 'Select leads to start'}</span>
        {STEPS.map(({ action, label, icon: Icon, hint }) => (
          <button
            key={action}
            type="button"
            title={hint}
            disabled={!count || running || busy}
            onClick={() => (action === 'send' ? void askToSend() : void start(action))}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed ${action === 'send' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-violet-600 hover:bg-violet-500'}`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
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

      {confirm && count > 0 && (
        <div role="alertdialog" aria-label="Please confirm" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-50">
          <span>
            {confirm === 'send'
              ? `Send the approved emails of ${leadsText} from your Gmail? ${limit ? `You can send ${limit.remainingDailyLimit} more now (limit: ${limit.dailyLimit} in 24 hours). ` : ''}Sent emails cannot be taken back.`
              : `Remove ${leadsText} from My Leads? They will not be found again in later searches. Your Google Sheets stay as they are.`}
          </span>
          <span className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs font-semibold cursor-pointer">Cancel</button>
            <button type="button" disabled={busy} onClick={() => (confirm === 'send' ? void start('send') : void remove())} className={`rounded-lg px-3 py-1.5 text-xs font-bold text-white cursor-pointer ${confirm === 'send' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-red-700 hover:bg-red-600'}`}>
              {confirm === 'send' ? 'Send now' : 'Remove'}
            </button>
          </span>
        </div>
      )}

      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}

      {state && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${state.status === 'failed' ? 'border-red-900/40 bg-red-950/40 text-red-200' : running ? 'border-violet-500/30 bg-violet-500/10 text-violet-100' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'}`}>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              {running && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
              {state.message}{running && state.done > 0 ? `: ${state.done} of ${state.total}` : ''}{!running && state.nextAt ? ` That is ${new Date(state.nextAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} your time.` : ''}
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
