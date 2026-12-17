'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, Loader2, RefreshCw } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';
import type { Campaign } from './CollectedData';

interface Group { name: string; total: number; email: number }
interface Stats { days: Array<{ date: string; total: number }>; keywords: Group[]; countries: Group[] }
interface Counts { total: number; email: number; phone: number; noWebsite: number }

const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%');
const sum = (campaigns: Campaign[], key: 'emails_generated' | 'emails_sent' | 'replies_received' | 'meetings_scheduled' | 'valid_emails') =>
  campaigns.reduce((total, campaign) => total + (campaign[key] || 0), 0);
const shortDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Bars({ title, groups }: { title: string; groups: Group[] }) {
  const max = Math.max(1, ...groups.map((group) => group.total));
  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-5">
      <h3 className="text-sm font-bold text-white">{title}</h3>
      <ul className="mt-4 space-y-3">
        {groups.map((group) => (
          <li key={group.name} title={`${group.name}: ${group.total} leads, ${group.email} with email`}>
            <div className="mb-1 flex justify-between gap-3 text-xs">
              <span className="truncate text-zinc-200">{group.name}</span>
              <span className="shrink-0 tabular-nums text-zinc-400">{group.total} leads, {percent(group.email, group.total)} with email</span>
            </div>
            <div className="h-2"><div className="h-full rounded-r bg-violet-500" style={{ width: `${(group.total / max) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Analytics({ onStart }: { onStart: () => void }) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [stats, setStats] = useState<Stats | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!token) return;
    const timeZone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
    // Separate requests: leads are still shown when Google Sheets does not answer.
    const [leadStats, leadCounts, sheets] = await Promise.allSettled([
      api<Stats>(`/api/leads/stats?timeZone=${timeZone}`, token),
      api<{ counts: Counts }>('/api/leads?limit=1', token),
      api<Campaign[]>('/api/campaigns', token),
    ]);
    if (leadStats.status === 'fulfilled') setStats(leadStats.value);
    if (leadCounts.status === 'fulfilled') setCounts(leadCounts.value.counts);
    if (sheets.status === 'fulfilled') setCampaigns(sheets.value);
    setErrors([...new Set([leadStats, leadCounts, sheets].flatMap((r) => (r.status === 'rejected' ? [(r.reason as Error).message] : [])))]);
    setLoading(false);
  }, [token]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (loading) {
    return <div className="p-16 text-center text-sm text-zinc-400"><Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-violet-400" />Loading analytics</div>;
  }

  const sent = campaigns ? sum(campaigns, 'emails_sent') : null;
  const replies = campaigns ? sum(campaigns, 'replies_received') : null;
  const tiles = [
    { label: 'Leads', value: counts?.total, note: counts && `${counts.phone} with phone` },
    { label: 'With email', value: counts?.email, note: counts && `${percent(counts.email, counts.total)} of leads` },
    { label: 'Emails ready', value: campaigns && sum(campaigns, 'emails_generated'), note: 'approved by the quality check' },
    { label: 'Emails sent', value: sent, note: 'first emails' },
    { label: 'Replies', value: replies, note: sent !== null && replies !== null && `${percent(replies, sent)} of emails sent` },
    { label: 'Meetings', value: campaigns && sum(campaigns, 'meetings_scheduled'), note: 'booked in Calendly' },
  ];
  const maxDay = Math.max(1, ...(stats?.days.map((day) => day.total) || []));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-bold text-white"><BarChart3 className="h-5 w-5 text-violet-300" /> Analytics</h2>
        <button type="button" onClick={() => { setLoading(true); void load(); }} aria-label="Refresh analytics" className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2 text-zinc-300 hover:text-white cursor-pointer"><RefreshCw className="h-4 w-4" /></button>
      </div>

      {errors.map((error) => (
        <p key={error} role="alert" className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"><AlertTriangle className="h-4 w-4 shrink-0" />{error}</p>
      ))}

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-4">
            <dt className="text-xs text-zinc-400">{tile.label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{tile.value ?? 'No data'}</dd>
            {tile.value != null && tile.note && <dd className="mt-1 text-[11px] text-zinc-500">{tile.note}</dd>}
          </div>
        ))}
      </dl>

      {counts?.total === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-12 text-center text-sm text-zinc-400">
          <p className="mb-4">There are no saved leads to chart yet. Find new ones, or import your older sheets in My Leads.</p>
          <button type="button" onClick={onStart} className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-500 cursor-pointer">Find leads</button>
        </div>
      ) : stats && (
        <>
          <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-5">
            <h3 className="text-sm font-bold text-white">New leads per day, last 14 days</h3>
            <ol className="mt-5 flex h-44 items-end gap-0.5 border-b border-zinc-700 sm:gap-2">
              {stats.days.map((day) => (
                <li key={day.date} title={`${shortDate(day.date)}: ${day.total} leads`} className="group flex h-full flex-1 flex-col items-center justify-end hover:bg-zinc-800/30">
                  {day.total > 0 && <span className="mb-1 text-[11px] tabular-nums text-zinc-300">{day.total}</span>}
                  <div className="w-full max-w-9 rounded-t bg-violet-500 group-hover:bg-violet-400" style={{ height: `${(day.total / maxDay) * 85}%` }} />
                </li>
              ))}
            </ol>
            <div className="mt-2 flex gap-0.5 text-center text-[10px] text-zinc-500 sm:gap-2" aria-hidden="true">
              {stats.days.map((day, index) => <span key={day.date} className="flex-1 whitespace-nowrap">{index % 3 === 1 ? shortDate(day.date) : ''}</span>)}
            </div>
          </section>
          <div className="grid gap-5 lg:grid-cols-2">
            <Bars title="Leads by business type" groups={stats.keywords} />
            <Bars title="Leads by country" groups={stats.countries} />
          </div>
        </>
      )}

      {campaigns && campaigns.length > 0 && (
        <section className="overflow-x-auto rounded-2xl border border-zinc-800/80 bg-zinc-900/35">
          <h3 className="px-5 pt-5 text-sm font-bold text-white">Results by campaign</h3>
          <table className="mt-3 w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-zinc-800 text-zinc-400">
              <tr>{['Campaign', 'Created', 'Leads', 'With email', 'Sent', 'Replies', 'Reply rate', 'Meetings'].map((h, i) => <th key={h} className={`px-5 py-2.5 font-semibold ${i > 1 ? 'text-right' : ''}`}>{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50 tabular-nums text-zinc-300">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="px-5 py-2.5 font-semibold text-white">{c.name}</td>
                  <td className="px-5 py-2.5 text-zinc-400">{new Date(c.created_at).toLocaleDateString()}</td>
                  {c.status === 'Sheet Unavailable'
                    ? <td colSpan={6} className="px-5 py-2.5 text-right text-amber-300">Sheet could not be read</td>
                    : [c.total_leads, c.valid_emails, c.emails_sent, c.replies_received, percent(c.replies_received, c.emails_sent), c.meetings_scheduled].map((v, i) => <td key={i} className="px-5 py-2.5 text-right">{v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
