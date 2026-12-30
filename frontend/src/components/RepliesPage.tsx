'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, Clock, Loader2, Send, Sparkles, Trash2, Undo2, XCircle } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';
import { socket } from '../lib/socket';

export interface Reply {
  id: string;
  campaign_id: string;
  lead_email: string;
  business_name: string | null;
  their_message: string | null;
  subject: string | null;
  intent: string | null;
  draft: string;
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';
  place: string | null;
  send_at: string | null;
  send_at_text?: string;
  sent_at: string | null;
  error: string | null;
  created_at: string;
}

type Filter = 'open' | 'scheduled' | 'sent';

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

/** Replies from leads: the AI writes an answer, you check it, and it goes out in their working hours. */
export function RepliesPage({ onCount }: { onCount?: (open: number) => void }) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [replies, setReplies] = useState<Reply[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const data = await api<{ replies: Reply[] }>('/api/replies', token);
      setReplies(data.replies);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [token]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const refresh = () => void load();
    socket.on('reply:draft', refresh);
    socket.on('reply:sent', refresh);
    socket.on('reply:failed', refresh);
    socket.on('lead:replied', refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      window.clearTimeout(first);
      socket.off('reply:draft', refresh);
      socket.off('reply:sent', refresh);
      socket.off('reply:failed', refresh);
      socket.off('lead:replied', refresh);
      window.clearInterval(timer);
    };
  }, [load]);

  const groups = useMemo(() => {
    const list = replies || [];
    return {
      open: list.filter((r) => r.status === 'draft' || r.status === 'failed'),
      scheduled: list.filter((r) => r.status === 'scheduled' || r.status === 'sending'),
      sent: list.filter((r) => r.status === 'sent'),
    };
  }, [replies]);

  useEffect(() => {
    onCount?.(groups.open.length);
  }, [groups.open.length, onCount]);

  const replace = (next: Reply) => setReplies((list) => (list || []).map((r) => (r.id === next.id ? { ...r, ...next } : r)));
  const remove = (id: string) => setReplies((list) => (list || []).filter((r) => r.id !== id));

  const shown = groups[filter];
  const tabs: [Filter, string, number][] = [
    ['open', 'Need a reply', groups.open.length],
    ['scheduled', 'Scheduled', groups.scheduled.length],
    ['sent', 'Sent', groups.sent.length],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Replies">
        {tabs.map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`rounded-full px-3.5 py-1.5 text-[14px] ${filter === key ? 'bg-[#23408F] font-semibold text-[#fff]' : 'border border-[#C5CAD3] bg-[#fff] text-[#1B1F27] hover:border-[#23408F]'}`}
          >
            {label} <span className={filter === key ? 'opacity-80' : 'text-[#5E6573]'}>{count}</span>
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-[6px] border border-[#F0C4C7] bg-[#FDF2F2] px-4 py-3 text-[14px] text-[#871A22]">{error}</p>}

      {!replies ? (
        <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-[#23408F]" />
      ) : shown.length === 0 ? (
        <div className="desk-panel px-6 py-10 text-center">
          <p className="text-[15px] font-semibold">
            {filter === 'open' ? 'No replies waiting for you.' : filter === 'scheduled' ? 'Nothing scheduled.' : 'No replies sent yet.'}
          </p>
          <p className="mx-auto mt-1 max-w-[52ch] text-[14px] text-[#5E6573]">
            {filter === 'open'
              ? 'When a lead writes back with a question, it shows here with an answer written by the AI. Meeting requests get your booking link straight away.'
              : filter === 'scheduled'
                ? 'Replies you schedule wait here until the lead’s working hours.'
                : 'Replies you send show here.'}
          </p>
        </div>
      ) : (
        shown.map((reply) => <ReplyCard key={reply.id} reply={reply} token={token} onChange={replace} onRemove={remove} />)
      )}
    </div>
  );
}

function ReplyCard({ reply, token, onChange, onRemove }: { reply: Reply; token?: string; onChange: (r: Reply) => void; onRemove: (id: string) => void }) {
  const [text, setText] = useState(reply.draft);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'write' | 'save' | 'best' | 'now' | 'undo' | 'dismiss'>('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const editable = reply.status === 'draft' || reply.status === 'failed';
  const changed = text.trim() !== reply.draft.trim();

  useEffect(() => {
    const timer = window.setTimeout(() => setText(reply.draft), 0);
    return () => window.clearTimeout(timer);
  }, [reply.draft]);

  const run = async (kind: typeof busy, work: () => Promise<Reply | null>, done?: string) => {
    setBusy(kind);
    setNotice(null);
    try {
      const next = await work();
      if (next) onChange(next);
      if (done) setNotice({ ok: true, text: done });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setBusy('');
  };

  // Unsaved edits are saved first, so what is sent is what you see.
  const saveIfChanged = async () => {
    if (!changed) return;
    const saved = await api<Reply>(`/api/replies/${reply.id}`, token, { method: 'PUT', body: JSON.stringify({ draft: text }) });
    onChange(saved);
  };

  const schedule = (mode: 'best' | 'now') =>
    run(mode, async () => {
      await saveIfChanged();
      return api<Reply>(`/api/replies/${reply.id}/schedule`, token, { method: 'POST', body: JSON.stringify({ when: mode }) });
    });

  return (
    <article className="desk-panel overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E4E6EB] px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold">{reply.business_name || reply.lead_email}</h3>
          <p className="truncate text-[13px] text-[#5E6573]">
            {reply.lead_email}
            {reply.place ? ` · ${reply.place}` : ''} · wrote {when(reply.created_at)}
          </p>
        </div>
        {reply.status === 'scheduled' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8EDF8] px-2.5 py-1 text-[12.5px] font-semibold text-[#1B3272]">
            <Clock className="h-3.5 w-3.5" /> Goes out {reply.send_at_text || when(reply.send_at)}
          </span>
        )}
        {reply.status === 'sending' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8EDF8] px-2.5 py-1 text-[12.5px] font-semibold text-[#1B3272]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Sending
          </span>
        )}
        {reply.status === 'sent' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF7F1] px-2.5 py-1 text-[12.5px] font-semibold text-[#1D6B3A]">
            <Check className="h-3.5 w-3.5" /> Sent {when(reply.sent_at)}
          </span>
        )}
        {reply.status === 'failed' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF2F2] px-2.5 py-1 text-[12.5px] font-semibold text-[#871A22]">
            <XCircle className="h-3.5 w-3.5" /> Not sent
          </span>
        )}
      </header>

      <div className="px-5 py-4">
        <p className="text-[12.5px] font-semibold text-[#5E6573]">They wrote{reply.subject ? `, “${reply.subject}”` : ''}</p>
        <blockquote className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap border-l-[3px] border-[#C9D4EE] pl-3 text-[14px] text-[#1B1F27]">
          {reply.their_message || '(no text)'}
        </blockquote>

        {reply.status === 'failed' && reply.error && <p className="mt-3 text-[13px] text-[#871A22]">{reply.error}</p>}

        <label className="mt-4 block">
          <span className="text-[12.5px] font-semibold text-[#5E6573]">Your reply</span>
          <textarea
            rows={Math.min(14, Math.max(6, Math.ceil(text.length / 90) + text.split("\n").length))}
            value={text}
            onChange={(e) => setText(e.target.value)}
            readOnly={!editable}
            placeholder="Press Write with AI, or type your reply."
            className="mt-1 w-full rounded-[6px] border border-[#C5CAD3] bg-[#fff] px-3 py-2.5 text-[14px] leading-relaxed outline-none focus:border-[#23408F] read-only:bg-[#F7F8FA]"
          />
          <span className="text-[12px] text-[#5E6573]">Your signature is added when it is sent. It goes in the same email thread.</span>
        </label>

        {editable && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note for the AI, like “shorter” or “mention we build booking apps”"
              className="min-w-[14rem] flex-1 rounded-[6px] border border-[#C5CAD3] px-3 py-2 text-[13.5px] outline-none focus:border-[#23408F]"
            />
            <button
              type="button"
              disabled={!!busy}
              className="desk-btn-quiet"
              onClick={() =>
                run('write', async () => {
                  await saveIfChanged();
                  const next = await api<Reply>(`/api/replies/${reply.id}/write`, token, { method: 'POST', body: JSON.stringify({ instruction: note }) });
                  setNote('');
                  return next;
                })
              }
            >
              {busy === 'write' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {reply.draft ? 'Rewrite with AI' : 'Write with AI'}
            </button>
          </div>
        )}

        {notice && (
          <p role={notice.ok ? 'status' : 'alert'} className={`mt-3 text-[13.5px] ${notice.ok ? 'text-[#1D6B3A]' : 'text-[#871A22]'}`}>
            {notice.text}
          </p>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-[#E4E6EB] bg-[#FAFBFC] px-5 py-3">
        {editable && (
          <>
            <button type="button" disabled={!!busy || !text.trim()} className="desk-btn" onClick={() => schedule('best')} title="Sends in the lead’s next working hours, their time. Right away if they are working now.">
              {busy === 'best' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />} Send at the right time
            </button>
            <button type="button" disabled={!!busy || !text.trim()} className="desk-btn-quiet" onClick={() => schedule('now')}>
              {busy === 'now' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send now
            </button>
            {changed && (
              <button
                type="button"
                disabled={!!busy}
                className="desk-btn-quiet"
                onClick={() => run('save', () => api<Reply>(`/api/replies/${reply.id}`, token, { method: 'PUT', body: JSON.stringify({ draft: text }) }), 'Saved.')}
              >
                {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </button>
            )}
            <button
              type="button"
              disabled={!!busy}
              className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-[#5E6573] hover:text-[#871A22]"
              onClick={() =>
                run('dismiss', async () => {
                  await api(`/api/replies/${reply.id}/dismiss`, token, { method: 'POST' });
                  onRemove(reply.id);
                  return null;
                })
              }
              title="Removes it from this list. Nothing is sent."
            >
              <Trash2 className="h-3.5 w-3.5" /> No reply needed
            </button>
          </>
        )}
        {reply.status === 'scheduled' && (
          <button type="button" disabled={!!busy} className="desk-btn-quiet" onClick={() => run('undo', () => api<Reply>(`/api/replies/${reply.id}/unschedule`, token, { method: 'POST' }), 'Moved back to Need a reply.')}>
            {busy === 'undo' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Cancel and edit
          </button>
        )}
      </footer>
    </article>
  );
}
