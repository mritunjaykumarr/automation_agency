'use client';

import { useEffect, useState } from 'react';
import {
  ArrowUpRight, Search, Bot, Mail, Reply, CalendarDays, FileSpreadsheet,
  ShieldCheck, CheckCircle2, Sparkles, Database, Globe, Zap, Layers,
  Shield, Clock, RefreshCw, BarChart3, Terminal, Loader2, Lock,
} from 'lucide-react';

// Your website form API key (Web3Forms access key)
const WEB3FORMS_ACCESS_KEY = 'af71a9aa-dfeb-4439-a91b-afa7bc2e17d8';
const ACCESS_FLAG = 'relay_access_granted';

const STEPS = [
  { icon: Search, label: 'Discover', text: 'Search Google across your target countries and keywords, crawl the results, and pull verified business emails.' },
  { icon: Bot, label: 'Understand', text: 'AI reads each website, builds grounded context, and drafts a personal email tailored to that prospect.' },
  { icon: Mail, label: 'Reach out', text: 'Send from your own Gmail with sending-limit guardrails, then track every open and click.' },
  { icon: CalendarDays, label: 'Convert', text: 'Monitor replies, detect meeting intent, share a Calendly link, and follow up automatically.' },
];

const FEATURES = [
  { icon: Search, title: 'AI lead discovery', text: 'Multi-region, multi-keyword prospecting powered by live Google search — no lists to buy.' },
  { icon: ShieldCheck, title: 'Verified email extraction', text: 'Every address is classified valid, duplicate, or invalid and de-duplicated before it reaches you.' },
  { icon: FileSpreadsheet, title: 'Google Sheets CRM', text: 'Your Sheet is the source of truth — every lead, status, reply, and next action lives there.' },
  { icon: Sparkles, title: 'AI analysis & copy', text: 'Each prospect gets a grounded, personalized email generated from what actually matters on their site.' },
  { icon: Mail, title: 'Gmail-native sending', text: 'Send from your own inbox over secure OAuth — your domain, your reputation, your relationships.' },
  { icon: Shield, title: 'Sending-limit guardrails', text: 'Detects Gmail daily-limit bounces and auto-pauses the campaign before your account is at risk.' },
  { icon: Reply, title: 'Reply monitoring', text: 'Your inbox is polled every 30 seconds, matching replies back to the exact lead and campaign.' },
  { icon: CalendarDays, title: 'Meeting detection + Calendly', text: 'AI spots buying intent in a reply and sends a single-use Calendly link to book the call for you.' },
  { icon: RefreshCw, title: 'Automated follow-ups', text: 'Quiet leads get up to three thoughtful nudges, starting two days after the first touch.' },
  { icon: BarChart3, title: 'Open & click tracking', text: 'Signed tracking pixels and links show you who engaged — without leaking your data.' },
  { icon: Layers, title: 'Pipeline orchestrator', text: 'Run the whole flow automatically or drive it stage-by-stage in manual mode. You decide.' },
  { icon: Terminal, title: 'Realtime control room', text: 'Live progress over websockets with pause, resume, and stop on every stage of the run.' },
  { icon: CheckCircle2, title: 'Test mode & QA', text: 'Dry-run a campaign end to end and preview real emails before a single one goes out.' },
  { icon: Globe, title: 'Secure Google connection', text: 'Tokens refresh automatically and reconnect gracefully — no silent failures, no lost campaigns.' },
];

