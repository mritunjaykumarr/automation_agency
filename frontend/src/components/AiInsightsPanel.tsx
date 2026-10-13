'use client';
import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Brain, CheckCircle2, ChevronDown, ChevronUp, HeartPulse, History, Lightbulb, ListChecks, RefreshCw } from 'lucide-react';
import type { EmailFilterKey, EmailStatsShape, InsightsScraper } from './insightsTypes';
function fmt(s: number) { return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; }
interface Props {
  scraper: InsightsScraper; emailStats: EmailStatsShape | null; emailStatsLoaded: boolean;
  scraperError: string | null; logs: string[]; elapsedSeconds: number;
  onFilterEmails: (s: EmailFilterKey) => void; onRefreshEmails: () => void;
  onRestartWorkflow: () => void; onOpenDiagnostics: () => void;
}
function Bar({ pct, cls }: { pct: number; cls: string }) {
  return (<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/80"><div className={`h-full rounded-full ${cls}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>);
}
export function AiInsights(p: Props) {
  const [open, setOpen] = useState(true);
  const [showAct, setShowAct] = useState(true);
  const stats: EmailStatsShape = useMemo(() => {
    if (p.emailStats) return p.emailStats;
    const raw = p.scraper.rawEmailsFound ?? p.scraper.emailsFound ?? 0;
    return { raw, valid: p.scraper.validEmailsCount ?? 0, invalid: p.scraper.invalidEmailsCount ?? 0, duplicate: p.scraper.duplicateEmailsCount ?? 0, withoutEmail: p.scraper.businessesWithoutEmail ?? 0 };
  }, [p.emailStats, p.scraper]);
  const health = useMemo(() => {
    const h = p.scraper; const failed = h.failedWebsites ?? 0;
    const noEmail = h.businessesWithoutEmail ?? stats.withoutEmail ?? 0;
    const withEmail = h.businessesWithEmail ?? 0;
    if (h.status === 'failed' || h.status === 'quota_exceeded') return { label: 'Failed', tone: 'text-red-300 bg-red-500/10 border-red-500/25', dot: 'bg-red-400', reason: p.scraperError || 'Workflow failed. Check diagnostics.' };
    if (h.status === 'running' || h.status === 'paused') {
      if (failed > 0 && h.websitesCrawled > 0 && failed * 3 >= h.websitesCrawled) return { label: 'Needs Attention', tone: 'text-amber-300 bg-amber-500/10 border-amber-500/25', dot: 'bg-amber-400', reason: `${failed} of ${h.websitesCrawled} failed.` };
      return h.status === 'paused'
        ? { label: 'Paused', tone: 'text-amber-300 bg-amber-500/10 border-amber-500/25', dot: 'bg-amber-400', reason: 'Paused. Resume to continue.' }
        : { label: 'Healthy', tone: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25', dot: 'bg-emerald-400', reason: 'Progressing, no blocking errors.' };
    }
    if (h.status === 'completed') {
      if (stats.raw === 0 && h.websitesCrawled > 0) return { label: 'Partially Completed', tone: 'text-amber-300 bg-amber-500/10 border-amber-500/25', dot: 'bg-amber-400', reason: `${h.websitesCrawled} crawled, no emails persisted.` };
      if (failed > 0 || noEmail > withEmail) return { label: 'Needs Attention', tone: 'text-amber-300 bg-amber-500/10 border-amber-500/25', dot: 'bg-amber-400', reason: `${failed} failed, ${noEmail} without email.` };
      return { label: 'Healthy', tone: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25', dot: 'bg-emerald-400', reason: `Finished. ${h.finalBusinessLeads ?? 0} leads saved.` };
    }
    return { label: 'Idle', tone: 'text-zinc-300 bg-zinc-500/10 border-zinc-700/60', dot: 'bg-zinc-400', reason: 'Start a workflow for insights.' };
  }, [p.scraper, p.scraperError, stats]);
  const summary: string[] = useMemo(() => {
    const h = p.scraper;
    if (h.status === 'idle' && h.websitesCrawled === 0 && stats.raw === 0) return ['No activity yet. Start a workflow.'];
    const out = [`${h.websitesCrawled} of ${h.businessesDiscovered ?? 0} crawled${p.elapsedSeconds > 0 ? ` in ${fmt(p.elapsedSeconds)}` : ''}.`, `${stats.raw} records; ${stats.valid} valid${stats.invalid > 0 ? `, ${stats.invalid} invalid` : ''}${stats.duplicate > 0 ? `, ${stats.duplicate} dups` : ''}.`];
    const noE = h.businessesWithoutEmail ?? stats.withoutEmail ?? 0;
    if (noE > 0) out.push(`${noE} without discoverable email.`);
    if ((h.failedWebsites ?? 0) > 0) out.push(`${h.failedWebsites} failed — see diagnostics.`);
    if ((h.finalBusinessLeads ?? 0) > 0) out.push(`${h.finalBusinessLeads} saved (persist even without email; never guessed).`);
    if (p.scraperError) out.push(`Latest error: ${p.scraperError}`);
    return out;
  }, [p.scraper, p.elapsedSeconds, p.scraperError, stats]);
  const s = p.scraper;
  const validRate = stats.raw > 0 ? Math.round((stats.valid / stats.raw) * 100) : 0;
  const dupRate = stats.raw > 0 ? Math.round((stats.duplicate / stats.raw) * 100) : 0;
  const invRate = stats.raw > 0 ? Math.round((stats.invalid / stats.raw) * 100) : 0;
  const perSite = s.websitesCrawled > 0 ? (stats.raw / s.websitesCrawled).toFixed(2) : '0.00';
  const noEmail = s.businessesWithoutEmail ?? stats.withoutEmail ?? 0;
  const failed = s.failedWebsites ?? 0;

  const recs: { text: string; action: string; go: () => void }[] = [];
  if (failed > 0) {
    recs.push({ text: `Review ${failed} failed websites in diagnostics.`, action: 'Diagnostics', go: p.onOpenDiagnostics });
    if (['completed', 'failed', 'idle'].includes(s.status)) recs.push({ text: 'Retry to give failures another chance.', action: 'Restart', go: p.onRestartWorkflow });
  }
  if (stats.invalid > 0) recs.push({ text: `${stats.invalid} emails failed validation.`, action: 'View invalid', go: () => p.onFilterEmails('invalid') });
  if (stats.duplicate > 0) recs.push({ text: `Duplicate rate ${dupRate}%.`, action: 'View dups', go: () => p.onFilterEmails('duplicate') });
  if (noEmail > 0) recs.push({ text: `${noEmail} without email (still saved).`, action: 'View', go: () => p.onFilterEmails('without_email') });
  if (stats.raw > 0 && stats.valid === 0) recs.push({ text: 'Nothing passed validation yet.', action: 'Refresh', go: p.onRefreshEmails });
  const acts: { l: string; d: string; t: string }[] = [];
  const ran = s.status !== 'idle' || s.websitesCrawled > 0 || stats.raw > 0;
  if (!ran) acts.push({ l: 'Awaiting first run', d: 'Events appear here.', t: 'text-zinc-500' });
  else {
    acts.push({ l: 'Workflow started', d: `${s.currentKeyword} - ${s.currentCountry}`, t: 'text-violet-300' });
    if ((s.searchResultsFound ?? 0) > 0) acts.push({ l: 'Search done', d: `${s.searchResultsFound} results`, t: 'text-sky-300' });
    if ((s.businessesDiscovered ?? 0) > 0) acts.push({ l: 'Discovered', d: `${s.businessesDiscovered} domains`, t: 'text-sky-300' });
    if (s.websitesCrawled > 0) acts.push({ l: 'Crawling', d: `${s.websitesCrawled} sites`, t: 'text-violet-300' });
    if (stats.raw > 0) acts.push({ l: 'Extracted', d: `${stats.raw} records`, t: 'text-amber-300' });
    if ((s.finalBusinessLeads ?? 0) > 0) acts.push({ l: 'Saved', d: `${s.finalBusinessLeads} leads`, t: 'text-emerald-300' });
    p.logs.filter((l) => /error|fatal|failed|quota/i.test(l)).slice(-2).forEach((l) => acts.push({ l: 'Attention', d: l.slice(0, 120), t: 'text-red-300' }));
  }
  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-[#0a0a0d]/90">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600/15 text-violet-300"><Brain className="h-4 w-4" /></span>
          <span className="min-w-0"><span className="block truncate text-[13px] font-bold text-zinc-100">AI Insights &amp; Workflow Intelligence</span>
          <span className="block truncate text-[10px] text-zinc-500">Live data summary — nothing simulated.</span></span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${health.tone}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${health.dot}`} />{health.label}</span>
          {open ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
        </span>
      </button>
      {open && (
        <div className="grid grid-cols-1 gap-3 border-t border-zinc-800/70 px-4 py-4 sm:px-5 xl:grid-cols-3">
          <div className="space-y-3 rounded-xl border border-zinc-800/70 bg-zinc-950/50 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-300"><HeartPulse className="h-3.5 w-3.5 text-violet-400" /> Health</div>
            <p className="text-[11px] leading-relaxed text-zinc-400">{health.reason}</p>
            <div className="space-y-1.5 border-t border-zinc-800/70 pt-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-300"><ListChecks className="h-3.5 w-3.5 text-sky-400" /> Summary</div>
              <ul className="space-y-1.5">{summary.map((line, i) => (
                <li key={i} className="flex gap-2 text-[11px] text-zinc-400"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-violet-400" /><span>{line}</span></li>))}</ul>
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/70 pt-2.5">
              <button type="button" onClick={p.onRefreshEmails} className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/70 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-300"><RefreshCw className="h-3 w-3" /> Refresh</button>
              <button type="button" onClick={p.onOpenDiagnostics} className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/70 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-300"><Activity className="h-3 w-3" /> Diagnostics</button>
            </div>
          </div>
          <div className="space-y-3 rounded-xl border border-zinc-800/70 bg-zinc-950/50 p-3.5">
            <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-300"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Extraction</span><span className="text-[10px] text-zinc-600">{p.emailStatsLoaded ? 'live dataset' : 'live run'}</span></div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <button type="button" onClick={() => p.onFilterEmails('all')} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-2"><div className="font-mono text-base font-bold text-amber-300">{stats.raw}</div><div className="text-[9px] uppercase text-zinc-500">Raw</div></button>
              <button type="button" onClick={() => p.onFilterEmails('valid')} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-2"><div className="font-mono text-base font-bold text-emerald-300">{stats.valid}</div><div className="text-[9px] uppercase text-zinc-500">Valid {validRate}%</div></button>
              <button type="button" onClick={() => p.onFilterEmails('invalid')} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-2"><div className="font-mono text-base font-bold text-red-300">{stats.invalid}</div><div className="text-[9px] uppercase text-zinc-500">Invalid {invRate}%</div></button>
              <button type="button" onClick={() => p.onFilterEmails('duplicate')} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-2"><div className="font-mono text-base font-bold text-amber-200">{stats.duplicate}</div><div className="text-[9px] uppercase text-zinc-500">Dups {dupRate}%</div></button>
            </div>
            <div className="space-y-2 text-[10px]">
              <div><div className="mb-1 flex justify-between text-zinc-500"><span>Valid rate</span><span className="font-mono text-emerald-300">{validRate}%</span></div><Bar pct={validRate} cls="bg-emerald-500/80" /></div>
              <div><div className="mb-1 flex justify-between text-zinc-500"><span>Duplicate rate</span><span className="font-mono text-amber-300">{dupRate}%</span></div><Bar pct={dupRate} cls="bg-amber-500/80" /></div>
              <div><div className="mb-1 flex justify-between text-zinc-500"><span>Invalid rate</span><span className="font-mono text-red-300">{invRate}%</span></div><Bar pct={invRate} cls="bg-red-500/80" /></div>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/70 pt-2.5 text-[10px] text-zinc-500">
              <div>Per site <span className="ml-1 font-mono font-bold text-cyan-300">{perSite}</span></div>
              <div>Total <span className="ml-1 font-mono font-bold text-zinc-200">{stats.raw + stats.withoutEmail}</span></div>
              <div>With email <span className="ml-1 font-mono font-bold text-emerald-300">{s.businessesWithEmail ?? 0}</span></div>
              <div>No email <span className="ml-1 font-mono font-bold text-zinc-300">{noEmail}</span></div>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-zinc-800/70 bg-zinc-950/50 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-300"><Lightbulb className="h-3.5 w-3.5 text-amber-300" /> Actions</div>
            {recs.length === 0 ? (<p className="text-[11px] text-zinc-500">No corrective actions supported by current evidence.</p>) : (
              <ul className="space-y-1.5">{recs.map((r, i) => (
                <li key={i} className="flex items-start justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2 py-1.5">
                  <span className="flex gap-1.5 text-[11px] text-zinc-400"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />{r.text}</span>
                  <button type="button" onClick={r.go} className="shrink-0 rounded-md bg-violet-600/20 px-2 py-1 text-[10px] font-bold text-violet-200">{r.action}</button>
                </li>))}</ul>)}
            <div className="border-t border-zinc-800/70 pt-2.5">
              <button type="button" onClick={() => setShowAct((v) => !v)} className="flex w-full items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                <span className="flex items-center gap-1.5"><History className="h-3.5 w-3.5 text-sky-400" /> Activity</span>
                {showAct ? <ChevronUp className="h-3.5 w-3.5 text-zinc-500" /> : <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}</button>
              {showAct && (<ol className="mt-2 space-y-1.5">{acts.map((e, i) => (
                <li key={i} className="flex gap-2 text-[11px]"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" />
                <span className="min-w-0"><span className={`font-semibold ${e.t}`}>{e.l}: </span><span className="break-words text-zinc-500">{e.d}</span></span></li>))}</ol>)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

