'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, RefreshCw, Search, Trash2, XCircle } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

interface SerperKey {
  mask: string;
  source: 'ui' | 'env';
  status: 'ready' | 'empty' | 'invalid' | 'limited';
  until: number | null;
  reason?: string;
  credits: number | null;
}

interface SerperSummary {
  count: number;
  uiCount: number;
  envCount: number;
  activeIndex: number;
  keys: SerperKey[];
}

const LABEL: Record<SerperKey['status'], string> = { ready: 'Ready', empty: 'No credits', invalid: 'Refused', limited: 'Busy' };

function KeyBadge({ info, active }: { info: SerperKey; active: boolean }) {
  const tone =
    info.status === 'ready'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
      : info.status === 'limited'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
        : 'border-red-900/50 bg-red-950/40 text-red-200';
  const Icon = info.status === 'ready' ? CheckCircle2 : info.status === 'limited' ? Clock : XCircle;
  return (
    <span title={info.reason} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <code className="font-mono">{info.mask}</code>
      <span className="opacity-80">
        {LABEL[info.status]}
        {info.credits !== null && info.status === 'ready' ? `, ${info.credits.toLocaleString()} credits` : ''}
      </span>
      {active && info.status === 'ready' && <span className="rounded bg-white/10 px-1 text-[10px] font-semibold">In use</span>}
      {info.source === 'env' && <span className="text-[10px] opacity-60">(server)</span>}
    </span>
  );
}

/** Several Serper search keys: when one runs out of credits, searches carry on with the next. */
export function SerperKeysPanel() {
  const token = useAuthStore((state) => state.session?.access_token);
  const [summary, setSummary] = useState<SerperSummary | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'clear'>('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    api<SerperSummary>('/api/leads/serper-keys', token).then(setSummary).catch(() => {});
  }, [token]);

  const save = async (keys: string, mode: 'append' | 'replace', kind: 'save' | 'clear') => {
    setBusy(kind);
    setNotice(null);
    try {
      const res = await api<{ message: string; summary: SerperSummary }>('/api/leads/serper-keys', token, {
        method: 'PUT',
        body: JSON.stringify({ keys, mode }),
      });
      setSummary(res.summary);
      setInput('');
      setNotice({ ok: true, text: kind === 'clear' ? 'Saved keys removed. Keys set on the server still work.' : res.message });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setBusy('');
  };

  const test = async () => {
    setBusy('test');
    setNotice(null);
    try {
      const res = await api<{ summary: SerperSummary }>('/api/leads/serper-keys/test', token, { method: 'POST' });
      setSummary(res.summary);
      const ready = res.summary.keys.filter((k) => k.status === 'ready');
      const credits = ready.reduce((sum, k) => sum + (k.credits ?? 0), 0);
      setNotice({
        ok: ready.length > 0,
        text: `${ready.length} of ${res.summary.count} key${res.summary.count === 1 ? '' : 's'} ready${credits ? `, ${credits.toLocaleString()} credits in total` : ''}.`,
      });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setBusy('');
  };

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <Search className="h-5 w-5 text-violet-400" />
            Search keys (Serper)
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Lead searches use these keys. When one runs out of credits or is refused, the search carries on with the next one.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={test} disabled={!!busy || !summary?.count} className="desk-btn-quiet inline-flex items-center gap-1.5 text-xs disabled:opacity-50">
            {busy === 'test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Check credits
          </button>
          {!!summary?.uiCount && (
            <button type="button" onClick={() => save('', 'replace', 'clear')} disabled={!!busy} className="desk-btn-quiet inline-flex items-center gap-1.5 text-xs text-red-300 disabled:opacity-50">
              <Trash2 className="h-3.5 w-3.5" />
              Remove saved
            </button>
          )}
        </div>
      </div>

      {summary && summary.count > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
          {summary.keys.map((k, i) => (
            <KeyBadge key={`${i}-${k.mask}`} info={k} active={i === summary.activeIndex} />
          ))}
        </div>
      )}
      {summary && summary.count === 0 && <p className="mt-4 text-sm text-red-300">No search key yet, so lead searches cannot run. Paste one below.</p>}

      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`mt-4 rounded-xl border px-4 py-3 text-sm ${notice.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100' : 'border-red-900/40 bg-red-950/40 text-red-200'}`}>
          {notice.text}
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim()) return setNotice({ ok: false, text: 'Paste at least one key first.' });
          void save(input, 'append', 'save');
        }}
        className="mt-5"
      >
        <label className="block text-xs font-semibold text-zinc-300">
          Paste Serper API keys
          <textarea
            rows={3}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="One key per line"
            autoComplete="off"
            spellCheck={false}
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs font-normal text-white outline-none focus:border-violet-500"
          />
          <span className="mt-1 block font-normal text-zinc-500">
            One per line or comma-separated. Find yours at serper.dev, under API key. New keys are added to the ones you have.
          </span>
        </label>
        <div className="mt-3 flex justify-end">
          <button type="submit" disabled={!!busy} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50">
            {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />}
            Save keys
          </button>
        </div>
      </form>
    </section>
  );
}
