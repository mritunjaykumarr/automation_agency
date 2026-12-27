'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, Loader2, Power, Send } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

interface Day { date: string; sent: number; inbox: number; spam: number; missing: number; replied: number }
interface Recent { sent_at: string; to: string; subject: string; status: 'sent' | 'inbox' | 'spam' | 'missing' | 'failed'; rescued: boolean; replied: boolean }
interface WarmupInfo {
  settings: { enabled: boolean; startedAt: string | null; maxPerDay: number; replyRate: number };
  address: string;
  addressProblem: string;
  group: { members: number; others: number; ready: boolean };
  today: { sent: number; target: number; day: number };
  days: Day[];
  recent: Recent[];
}

const RESULT: Record<Recent['status'], { text: string; dot: string }> = {
  sent: { text: 'Waiting to be checked', dot: '#848B98' },
  inbox: { text: 'Inbox', dot: '#1D6E44' },
  spam: { text: 'Spam, moved to inbox', dot: '#B42330' },
  missing: { text: 'Never arrived', dot: '#A0600A' },
  failed: { text: 'Failed', dot: '#A0600A' },
};

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function WarmupTab() {
  const { session } = useAuthStore();
  const token = session?.access_token;
  const [info, setInfo] = useState<WarmupInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await api<WarmupInfo>('/api/warmup', token));
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api<WarmupInfo>('/api/warmup', token)
      .then((data) => { if (!cancelled) setInfo(data); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); });
    const id = window.setInterval(() => { void load(); }, 60_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [token, load]);

  const save = async (patch: Partial<WarmupInfo['settings']>, label: string, done?: string) => {
    setBusy(label);
    setNotice(null);
    try {
      await api('/api/warmup', token, { method: 'PUT', body: JSON.stringify(patch) });
      await load();
      if (done) setNotice({ ok: true, text: done });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const sendNow = async () => {
    setBusy('send');
    setNotice(null);
    try {
      await api('/api/warmup/send-now', token, { method: 'POST' });
      await load();
      setNotice({ ok: true, text: 'Sent. The other account checks where it landed within about 5 minutes.' });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  if (!info) {
    return (
      <section className="desk-panel p-6">
        {error ? (
          <p role="alert" className="flex gap-2 text-[14px] text-[#871A22]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>
        ) : (
          <Loader2 className="h-5 w-5 animate-spin text-[#23408F]" />
        )}
      </section>
    );
  }

  const { settings, group, today } = info;
  const day = today.day;
  const week = info.days.slice(0, 7);
  const checked = week.reduce((n, d) => n + d.inbox + d.spam + d.missing, 0);
  const inbox = week.reduce((n, d) => n + d.inbox, 0);
  const rate = checked ? Math.round((inbox / checked) * 100) : null;
  const select = 'mt-1 w-full rounded-[5px] border border-[#C5CAD3] bg-[#fff] px-3 py-2 text-[14px] text-[#1B1F27] outline-none focus:border-[#23408F]';

  return (
    <>
      <section className="desk-panel">
        <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
          <div className="min-w-0 max-w-[62ch]">
            <h2 className="text-[18px] font-semibold">
              {settings.enabled ? `Warming up ${info.address || 'your address'}` : 'Warm-up is off'}
            </h2>
            <p className="mt-1 text-[14px] text-[#5E6573]">
              {settings.enabled
                ? `Day ${day}. ${today.sent} of ${today.target} warm-up emails sent in the last 24 hours. The number grows by one a day up to ${settings.maxPerDay}.`
                : 'Switch it on to send a few everyday emails a day between the accounts in this app, so Gmail learns to trust your address.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {settings.enabled && (
              <button type="button" onClick={sendNow} disabled={busy !== null || !group.ready} className="desk-btn-quiet" title="Send one warm-up email now to check it works">
                {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send one now
              </button>
            )}
            <button
              type="button"
              onClick={() => save({ enabled: !settings.enabled }, 'toggle', settings.enabled ? 'Warm-up switched off.' : 'Warm-up switched on. The first emails go out within the next hour.')}
              disabled={busy !== null || (!settings.enabled && !!info.addressProblem)}
              className={settings.enabled ? 'desk-btn-quiet' : 'desk-btn'}
            >
              {busy === 'toggle' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />} {settings.enabled ? 'Switch off' : 'Switch on'}
            </button>
          </div>
        </div>

        {(info.addressProblem || (settings.enabled && group.others === 0) || notice) && (
          <div className="space-y-2 px-5 pb-5 sm:px-6">
            {info.addressProblem && (
              <p role="alert" className="flex gap-2 rounded-[5px] border border-[#F3D2D4] bg-[#FBE9EA] px-3 py-2.5 text-[14px] text-[#871A22]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{info.addressProblem}</p>
            )}
            {settings.enabled && group.others === 0 && (
              <p className="rounded-[5px] border-l-4 border-[#A0600A] bg-[#FAF0DF] px-3 py-2.5 text-[14px] text-[#6F4206]">
                Waiting for a partner. Warm-up needs at least one other account in this app with warm-up switched on. Sign in with another of your Google accounts (or ask a teammate), open Warm-up and switch it on.
              </p>
            )}
            {notice && (
              <p role={notice.ok ? 'status' : 'alert'} className={`rounded-[5px] border px-3 py-2 text-[14px] ${notice.ok ? 'border-[#CFE6D8] bg-[#E5F2EA] text-[#175937]' : 'border-[#F3D2D4] bg-[#FBE9EA] text-[#871A22]'}`}>{notice.text}</p>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 border-t border-[#DDE0E6] sm:grid-cols-4">
          {[
            ['Accounts in the group', group.members],
            ['Sent today', `${today.sent} of ${today.target}`],
            ['Landed in inbox, 7 days', rate === null ? 'No results yet' : `${rate}%`],
            ['Rescued from spam, 7 days', week.reduce((n, d) => n + d.spam, 0)],
          ].map(([label, value], i) => (
            <div key={label as string} className={`px-5 py-4 sm:px-6 ${i % 2 ? 'border-l border-[#DDE0E6]' : ''} ${i >= 2 ? 'border-t border-[#DDE0E6] sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l' : ''}`}>
              <dt className="text-[13px] text-[#5E6573]">{label}</dt>
              <dd className={`mt-0.5 font-semibold leading-tight ${typeof value === 'string' && value.length > 8 ? 'text-[16px]' : 'text-[26px]'}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="desk-panel p-5 sm:p-6">
        <h2 className="text-[17px] font-semibold">Warm-up settings</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-[13px] font-semibold">Most warm-up emails a day</span>
            <select value={settings.maxPerDay} onChange={(e) => save({ maxPerDay: Number(e.target.value) }, 'max', 'Saved.')} className={select} disabled={busy !== null}>
              {[5, 8, 10, 12, 15, 20, 25, 30, 40].map((n) => <option key={n} value={n}>{n} a day</option>)}
            </select>
            <span className="mt-1 block text-[12.5px] text-[#5E6573]">Starts at 3 and grows by one a day until it reaches this. With only a few accounts, 10 to 15 is plenty.</span>
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold">How many get a reply</span>
            <select value={settings.replyRate} onChange={(e) => save({ replyRate: Number(e.target.value) }, 'reply', 'Saved.')} className={select} disabled={busy !== null}>
              <option value={0.3}>About 3 in 10</option>
              <option value={0.5}>About half</option>
              <option value={0.7}>About 7 in 10</option>
            </select>
            <span className="mt-1 block text-[12.5px] text-[#5E6573]">Replies are the strongest sign of a real conversation. They arrive 15 minutes to 2 hours later, in the same thread.</span>
          </label>
        </div>
        <p className="mt-4 text-[13.5px] text-[#5E6573]">
          The address being warmed up is your From address in Settings{info.address ? `: ${info.address}` : ''}. Warm-up emails don&rsquo;t count towards your daily cold-email limit.
        </p>
      </section>

      <section className="desk-panel overflow-hidden">
        <div className="px-5 pt-5 sm:px-6">
          <h2 className="text-[17px] font-semibold">Where your warm-up emails landed</h2>
          <p className="mt-0.5 text-[13.5px] text-[#5E6573]">This doubles as a daily inbox test for your address. Aim for most emails landing in the inbox before you raise your cold-email limit.</p>
        </div>
        <div className="relative mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-[14px]">
            <thead className="text-[13px] text-[#5E6573]">
              <tr className="border-b border-[#DDE0E6]">
                {['Day', 'Sent', 'Inbox', 'Spam', 'Never arrived', 'Replied'].map((h) => <th key={h} className="px-5 py-2.5 font-medium sm:px-6">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {info.days.filter((d) => d.sent > 0).length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-10 text-center text-[#5E6573]">Results appear here once warm-up emails start going out.</td></tr>
              ) : info.days.filter((d) => d.sent > 0).map((d) => (
                <tr key={d.date} className="border-b border-[#EDEFF2] last:border-0">
                  <td className="px-5 py-2.5 sm:px-6">{fmtDay(d.date)}</td>
                  <td className="px-5 py-2.5 sm:px-6">{d.sent}</td>
                  <td className="px-5 py-2.5 text-[#175937] sm:px-6">{d.inbox}</td>
                  <td className={`px-5 py-2.5 sm:px-6 ${d.spam ? 'font-semibold text-[#A61E2B]' : ''}`}>{d.spam}</td>
                  <td className="px-5 py-2.5 sm:px-6">{d.missing}</td>
                  <td className="px-5 py-2.5 sm:px-6">{d.replied}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {info.recent.length > 0 && (
        <section className="desk-panel overflow-hidden">
          <h2 className="px-5 pt-5 text-[17px] font-semibold sm:px-6">Latest warm-up emails</h2>
          <ul className="mt-3">
            {info.recent.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[#EDEFF2] px-5 py-2.5 text-[14px] sm:px-6">
                <span className="min-w-0">
                  <span className="font-medium">{r.subject}</span>
                  <span className="text-[#5E6573]"> to {r.to}, {fmtTime(r.sent_at)}</span>
                </span>
                <span className="flex items-center gap-1.5 text-[13px]">
                  <span className="h-2 w-2 rounded-full" style={{ background: RESULT[r.status].dot }} />
                  {RESULT[r.status].text}{r.replied ? ', replied' : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="desk-panel group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-[15px] font-semibold hover:bg-[#F7F8FA] sm:px-6">
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /> How warm-up works
        </summary>
        <div className="handbook-prose border-t border-[#DDE0E6] px-5 py-4 !text-[14.5px] sm:px-6">
          <ol>
            <li>Every account in this app that switches warm-up on joins one group.</li>
            <li>Through the day, each account sends a few short, everyday emails (catching up, a quick question, thanks) to the others, from its chosen From address. No links, no sales words.</li>
            <li>Every 5 minutes, each receiving Gmail looks for those exact emails and nothing else. If one landed in spam, it is moved to the inbox. Each is marked read, some are marked important, and promotions are moved to the main inbox.</li>
            <li>About half get a short reply in the same thread, 15 minutes to 2 hours later. The sender&rsquo;s Gmail rescues and reads that reply too.</li>
            <li>Gmail sees your address sending normal mail that people open, keep and reply to, and starts trusting it. The table above shows where each email landed.</li>
          </ol>
          <p><strong>Keep in mind:</strong> a small group of accounts helps most with Gmail. Adding Outlook or Yahoo accounts, and real replies from real people, helps more. Warm-up can&rsquo;t fix missing SPF, DKIM or DMARC records.</p>
        </div>
      </details>
    </>
  );
}