const PRICING = [
  {
    name: 'Starter',
    price: '$49',
    cadence: '/month',
    tagline: 'For solo founders testing outreach.',
    highlight: false,
    features: [
      '1 connected Gmail account',
      'Up to 500 new leads / month',
      'AI email generation & Sheets CRM',
      'Reply monitoring (30s polling)',
      'Open & click tracking',
      'Email support',
    ],
  },
  {
    name: 'Growth',
    price: '$149',
    cadence: '/month',
    tagline: 'For teams scaling a real pipeline.',
    highlight: true,
    features: [
      '3 connected Gmail accounts',
      'Up to 5,000 new leads / month',
      'Automated follow-ups (3× cadence)',
      'Meeting detection + Calendly booking',
      'Sending-limit guardrails',
      'Priority support',
    ],
  },
  {
    name: 'Scale',
    price: '$399',
    cadence: '/month',
    tagline: 'For agencies running many clients.',
    highlight: false,
    features: [
      'Unlimited Gmail accounts',
      '25,000+ new leads / month',
      'Automatic pipeline orchestration',
      'Test mode, QA & multi-campaign control',
      'Dedicated onboarding & SLA',
      'Everything in Growth',
    ],
  },
];

const STATS = [
  { value: '1,000+', label: 'leads sourced per run' },
  { value: '4 stages', label: 'discover → convert' },
  { value: '30s', label: 'reply detection' },
  { value: '3×', label: 'auto follow-ups' },
];

