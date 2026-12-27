'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Loader2, Mail, Phone, RefreshCw, Search } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { socket } from '../lib/socket';
import { api, BACKEND_URL } from '../lib/api';
import { EmailReview } from './EmailReview';
import { LeadActions } from './LeadActions';

interface Lead {
  id: string;
  business_name: string | null;
  email: string | null;
  contact_phone: string | null;
  website: string | null;
  address: string | null;
  country: string | null;
  search_keyword: string | null;
  created_at: string;
  ai_analysis_status?: string | null;
  email_generation_status?: string | null;
  email_status?: string | null;
  reply_status?: string | null;
  error_message?: string | null;
}

/** One word for how far a lead is, from the statuses of the separate steps. */
function leadStatus(lead: Lead): { label: string; style: string } {
  const grey = 'bg-zinc-800 text-zinc-300';
  const green = 'bg-emerald-500/10 text-emerald-300';
  const violet = 'bg-violet-500/15 text-violet-200';
  const amber = 'bg-amber-500/10 text-amber-300';
  const red = 'bg-red-500/10 text-red-300';
  if (!lead.email) return { label: 'No email', style: 'text-zinc-500' };
  if (lead.reply_status === 'Reply Received') return { label: 'Replied', style: green };
  if (lead.email_status === 'Sent') return { label: 'Sent', style: green };
  if (lead.email_status === 'Bounced') return { label: 'Bounced', style: red };
  if (lead.email_status === 'Sending') return { label: 'Sending', style: violet };
  if (lead.email_status === 'Failed') return { label: 'Sending failed', style: red };
  if (lead.email_status === 'Check Manually') return { label: 'Check Gmail', style: amber };
  if (lead.email_generation_status === 'Ready') return { label: 'Ready to send', style: violet };
  if (lead.email_generation_status === 'Manual Review') return { label: 'Needs review', style: amber };
  if (lead.email_generation_status === 'Skipped') return { label: 'Skipped', style: grey };
  if (lead.email_generation_status === 'Generating') return { label: 'Writing', style: violet };
  if (lead.ai_analysis_status === 'Analyzing') return { label: 'Analysing', style: violet };
  if (lead.email_generation_status === 'Failed' || lead.ai_analysis_status === 'Failed') return { label: 'Failed, try again', style: red };
  if (lead.ai_analysis_status === 'Completed') return { label: 'Analysed', style: grey };
  return { label: 'New', style: grey };
}

type LeadType = 'all' | 'email' | 'phone' | 'no_website' | 'ready' | 'review' | 'sent';

const FILTERS: Array<{ key: LeadType; label: string; count: 'total' | 'email' | 'phone' | 'noWebsite' | 'ready' | 'review' | 'sent' }> = [
  { key: 'all', label: 'All leads', count: 'total' },
  { key: 'email', label: 'With email', count: 'email' },
  { key: 'phone', label: 'With phone', count: 'phone' },
  { key: 'no_website', label: 'No website', count: 'noWebsite' },
  { key: 'ready', label: 'Ready to send', count: 'ready' },
  { key: 'review', label: 'Needs review', count: 'review' },
  { key: 'sent', label: 'Sent', count: 'sent' },
];

