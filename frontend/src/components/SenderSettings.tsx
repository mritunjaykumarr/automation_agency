'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

export interface SenderAddress { email: string; name: string; primary: boolean; verified: boolean; gmailDefault: boolean }
export interface SenderInfo {
  addresses: SenderAddress[];
  choice: { fromEmail: string; replyTo: string; chosen: boolean };
  primary: string;
  current: string;
  currentOk: boolean;
  counts?: Record<string, { sent: number; warmup: number; lastSentAt: string | null }>;
}

type Counts = NonNullable<SenderInfo['counts']>;

function usageText(c?: Counts[string]): string {
  if (!c || (c.sent === 0 && c.warmup === 0)) return 'Not used yet';
  const parts = [`${c.sent} to leads`];
  if (c.warmup) parts.push(`${c.warmup} warm-up`);
  if (c.lastSentAt) parts.push(`last ${new Date(c.lastSentAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`);
  return parts.join(', ');
}

/** Small circle with how many emails went out from an address. */
function CountDot({ c }: { c?: Counts[string] }) {
  const total = (c?.sent || 0) + (c?.warmup || 0);
  return (
    <span
      className={`inline-flex h-[26px] min-w-[30px] shrink-0 items-center justify-center rounded-full px-1.5 text-[12px] font-semibold ${total ? 'bg-[#23408F] text-[#fff]' : 'border border-[#C5CAD3] bg-[#fff] text-[#848B98]'}`}
      aria-hidden="true"
    >
      {total > 999 ? '999+' : total}
    </span>
  );
}

/** A From-address picker that shows how often each address has been used. */
function AddressPicker({ addresses, counts, value, onChange }: { addresses: SenderAddress[]; counts: Counts; value: string; onChange: (email: string) => void }) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const selected = addresses.find((a) => a.email === value) ?? addresses[0];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    list.current?.focus();
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const show = () => { setFocus(Math.max(0, addresses.findIndex((a) => a.email === value))); setOpen(true); };
  const choose = (i: number) => { const a = addresses[i]; if (a) onChange(a.email); setOpen(false); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setFocus((f) => Math.min(addresses.length - 1, f + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setFocus((f) => Math.max(0, f - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setFocus(0); }
    else if (e.key === 'End') { e.preventDefault(); setFocus(addresses.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(focus); }
    else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false);
  };
  const label = (a: SenderAddress) => (a.name ? `${a.name} <${a.email}>` : a.email);

  return (
    <div ref={root} className="relative mt-1">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`From address: ${selected ? label(selected) : 'none'}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); } }}
        className="flex w-full items-center gap-3 rounded-[5px] border border-[#C5CAD3] bg-[#fff] px-3 py-2 text-left text-[14.5px] text-[#1B1F27] outline-none focus:border-[#23408F]"
      >
        <CountDot c={selected ? counts[selected.email] : undefined} />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{selected ? label(selected) : 'Choose an address'}{selected?.primary ? ' (your Gmail)' : ''}</span>
          <span className="block text-[12.5px] text-[#5E6573]">{usageText(selected ? counts[selected.email] : undefined)}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-[#5E6573] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul
          ref={list}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={`from-opt-${focus}`}
          onKeyDown={onKey}
          className="absolute left-0 right-0 z-30 mt-1 max-h-[380px] overflow-y-auto rounded-[6px] border border-[#C5CAD3] bg-[#fff] py-1 outline-none"
          style={{ boxShadow: '0 16px 36px -16px rgba(27,31,39,.35)' }}
        >
          {addresses.map((a, i) => (
            <li
              key={a.email}
              id={`from-opt-${i}`}
              role="option"
              aria-selected={a.email === value}
              onMouseEnter={() => setFocus(i)}
              onMouseDown={(e) => { e.preventDefault(); choose(i); }}
              className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${i === focus ? 'bg-[#E8EDF8]' : ''}`}
            >
              <CountDot c={counts[a.email]} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] text-[#1B1F27]">{label(a)}{a.primary ? ' (your Gmail)' : ''}</span>
                <span className="block text-[12.5px] text-[#5E6573]">{usageText(counts[a.email])}</span>
              </span>
              {a.email === value && <Check className="h-4 w-4 shrink-0 text-[#23408F]" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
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

          <div className={`mt-4 grid grid-cols-1 gap-4 [&>*]:min-w-0 ${compact ? "" : "sm:grid-cols-2"}`}>
            <div className="block">
              <span className="text-[13px] font-semibold">From address</span>
              <AddressPicker addresses={verified} counts={info.counts ?? {}} value={fromValue} onChange={setFrom} />
            </div>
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

          <p className="mt-3 text-[13px] text-[#5E6573]">
            The number in each circle is how many emails the app has sent from that address, to leads and for warm-up.
          </p>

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