export function LandingPage({ onStart }: { onStart: () => void }) {
  const [accessGranted, setAccessGranted] = useState(false);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    try {
      if (localStorage.getItem(ACCESS_FLAG) === '1') setAccessGranted(true);
    } catch {
      /* storage may be blocked; access simply stays gated */
    }
  }, []);

  const grantAccess = () => {
    setAccessGranted(true);
    try {
      localStorage.setItem(ACCESS_FLAG, '1');
    } catch {
      /* ignore */
    }
  };

  const scrollToAccess = () => document.getElementById('access')?.scrollIntoView({ behavior: 'smooth' });

  // Gate: before the form is filled, CTAs route to the access form; after, they enter the app.
  const primaryCta = () => (accessGranted ? onStart() : scrollToAccess());

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatus('submitting');
    setErrorMsg('');
    const form = e.currentTarget;
    const fd = new FormData(form);
    fd.append('access_key', WEB3FORMS_ACCESS_KEY);
    fd.append('subject', 'New Relay access request');
    fd.append('from_name', 'Relay Landing Page');
    try {
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: fd,
      });
      const data = await res.json().catch(() => ({ success: false }));
      if (data.success) {
        setStatus('success');
        grantAccess();
        form.reset();
      } else {
        setStatus('error');
        setErrorMsg(data.message || 'Something went wrong. Please try again.');
      }
    } catch {
      setStatus('error');
      setErrorMsg('Network error — please check your connection and try again.');
    }
  };

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#f4f1e9] text-[#17221f]">
      {/* ============ HERO ============ */}
      <section className="relative isolate overflow-hidden bg-[#17221f] px-6 pb-24 pt-6 text-[#f4f1e9] sm:px-10 lg:px-16">
        <div className="pointer-events-none absolute -right-24 top-16 h-80 w-80 rounded-full border border-[#e8f1b5]/20 bg-[#bed7a8]/10 blur-2xl" />
        <div className="pointer-events-none absolute bottom-[-180px] left-1/3 h-96 w-96 rounded-full border border-[#e8f1b5]/10" />

        <nav className="relative z-10 mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e8f1b5] text-sm font-bold text-[#17221f]">R</div>
            <span className="text-lg font-semibold tracking-[-0.04em]">relay</span>
          </div>
          <div className="hidden items-center gap-8 text-sm text-[#b9c3bc] md:flex">
            <a href="#features" className="transition-colors hover:text-white">Features</a>
            <a href="#workflow" className="transition-colors hover:text-white">How it works</a>
            <a href="#pricing" className="transition-colors hover:text-white">Pricing</a>
            <a href="#access" className="transition-colors hover:text-white">Get access</a>
          </div>
          <button onClick={primaryCta} className="flex items-center gap-1.5 rounded-full border border-[#b9c3bc]/30 px-4 py-2 text-sm font-medium transition-colors hover:border-[#e8f1b5] hover:text-[#e8f1b5]">
            {accessGranted ? <>Enter app <ArrowUpRight className="h-4 w-4" /></> : <><Lock className="h-3.5 w-3.5" /> Request access</>}
          </button>
        </nav>

        <div className="relative z-10 mx-auto grid max-w-7xl items-end gap-14 pb-4 pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20 lg:pt-28">
          <div>
            <p className="mb-7 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#e8f1b5]"><span className="h-2 w-2 rounded-full bg-[#e8f1b5]" /> Autonomous outreach, end to end</p>
            <h1 className="max-w-4xl text-5xl font-semibold leading-[0.98] tracking-[-0.07em] sm:text-7xl lg:text-[6rem]">From cold list<br /><span className="text-[#e8f1b5]">to booked call.</span></h1>
            <p className="mt-8 max-w-xl text-lg leading-8 text-[#c1cbc4]">Relay finds the right companies, reads their websites, writes a personal email for each one, sends it from your Gmail, and books the meeting when they reply — all on autopilot.</p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <button onClick={primaryCta} className="group rounded-full bg-[#e8f1b5] px-6 py-3.5 text-sm font-semibold text-[#17221f] transition-transform hover:-translate-y-0.5">
                {accessGranted ? 'Enter Relay' : 'Get access'} <ArrowUpRight className="ml-2 inline h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </button>
              <a href="#workflow" className="rounded-full border border-[#b9c3bc]/30 px-6 py-3.5 text-center text-sm font-semibold text-[#f4f1e9] transition-colors hover:border-[#e8f1b5]">See how it works</a>
            </div>
            <p className="mt-4 text-xs text-[#8b9890]">{accessGranted ? '✓ Access unlocked — welcome in.' : 'Access is invite-based. Fill the form below to get in.'}</p>
          </div>

          <div className="relative lg:pb-2">
            <div className="rounded-[2rem] border border-white/15 bg-white/[0.07] p-3 shadow-2xl backdrop-blur-sm">
              <div className="rounded-[1.5rem] bg-[#f4f1e9] p-5 text-[#17221f] sm:p-7">
                <div className="flex items-center justify-between border-b border-[#17221f]/10 pb-5"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#718078]">Campaign pulse</p><p className="mt-1 text-xl font-semibold tracking-[-0.04em]">Northstar / Q3</p></div><span className="rounded-full bg-[#dcecc9] px-3 py-1 text-xs font-semibold text-[#315b3b]">Live</span></div>
                <div className="grid grid-cols-3 gap-3 py-6"><div><p className="text-2xl font-semibold">1,248</p><p className="mt-1 text-xs text-[#718078]">Leads found</p></div><div><p className="text-2xl font-semibold">86%</p><p className="mt-1 text-xs text-[#718078]">Context ready</p></div><div><p className="text-2xl font-semibold">42</p><p className="mt-1 text-xs text-[#718078]">Replies</p></div></div>
                <div className="rounded-2xl bg-[#e9e8dc] p-4"><div className="mb-3 flex items-center justify-between text-xs font-semibold"><span>Automation flow</span><span className="text-[#718078]">3 of 4</span></div><div className="flex items-center gap-2"><span className="h-2 flex-1 rounded-full bg-[#9fbe80]" /><span className="h-2 flex-1 rounded-full bg-[#9fbe80]" /><span className="h-2 flex-1 rounded-full bg-[#9fbe80]" /><span className="h-2 flex-1 rounded-full bg-[#c9d0c6]" /></div><div className="mt-4 flex items-center gap-3 text-sm"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17221f] text-[#e8f1b5]"><Mail className="h-4 w-4" /></div><span>Personalized emails are ready to review</span><CheckCircle2 className="ml-auto h-4 w-4 text-[#467c52]" /></div></div>
              </div>
            </div>
            <div className="absolute -bottom-7 -left-7 hidden rounded-2xl border border-[#e8f1b5]/20 bg-[#2a3933] px-5 py-4 shadow-xl sm:block"><p className="text-xs text-[#b9c3bc]">Last reply</p><p className="mt-1 text-sm font-medium text-[#f4f1e9]">&ldquo;This is exactly what we need.&rdquo;</p></div>
          </div>
        </div>

        <div className="relative z-10 mx-auto mt-16 grid max-w-7xl grid-cols-2 gap-6 border-t border-white/10 pt-10 sm:grid-cols-4">
          {STATS.map((s) => (
            <div key={s.label}><p className="text-3xl font-semibold tracking-[-0.04em] text-[#e8f1b5]">{s.value}</p><p className="mt-1 text-sm text-[#b9c3bc]">{s.label}</p></div>
          ))}
        </div>
      </section>
      {/* ============ WORKFLOW ============ */}
      <section id="workflow" className="mx-auto max-w-7xl px-6 py-24 sm:px-10 lg:px-16 lg:py-32">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#66825e]">One connected workflow</p>
          <h2 className="mt-5 text-4xl font-semibold leading-tight tracking-[-0.06em] sm:text-5xl">Four stages. Fully automated. Always in your control.</h2>
          <p className="mt-5 text-lg leading-8 text-[#66736b]">Relay runs the entire outbound motion for you — and pauses for a human whenever it matters.</p>
        </div>
        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <div key={step.label} className="rounded-2xl border border-[#17221f]/10 bg-white/40 p-6">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#17221f] text-[#e8f1b5]"><step.icon className="h-5 w-5" /></div>
                <span className="font-mono text-xs text-[#8b9890]">0{index + 1}</span>
              </div>
              <h3 className="mt-8 text-lg font-semibold">{step.label}</h3>
              <p className="mt-3 text-sm leading-6 text-[#66736b]">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ============ FEATURES ============ */}
      <section id="features" className="border-y border-[#17221f]/10 bg-[#e9e8dc] px-6 py-24 sm:px-10 lg:px-16 lg:py-32">
        <div className="mx-auto max-w-7xl">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#66825e]">Everything in one platform</p>
            <h2 className="mt-5 text-4xl font-semibold leading-tight tracking-[-0.06em] sm:text-5xl">Every part of cold outreach, handled.</h2>
            <p className="mt-5 text-lg leading-8 text-[#66736b]">Prospecting, enrichment, copywriting, sending, deliverability, replies, and booking — no duct-taped tools.</p>
          </div>
          <div className="mt-14 grid gap-px overflow-hidden rounded-3xl border border-[#17221f]/10 bg-[#17221f]/10 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-[#f4f1e9] p-7 transition-colors hover:bg-white">
                <f.icon className="h-6 w-6 text-[#66825e]" />
                <h3 className="mt-6 text-lg font-semibold tracking-[-0.02em]">{f.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[#66736b]">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      {/* ============ PRICING ============ */}
      <section id="pricing" className="mx-auto max-w-7xl px-6 py-24 sm:px-10 lg:px-16 lg:py-32">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#66825e]">Simple, honest pricing</p>
          <h2 className="mt-5 text-4xl font-semibold leading-tight tracking-[-0.06em] sm:text-5xl">Pick the plan that fits your pipeline.</h2>
          <p className="mt-5 text-lg leading-8 text-[#66736b]">Every plan includes the full automation engine. You scale accounts, leads, and support — not features you can&apos;t use.</p>
        </div>
        <div className="mt-16 grid items-start gap-6 lg:grid-cols-3">
          {PRICING.map((tier) => (
            <div
              key={tier.name}
              className={`relative flex flex-col rounded-3xl p-8 ${tier.highlight ? 'bg-[#17221f] text-[#f4f1e9] shadow-2xl lg:-mt-4 lg:pb-12' : 'border border-[#17221f]/12 bg-white/50 text-[#17221f]'}`}
            >
              {tier.highlight && (
                <span className="absolute -top-3 left-8 rounded-full bg-[#e8f1b5] px-3 py-1 text-xs font-bold uppercase tracking-[0.12em] text-[#17221f]">Most popular</span>
              )}
              <h3 className="text-lg font-semibold">{tier.name}</h3>
              <p className={`mt-1 text-sm ${tier.highlight ? 'text-[#b9c3bc]' : 'text-[#66736b]'}`}>{tier.tagline}</p>
              <div className="mt-6 flex items-end gap-1">
                <span className="text-5xl font-semibold tracking-[-0.05em]">{tier.price}</span>
                <span className={`mb-1.5 text-sm ${tier.highlight ? 'text-[#b9c3bc]' : 'text-[#718078]'}`}>{tier.cadence}</span>
              </div>
              <button
                onClick={primaryCta}
                className={`mt-7 rounded-full px-5 py-3 text-sm font-semibold transition-transform hover:-translate-y-0.5 ${tier.highlight ? 'bg-[#e8f1b5] text-[#17221f]' : 'bg-[#17221f] text-[#f4f1e9]'}`}
              >
                {accessGranted ? 'Enter Relay' : 'Request access'}
              </button>
              <ul className="mt-8 space-y-3">
                {tier.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5 text-sm leading-6">
                    <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${tier.highlight ? 'text-[#e8f1b5]' : 'text-[#66825e]'}`} />
                    <span className={tier.highlight ? 'text-[#dfe6df]' : 'text-[#3c4a44]'}>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-8 text-center text-sm text-[#718078]">All plans are billed monthly and can be cancelled anytime. Prices shown in USD.</p>
      </section>
      {/* ============ ACCESS FORM (GATE) ============ */}
      <section id="access" className="border-t border-[#17221f]/10 bg-[#17221f] px-6 py-24 text-[#f4f1e9] sm:px-10 lg:px-16 lg:py-32">
        <div className="mx-auto grid max-w-6xl items-start gap-14 lg:grid-cols-[0.95fr_1.05fr] lg:gap-20">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#e8f1b5]"><Lock className="h-3.5 w-3.5" /> Invite-based access</p>
            <h2 className="mt-5 text-4xl font-semibold leading-tight tracking-[-0.06em] sm:text-5xl">Fill the form. Get access.</h2>
            <p className="mt-5 max-w-md text-lg leading-8 text-[#c1cbc4]">Relay is rolling out to a limited group of teams. Tell us a little about your outreach and we&apos;ll unlock your workspace.</p>
            <ul className="mt-8 space-y-3 text-sm text-[#c1cbc4]">
              <li className="flex items-center gap-2.5"><CheckCircle2 className="h-4 w-4 text-[#e8f1b5]" /> Connect your own Gmail &amp; Google Sheets</li>
              <li className="flex items-center gap-2.5"><CheckCircle2 className="h-4 w-4 text-[#e8f1b5]" /> No credit card to request access</li>
              <li className="flex items-center gap-2.5"><CheckCircle2 className="h-4 w-4 text-[#e8f1b5]" /> Onboarding help to launch your first campaign</li>
            </ul>
          </div>

          <div className="rounded-3xl border border-white/12 bg-white/[0.06] p-6 backdrop-blur-sm sm:p-8">
            {status === 'success' ? (
              <div className="flex flex-col items-center py-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#e8f1b5] text-[#17221f]"><CheckCircle2 className="h-7 w-7" /></div>
                <h3 className="mt-6 text-2xl font-semibold tracking-[-0.03em]">You&apos;re in! 🎉</h3>
                <p className="mt-3 max-w-sm text-sm leading-6 text-[#c1cbc4]">Thanks — your request came through and access is unlocked on this device. Sign in with Google to launch your first campaign.</p>
                <button onClick={onStart} className="group mt-8 rounded-full bg-[#e8f1b5] px-7 py-3.5 text-sm font-semibold text-[#17221f] transition-transform hover:-translate-y-0.5">
                  Enter Relay <ArrowUpRight className="ml-2 inline h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <input type="checkbox" name="botcheck" className="hidden" style={{ display: 'none' }} tabIndex={-1} autoComplete="off" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-[#dfe6df]">Full name</span>
                    <input name="name" required placeholder="Jane Cooper" className="w-full rounded-xl border border-white/15 bg-[#0f1613]/50 px-4 py-3 text-sm text-white placeholder-[#7d8a83] outline-none transition-colors focus:border-[#e8f1b5]" />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-[#dfe6df]">Work email</span>
                    <input name="email" type="email" required placeholder="jane@company.com" className="w-full rounded-xl border border-white/15 bg-[#0f1613]/50 px-4 py-3 text-sm text-white placeholder-[#7d8a83] outline-none transition-colors focus:border-[#e8f1b5]" />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-[#dfe6df]">Company</span>
                    <input name="company" placeholder="Acme Inc." className="w-full rounded-xl border border-white/15 bg-[#0f1613]/50 px-4 py-3 text-sm text-white placeholder-[#7d8a83] outline-none transition-colors focus:border-[#e8f1b5]" />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-[#dfe6df]">Website</span>
                    <input name="website" placeholder="company.com" className="w-full rounded-xl border border-white/15 bg-[#0f1613]/50 px-4 py-3 text-sm text-white placeholder-[#7d8a83] outline-none transition-colors focus:border-[#e8f1b5]" />
                  </label>
                </div>
                <label className="block text-sm">
                  <span className="mb-1.5 block font-medium text-[#dfe6df]">Team size</span>
                  <select name="team_size" defaultValue="" required className="w-full rounded-xl border border-white/15 bg-[#0f1613]/50 px-4 py-3 text-sm text-white outline-none transition-colors focus:border-[#e8f1b5]">
                    <option value="" disabled>Select…</option>
                    <option value="Just me">Just me</option>
                    <option value="2-10">2–10</option>
                    <option value="11-50">11–50</option>
                    <option value="51+">51+</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1.5 block font-medium text-[#dfe6df]">What do you want to automate?</span>
                  <textarea name="message" rows={3} placeholder="e.g. Book 20 demos/month with agencies in the US and UK." className="w-full resize-none rounded-xl border border-white/15 bg-[#0f1613]/50 px-4 py-3 text-sm text-white placeholder-[#7d8a83] outline-none transition-colors focus:border-[#e8f1b5]" />
                </label>

                {status === 'error' && (
                  <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">{errorMsg}</p>
                )}

                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#e8f1b5] px-6 py-3.5 text-sm font-semibold text-[#17221f] transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {status === 'submitting' ? <><Loader2 className="h-4 w-4 animate-spin" /> Requesting…</> : <>Request access &amp; unlock <ArrowUpRight className="h-4 w-4" /></>}
                </button>
                <p className="text-center text-xs text-[#7d8a83]">We&apos;ll only use your details to set up your workspace. No spam.</p>

              </form>
            )}
          </div>
        </div>
      </section>
      {/* ============ FOOTER ============ */}
      <footer className="mx-auto flex max-w-7xl flex-col gap-5 px-6 py-12 text-sm text-[#66736b] sm:px-10 md:flex-row md:items-center md:justify-between lg:px-16">
        <div className="flex items-center gap-2 font-semibold text-[#17221f]"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#17221f] text-xs text-[#e8f1b5]">R</span> relay</div>
        <p>AI outreach infrastructure — discover, personalize, send, and book on autopilot.</p>
        <button onClick={primaryCta} className="font-semibold text-[#17221f] hover:text-[#66825e]">
          {accessGranted ? 'Enter Relay' : 'Get access'} <ArrowUpRight className="ml-1 inline h-4 w-4" />
        </button>
      </footer>





    </main>
  );
}


