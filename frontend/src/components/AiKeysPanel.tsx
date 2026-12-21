'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, RefreshCw, Trash2, XCircle, Clock } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

interface KeyInfo {
  mask: string;
  source: 'ui' | 'env';
  status: 'ready' | 'limited' | 'invalid';
  limitedUntil: number | null;
  reason?: string;
}

interface ProviderSummary {
  count: number;
  uiCount: number;
  envCount: number;
  activeIndex: number;
  keys: KeyInfo[];
}

interface AiKeysSummary {
  groq: ProviderSummary;
  openrouter: ProviderSummary;
}

function StatusBadge({ info, active }: { info: KeyInfo; active: boolean }) {
  const tone =
    info.status === 'invalid'
      ? 'border-red-900/50 bg-red-950/40 text-red-200'
      : info.status === 'limited'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200';

  const Icon = info.status === 'invalid' ? XCircle : info.status === 'limited' ? Clock : CheckCircle2;
  const label = info.status === 'invalid' ? 'Invalid' : info.status === 'limited' ? 'Limited' : 'Ready';

  return (
    <span
      title={info.reason || (info.limitedUntil ? `Resets at ${new Date(info.limitedUntil).toLocaleTimeString()}` : undefined)}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${tone}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <code className="font-mono">{info.mask}</code>
      <span className="opacity-80">• {label}</span>
      {active && info.status === 'ready' && <span className="rounded bg-white/10 px-1 text-[10px] font-semibold">Active</span>}
      <span className="opacity-60 text-[10px]">({info.source})</span>
    </span>
  );
}

/** Paste multiple Groq and OpenRouter API keys; when one hits a limit or fails, the next is used automatically. */
export function AiKeysPanel() {
  const token = useAuthStore((state) => state.session?.access_token);
  const [summary, setSummary] = useState<AiKeysSummary | null>(null);
  const [groqInput, setGroqInput] = useState('');
  const [openrouterInput, setOpenrouterInput] = useState('');
  const [replaceMode, setReplaceMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    api<AiKeysSummary>('/api/leads/ai-keys', token)
      .then(setSummary)
      .catch(() => {});
  }, [token]);

  const saveKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groqInput.trim() && !openrouterInput.trim() && !replaceMode) {
      setNotice({ ok: false, text: 'Paste at least one Groq or OpenRouter key first.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = { mode: replaceMode ? 'replace' : 'append' };
      if (groqInput.trim() || replaceMode) payload.groqKeys = groqInput;
      if (openrouterInput.trim() || replaceMode) payload.openrouterKeys = openrouterInput;

      const res = await api<{ message: string; summary: AiKeysSummary }>('/api/leads/ai-keys', token, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSummary(res.summary);
      setGroqInput('');
      setOpenrouterInput('');
      setNotice({ ok: true, text: res.message });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setSaving(false);
  };

  const clearSaved = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await api<{ message: string; summary: AiKeysSummary }>('/api/leads/ai-keys', token, {
        method: 'PUT',
        body: JSON.stringify({ groqKeys: '', openrouterKeys: '', mode: 'replace' }),
      });
      setSummary(res.summary);
      setNotice({ ok: true, text: 'Cleared saved keys. Server .env keys (if any) remain active.' });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setSaving(false);
  };

  const testKeys = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const res = await api<{ summary: AiKeysSummary }>('/api/leads/ai-keys/test', token, { method: 'POST' });
      setSummary(res.summary);
      const groqReady = res.summary.groq.keys.filter((k) => k.status === 'ready').length;
      const orReady = res.summary.openrouter.keys.filter((k) => k.status === 'ready').length;
      setNotice({
        ok: groqReady + orReady > 0,
        text: `Key check complete: ${groqReady}/${res.summary.groq.count} Groq key(s) ready, ${orReady}/${res.summary.openrouter.count} OpenRouter key(s) ready.`,
      });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setTesting(false);
  };

  const hasSavedUiKeys = Boolean(summary && (summary.groq.uiCount > 0 || summary.openrouter.uiCount > 0));

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <KeyRound className="h-5 w-5 text-violet-400" />
            AI API Keys (Groq &amp; OpenRouter)
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Paste multiple Groq keys and/or OpenRouter keys (one per line or comma-separated). When one key reaches its limit or fails, the next key is used automatically, then OpenRouter is used as fallback.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={testKeys}
            disabled={testing || !summary || (summary.groq.count === 0 && summary.openrouter.count === 0)}
            className="desk-btn-quiet inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Test keys
          </button>
          {hasSavedUiKeys && (
            <button
              type="button"
              onClick={clearSaved}
              disabled={saving}
              className="desk-btn-quiet inline-flex items-center gap-1.5 text-xs text-red-300 hover:text-red-200 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear saved
            </button>
          )}
        </div>
      </div>

      {summary && (summary.groq.count > 0 || summary.openrouter.count > 0) && (
        <div className="mt-4 space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
          {summary.groq.count > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-xs font-semibold text-zinc-400">Groq ({summary.groq.count}):</span>
              {summary.groq.keys.map((k, idx) => (
                <StatusBadge key={`groq-${idx}-${k.mask}`} info={k} active={idx === summary.groq.activeIndex} />
              ))}
            </div>
          )}
          {summary.openrouter.count > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-xs font-semibold text-zinc-400">OpenRouter ({summary.openrouter.count}):</span>
              {summary.openrouter.keys.map((k, idx) => (
                <StatusBadge key={`or-${idx}-${k.mask}`} info={k} active={idx === summary.openrouter.activeIndex} />
              ))}
            </div>
          )}
        </div>
      )}

      {notice && (
        <p
          role={notice.ok ? 'status' : 'alert'}
          className={`mt-4 rounded-xl border px-4 py-3 text-sm ${notice.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100' : 'border-red-900/40 bg-red-950/40 text-red-200'}`}
        >
          {notice.text}
        </p>
      )}

      <form onSubmit={saveKeys} className="mt-5 grid gap-4 md:grid-cols-2">
        <label className="text-xs font-semibold text-zinc-300">
          Paste Groq API keys
          <textarea
            rows={4}
            value={groqInput}
            onChange={(e) => setGroqInput(e.target.value)}
            placeholder={'gsk_...\ngsk_...'}
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs font-normal text-white outline-none focus:border-violet-500"
          />
          <span className="mt-1 block font-normal text-zinc-500">One per line or comma-separated. From console.groq.com/keys.</span>
        </label>

        <label className="text-xs font-semibold text-zinc-300">
          Paste OpenRouter API keys
          <textarea
            rows={4}
            value={openrouterInput}
            onChange={(e) => setOpenrouterInput(e.target.value)}
            placeholder={'sk-or-v1-...\nsk-or-v1-...'}
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs font-normal text-white outline-none focus:border-violet-500"
          />
          <span className="mt-1 block font-normal text-zinc-500">One per line or comma-separated. From openrouter.ai/keys.</span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={replaceMode}
              onChange={(e) => setReplaceMode(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 accent-violet-600"
            />
            Replace existing saved keys instead of adding to them
          </label>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50 cursor-pointer"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {replaceMode ? 'Replace saved keys' : 'Save keys'}
          </button>
        </div>
      </form>
    </section>
  );
}