export function MyLeads({ onStart }: { onStart: () => void }) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [counts, setCounts] = useState({ total: 0, email: 0, phone: 0, noWebsite: 0, ready: 0, review: 0, sent: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [type, setType] = useState<LeadType>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [openEmail, setOpenEmail] = useState<{ campaignId: string; lead: React.ComponentProps<typeof EmailReview>['lead'] } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const clearPicked = useCallback(() => {
    setPicked(new Set());
    setAllMatching(false);
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!token) return;
      try {
        const params = new URLSearchParams({ page: String(page), type, search });
        const res = await fetch(`${BACKEND_URL}/api/leads?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load your leads.');
        setLeads(data.leads);
        setCounts(data.counts);
        setTotal(data.total);
        setTotalPages(data.totalPages);
        setError(null);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof TypeError ? 'The server cannot be reached. Check that the backend is running.' : (err as Error).message);
      }
      setLoading(false);
    },
    [token, page, type, search],
  );

  // Short delay, so typing in the search box does not send a request per letter.
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  // Show new leads while a run is going, at most every 5 seconds.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      timer ??= setTimeout(() => {
        timer = null;
        void load();
      }, 5000);
    };
    socket.on('scraper:progress', refresh);
    return () => {
      socket.off('scraper:progress', refresh);
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  // Steps report every lead. The list is read again at most once per 1.5 seconds.
  const pendingReload = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
  }, [load]);
  useEffect(() => () => {
    if (pendingReload.current) clearTimeout(pendingReload.current);
    pendingReload.current = null;
  }, []);
  const reloadSoon = useCallback(() => {
    pendingReload.current ??= setTimeout(() => {
      pendingReload.current = null;
      void latestLoad.current();
    }, 1500);
  }, []);

  const showEmail = async (lead: Lead) => {
    setOpening(lead.id);
    setError(null);
    try {
      setOpenEmail(await api(`/api/leads/${lead.id}/email`, token));
    } catch (err) {
      setError((err as Error).message);
    }
    setOpening(null);
  };

  const pageIds = leads.map((lead) => lead.id);
  const pagePicked = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const pick = (ids: string[], on: boolean) => {
    setAllMatching(false);
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams({ type, search });
      const res = await fetch(`${BACKEND_URL}/api/leads/export?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('The export failed. Please try again.');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    }
    setExporting(false);
  };

  const importSheets = async () => {
    setImporting(true);
    setNotice(null);
    setError(null);
    try {
      const r = await api<{ imported: number; skipped: number; failed: number; unreadable: number }>('/api/leads/import', token, {
        method: 'POST',
        signal: AbortSignal.timeout(300_000),
      });
      setNotice([
        `${r.imported} leads added from your sheets.`,
        r.skipped ? `${r.skipped} were already here or had no contact details.` : '',
        r.failed ? `${r.failed} could not be saved.` : '',
        r.unreadable ? `${r.unreadable} sheets could not be read. Try again in a minute.` : '',
      ].filter(Boolean).join(' '));
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
    setImporting(false);
  };

  const filtered = type !== 'all' || search !== '';

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 shadow-xl">
      <div className="p-5 sm:p-6 border-b border-zinc-800/70 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-semibold text-white">{counts.total} leads</h2>
            <p className="mt-0.5 text-[13.5px] text-zinc-400">From every search you have run.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={importSheets} disabled={importing} className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950/60 px-3 py-2 text-xs font-bold text-zinc-200 hover:text-white hover:border-zinc-600 disabled:opacity-50 cursor-pointer">
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />} Import from Google Sheets
            </button>
            <button type="button" onClick={() => void load()} aria-label="Refresh leads" className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2 text-zinc-300 hover:text-white hover:border-zinc-700 cursor-pointer">
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={exporting || total === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Export {total} to CSV
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((filter) => (
              <button
                key={filter.key}
                type="button"
                aria-pressed={type === filter.key}
                onClick={() => { setType(filter.key); setPage(1); clearPicked(); }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  type === filter.key
                    ? 'border-violet-500/50 bg-violet-600/20 text-violet-100'
                    : 'border-zinc-800 bg-zinc-950/50 text-zinc-400 hover:text-white'
                }`}
              >
                {filter.label} <span className="ml-1 tabular-nums text-zinc-300">{counts[filter.count]}</span>
              </button>
            ))}
          </div>
          <div className="relative w-full lg:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
            <input
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); clearPicked(); }}
              placeholder="Search name, email, phone or keyword"
              aria-label="Search leads"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950/70 py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-violet-500/50"
            />
          </div>
        </div>
      </div>

      <LeadActions
        ids={allMatching ? null : [...picked]}
        picks={!allMatching && leads.filter((l) => picked.has(l.id)).length === picked.size ? leads.filter((l) => picked.has(l.id)) : null}
        count={allMatching ? Math.min(total, 500) : picked.size}
        filter={{ type, search }}
        onClear={clearPicked}
        onChanged={reloadSoon}
      />
      {pagePicked && total > leads.length && (
        <p className="border-b border-zinc-800/70 bg-violet-500/5 px-6 py-2.5 text-center text-xs text-zinc-300">
          {allMatching ? `The ${total > 500 ? 'newest 500' : total} matching leads are selected. ` : `All ${leads.length} leads on this page are selected. `}
          <button type="button" onClick={() => (allMatching ? clearPicked() : setAllMatching(true))} className="font-bold text-violet-300 underline cursor-pointer">
            {allMatching ? 'Clear selection' : `Select ${total > 500 ? 'the newest 500' : `all ${total}`} matching leads`}
          </button>
        </p>
      )}
      {notice && <p role="status" className="border-b border-emerald-900/40 bg-emerald-950/40 px-6 py-3 text-xs text-emerald-200">{notice}</p>}
      {error && <p role="alert" className="border-b border-red-900/40 bg-red-950/40 px-6 py-3 text-xs text-red-300">{error}</p>}

      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[1020px] text-left text-xs">
          <thead className="border-b border-zinc-800/70 bg-zinc-950/60 text-zinc-400">
            <tr>
              <th className="w-10 py-3 pl-5">
                <input type="checkbox" aria-label="Select all leads on this page" checked={pagePicked} onChange={(e) => pick(pageIds, e.target.checked)} className="h-4 w-4 accent-violet-500 cursor-pointer" />
              </th>
              {['Business', 'Status', 'Email', 'Phone', 'Website', 'Keyword', 'Found'].map((heading) => (
                <th key={heading} className="px-5 py-3 font-semibold">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/50">
            {loading ? (
              <tr><td colSpan={8} className="py-14 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-violet-400" /></td></tr>
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-5 py-14 text-center text-zinc-400">
                  {filtered ? 'No leads match this filter.' : (
                    <>
                      <p className="mb-4">No leads here yet. Leads from earlier runs can be brought in with Import from Google Sheets.</p>
                      <button type="button" onClick={onStart} className="rounded-lg bg-violet-600 px-4 py-2 font-bold text-white hover:bg-violet-500 cursor-pointer">Find leads</button>
                    </>
                  )}
                </td>
              </tr>
            ) : leads.map((lead) => (
              <tr key={lead.id} className={`align-top ${picked.has(lead.id) || allMatching ? 'bg-violet-500/5' : 'hover:bg-zinc-800/20'}`}>
                <td className="py-3 pl-5">
                  <input type="checkbox" aria-label={`Select ${lead.business_name || lead.email}`} checked={allMatching || picked.has(lead.id)} onChange={(e) => pick([lead.id], e.target.checked)} className="h-4 w-4 accent-violet-500 cursor-pointer" />
                </td>
                <td className="max-w-[240px] px-5 py-3">
                  <div className="min-w-[180px] font-semibold text-zinc-100">{lead.business_name || 'Unknown business'}</div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">{lead.address || lead.country}</div>
                </td>
                <td className="whitespace-nowrap px-5 py-3">
                  <span title={lead.error_message || undefined} className={`rounded px-2 py-0.5 font-semibold ${leadStatus(lead).style}`}>{leadStatus(lead).label}</span>
                  {['Ready', 'Manual Review'].includes(lead.email_generation_status || '') && ['Pending', 'Blocked', '', null, undefined].includes(lead.email_status) && (
                    <button type="button" disabled={opening !== null} onClick={() => void showEmail(lead)} className="mt-1.5 block text-[11px] font-semibold text-violet-300 underline hover:text-violet-200 disabled:opacity-50 cursor-pointer">
                      {opening === lead.id ? 'Opening' : lead.email_generation_status === 'Ready' ? 'Read email' : 'Review email'}
                    </button>
                  )}
                </td>
                <td className="px-5 py-3">
                  {lead.email
                    ? <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 text-emerald-300 hover:underline"><Mail className="h-3 w-3" />{lead.email}</a>
                    : <span className="text-zinc-600">Not found</span>}
                </td>
                <td className="whitespace-nowrap px-5 py-3">
                  {lead.contact_phone
                    ? <a href={`tel:${lead.contact_phone}`} className="inline-flex items-center gap-1.5 text-sky-300 hover:underline"><Phone className="h-3 w-3" />{lead.contact_phone}</a>
                    : <span className="text-zinc-600">Not found</span>}
                </td>
                <td className="max-w-[200px] px-5 py-3">
                  {lead.website
                    ? <a href={lead.website} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 text-violet-300 hover:underline"><span className="truncate">{lead.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</span><ArrowUpRight className="h-3 w-3 shrink-0" /></a>
                    : <span className="rounded bg-amber-500/10 px-2 py-0.5 text-amber-300">No website</span>}
                </td>
                <td className="px-5 py-3 text-zinc-400">{lead.search_keyword}</td>
                <td className="whitespace-nowrap px-5 py-3 text-zinc-500">{new Date(lead.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-3 border-t border-zinc-800/70 px-5 py-3 text-xs text-zinc-400">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded border border-zinc-800 px-3 py-1 disabled:opacity-30 cursor-pointer">Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="rounded border border-zinc-800 px-3 py-1 disabled:opacity-30 cursor-pointer">Next</button>
        </div>
      )}
      {openEmail && (
        <div className="fixed inset-0 z-50">
          <EmailReview
            campaignId={openEmail.campaignId}
            lead={openEmail.lead}
            onClose={() => setOpenEmail(null)}
            onApproved={() => {
              setOpenEmail(null);
              void load();
            }}
          />
        </div>
      )}
    </section>
  );
}
