'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

export interface SenderAddress { email: string; name: string; primary: boolean; verified: boolean; gmailDefault: boolean }
export interface SenderInfo {
  addresses: SenderAddress[];
  choice: { fromEmail: string; replyTo: string; chosen: boolean };
  primary: string;
  current: string;
  currentOk: boolean;
}

const GMAIL_ACCOUNTS = 'https://mail.google.com/mail/u/0/#settings/accounts';

export function useSenderInfo(token?: string) {
  const [info, setInfo] = useState<SenderInfo | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async (refresh = false) => {
    if (!token) return;
    setLoading(true);
    try {
      setInfo(await api<SenderInfo>(`/api/sender${refresh ? '?refresh=1' : ''}`, token));
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api<SenderInfo>('/api/sender', token)
      .then((data) => { if (!cancelled) { setInfo(data); setError(''); } })
      .catch((err: Error) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [token]);

  return { info, error, loading, reload: load, setInfo };
}

/**
 * Pick the address lead emails come from: the Gmail account itself or one of
 * its confirmed "Send mail as" addresses. Used in Settings and right after sign-in.
 */
export function SenderPicker({ compact = false, onSaved }: { compact?: boolean; onSaved?: () => void }) {
  const { session } = useAuthStore();
  const token = session?.access_token;
  const { info, error, loading, reload } = useSenderInfo(token);
  const [from, setFrom] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const fromValue = from ?? info?.current ?? '';
  const replyValue = replyTo ?? info?.choice.replyTo ?? '';
  const verified = info?.addresses.filter((a) => a.verified) ?? [];
  const unconfirmed = info?.addresses.filter((a) => !a.verified) ?? [];
  const isPrimary = !!info && fromValue === info.primary;

  const save = async () => {
    if (!info) return;
    setSaving(true);
    setMessage(null);
    try {
      await api('/api/sender', token, { method: 'PUT', body: JSON.stringify({ fromEmail: fromValue === info.primary ? '' : fromValue, replyTo: replyValue }) });
      setMessage({ ok: true, text: `Emails to leads will now come from ${fromValue}.` });
      await reload();
      setFrom(null);
      setReplyTo(null);
      onSaved?.();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const select = 'mt-1 w-full rounded-[5px] border border-[#C5CAD3] bg-[#fff] px-3 py-2.5 text-[14.5px] text-[#1B1F27] outline-none focus:border-[#23408F]';

  return (
    <div>
      {!compact && (
        <>
          <h2 className="text-[17px] font-semibold">Send emails from</h2>
          <p className="mt-1 max-w-[68ch] text-[14px] text-[#5E6573]">
            Pick the address your leads see. It can be your Gmail itself or any address you added in Gmail under <em>Send mail as</em>, such as an address on your own domain.
          </p>
        </>
      )}

      {error && !info && (
        <p role="alert" className="mt-4 flex gap-2 rounded-[5px] border border-[#F3D2D4] bg-[#FBE9EA] px-3 py-2.5 text-[14px] text-[#871A22]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>
      )}
      {!info && !error && <div className="flex py-6"><Loader2 className="h-5 w-5 animate-spin text-[#23408F]" /></div>}

      {info && (
        <>
          {!info.currentOk && (
            <p role="alert" className="mt-4 flex gap-2 rounded-[5px] border border-[#F3D2D4] bg-[#FBE9EA] px-3 py-2.5 text-[14px] text-[#871A22]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {info.choice.fromEmail} is no longer confirmed in your Gmail, so sending is paused. Choose another address below, or set it up again in Gmail.
            </p>
          )}

          <div className={`mt-4 grid gap-4 ${compact ? '' : 'sm:grid-cols-2'}`}>
            <label className="block">
              <span className="text-[13px] font-semibold">From address</span>
              <select value={fromValue} onChange={(e) => setFrom(e.target.value)} className={select}>
                {verified.map((a) => (
                  <option key={a.email} value={a.email}>{a.name ? `${a.name} <${a.email}>` : a.email}{a.primary ? ' (your Gmail)' : ''}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[13px] font-semibold">Replies go to</span>
              <select value={replyValue} onChange={(e) => setReplyTo(e.target.value)} className={select}>
                <option value="">The From address</option>
                {verified.filter((a) => a.email !== fromValue).map((a) => (
                  <option key={a.email} value={a.email}>{a.email}{a.primary ? ' (your Gmail)' : ''}</option>
                ))}
              </select>
            </label>
          </div>

          {!isPrimary && (
            <p className="mt-3 rounded-[5px] border-l-4 border-[#A0600A] bg-[#FAF0DF] px-3 py-2.5 text-[13.5px] leading-relaxed text-[#6F4206]">
              The app notices replies only when they arrive in this Gmail inbox. If mail to {fromValue} doesn&rsquo;t reach this inbox, set <em>Replies go to</em> to your Gmail, or forward that address to it.
            </p>
          )}

          {unconfirmed.length > 0 && (
            <p className="mt-3 text-[13px] text-[#5E6573]">
              Not confirmed yet, so not shown above: {unconfirmed.map((a) => a.email).join(', ')}. Open the confirmation email Google sent to each one, then refresh.
            </p>
          )}

          {message && (
            <p role={message.ok ? 'status' : 'alert'} className={`mt-3 flex gap-2 rounded-[5px] border px-3 py-2 text-[14px] ${message.ok ? 'border-[#CFE6D8] bg-[#E5F2EA] text-[#175937]' : 'border-[#F3D2D4] bg-[#FBE9EA] text-[#871A22]'}`}>
              {message.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}{message.text}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={save} disabled={saving} className="desk-btn">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Use this address
            </button>
            <button type="button" onClick={() => reload(true)} disabled={loading} className="desk-btn-quiet" title="Read the list from Gmail again">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh list
            </button>
            <a href={GMAIL_ACCOUNTS} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-2 text-[13.5px] text-[#23408F] underline underline-offset-2">
              Add an address in Gmail <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </>
      )}
    </div>
  );
}

/** Shown once after sign-in until the person picks a From address. */
export function SenderPrompt({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="sender-prompt-title">
      <div className="absolute inset-0 bg-[#1B1F27]/45" />
      <div className="relative w-full max-w-[520px] rounded-t-[8px] border border-[#DDE0E6] bg-[#fff] sm:mx-4 sm:rounded-[8px]" style={{ boxShadow: '0 24px 60px -20px rgba(27,31,39,.35)' }}>
        <div className="airmail rounded-t-[8px]" aria-hidden="true" />
        <div className="px-6 py-5">
          <h3 id="sender-prompt-title" className="text-[19px] font-semibold">Which address should your emails come from?</h3>
          <p className="mt-1 text-[14px] text-[#5E6573]">
            These are the addresses your Gmail can send from. You can change this any time in Settings.
          </p>
          <SenderPicker compact onSaved={onClose} />
          <button type="button" onClick={onClose} className="mt-3 text-[13.5px] text-[#5E6573] underline underline-offset-2 hover:text-[#1B1F27]">Decide later</button>
        </div>
      </div>
    </div>
  );
}
