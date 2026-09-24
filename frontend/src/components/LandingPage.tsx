'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowUpRight, Search, Bot, Mail, Reply, CalendarDays, FileSpreadsheet,
  ShieldCheck, CheckCircle2, Sparkles, Globe, Zap,
  Terminal, Loader2, Lock,
} from 'lucide-react';
import { SmoothScroll } from './landing/SmoothScroll';

// Your website form API key (Web3Forms access key)
const WEB3FORMS_ACCESS_KEY = 'af71a9aa-dfeb-4439-a91b-afa7bc2e17d8';
const ACCESS_FLAG = 'relay_access_granted';

const STEPS = [
  { icon: Search, label: 'Discover', text: 'Search Google across your target countries and keywords, crawl the results, and pull verified business emails.' },
  { icon: Bot, label: 'Understand', text: 'AI reads each website, builds grounded context, and drafts a personal email tailored to that prospect.' },
  { icon: Mail, label: 'Reach out', text: 'Send from your own Gmail with sending-limit guardrails, then track every open and click.' },
  { icon: CalendarDays, label: 'Convert', text: 'Monitor replies, detect meeting intent, share a Calendly link, and follow up automatically.' },
];

// End-to-end pipeline told as a scroll-triggered slide deck. Every capability
// from the old feature grid is folded into one of these six stages so the
// section reads as one continuous run: initial setup → booked meeting.
const JOURNEY = [
  { icon: Globe, label: 'Connect', title: 'Point Relay at your market', text: 'Connect your Gmail over secure Google OAuth and tell Relay the countries, industries and keywords you sell into. That is the whole setup — no lists to import.', tags: ['Secure Google OAuth', 'Target countries & keywords', 'Test mode & QA'] },
  { icon: Search, label: 'Discover', title: 'It finds and verifies real leads', text: 'Relay searches Google across your market, crawls the results and extracts business emails — each address classified valid, duplicate or invalid and de-duplicated before it ever reaches you.', tags: ['Live Google prospecting', 'Verified email extraction', 'Auto de-duplicated'] },
  { icon: Sparkles, label: 'Understand', title: 'AI reads each site and writes the email', text: 'Every prospect gets a grounded, personal email generated from what actually matters on their own website — never a mail-merge template.', tags: ['Per-lead website analysis', 'Grounded AI copy', 'Drafted into your Sheet'] },
  { icon: Mail, label: 'Reach out', title: 'Sends from your inbox, safely', text: 'Emails go out from your own Gmail with sending-limit guardrails that auto-pause before your account is ever at risk — and every open and click is tracked.', tags: ['Gmail-native sending', 'Sending-limit guardrails', 'Open & click tracking'] },
  { icon: Reply, label: 'Convert', title: 'Replies become booked meetings', text: 'Your inbox is polled every 30 seconds. AI spots buying intent in a reply, drops in a single-use Calendly link, and nudges quiet leads with automated follow-ups.', tags: ['30s reply monitoring', 'Meeting detection + Calendly', '3× follow-up cadence'] },
  { icon: FileSpreadsheet, label: 'Track', title: 'Everything lands in one Sheet', text: 'From the first search to the booked call, every lead, status, reply and next action lives in your Google Sheet — driven from a realtime control room you can pause or run hands-off.', tags: ['Google Sheets source of truth', 'Realtime control room', 'Auto or manual pipeline'] },
];

const PRICING = [
  {
    name: 'Starter', price: '$49', cadence: '/month',
    tagline: 'For solo founders testing outreach.', highlight: false,
    features: ['1 connected Gmail account', 'Up to 500 new leads / month', 'AI email generation & Sheets CRM', 'Reply monitoring (30s polling)', 'Open & click tracking', 'Email support'],
  },
  {
    name: 'Growth', price: '$149', cadence: '/month',
    tagline: 'For teams scaling a real pipeline.', highlight: true,
    features: ['3 connected Gmail accounts', 'Up to 5,000 new leads / month', 'Automated follow-ups (3× cadence)', 'Meeting detection + Calendly booking', 'Sending-limit guardrails', 'Priority support'],
  },
  {
    name: 'Scale', price: '$399', cadence: '/month',
    tagline: 'For agencies running many clients.', highlight: false,
    features: ['Unlimited Gmail accounts', '25,000+ new leads / month', 'Automatic pipeline orchestration', 'Test mode, QA & multi-campaign control', 'Dedicated onboarding & SLA', 'Everything in Growth'],
  },
];

// Numeric targets for the count-up stat band (suffix rendered as a sibling node).
const STAT_BAND = [
  { value: 1240, suffix: '+', label: 'Leads sourced in a single run' },
  { value: 4, suffix: ' stages', label: 'Discover → understand → reach → convert' },
  { value: 30, suffix: 's', label: 'Reply-detection polling loop' },
  { value: 3, suffix: '×', label: 'Automated follow-up cadence' },
];

const BENEFITS = [
  { icon: Search, text: 'Live Google prospecting' },
  { icon: Bot, text: 'AI-written, per-lead emails' },
  { icon: Mail, text: 'Sends from your own Gmail' },
  { icon: CalendarDays, text: 'Books the meeting for you' },
];

const MARQUEE = [
  'Google Search', 'Gmail', 'Google Sheets', 'Calendly', 'AI personalization',
  'Reply detection', 'Meeting intent', 'Follow-up cadence', 'Open tracking',
  'Click tracking', 'Deliverability guardrails', 'Realtime control room',
];

const PROOF = ['No lists to buy', 'Your domain, your reputation', 'Invite-based rollout'];

// Panels for the horizontally-pinned "one run" showcase (scroll-scrubbed on desktop).
const SHOWCASE = [
  { icon: Search, stat: '1,240', label: 'leads sourced', text: 'From a single overnight run across your target countries and keywords — no lists bought.', img: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=800&q=60' },
  { icon: Sparkles, stat: '512', label: 'emails written', text: 'Each one grounded in what actually matters on the prospect’s own website.', img: 'https://images.unsplash.com/photo-1450101499163-c8848c66ca85?auto=format&fit=crop&w=800&q=60' },
  { icon: CalendarDays, stat: '9', label: 'meetings booked', text: 'AI spotted buying intent in replies and dropped in a single-use Calendly link.', img: 'https://images.unsplash.com/photo-1517048676732-d65bc937f952?auto=format&fit=crop&w=800&q=60' },
  { icon: ShieldCheck, stat: '100%', label: 'verified', text: 'Every address classified valid, duplicate or invalid before it ever reached you.', img: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=800&q=60' },
  { icon: FileSpreadsheet, stat: '1', label: 'source of truth', text: 'Every lead, status, reply and next action lives in your Google Sheet.', img: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=800&q=60' },
];

export function LandingPage({ onStart }: { onStart: () => void }) {
  const rootRef = useRef<HTMLElement>(null);
  const [accessGranted, setAccessGranted] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  // Client-only: read any prior access flag.
  useEffect(() => {
    try {
      if (localStorage.getItem(ACCESS_FLAG) === '1') setAccessGranted(true);
    } catch {
      /* localStorage may be unavailable (private mode) — ignore */
    }
  }, []);

  // Master GSAP effect — dynamically imported, gated behind prefers-reduced-motion
  // via gsap.matchMedia so it fully self-reverts. Scoped to this landing page only.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let cancelled = false;
    let mm: ReturnType<typeof import('gsap').gsap.matchMedia> | undefined;

    (async () => {
      try {
        const [{ gsap }, { ScrollTrigger }, { SplitText }] = await Promise.all([
          import('gsap'),
          import('gsap/ScrollTrigger'),
          import('gsap/SplitText'),
        ]);
        if (cancelled || !rootRef.current) return;

        gsap.registerPlugin(ScrollTrigger, SplitText);

        // Fonts must be ready before SplitText measures glyph widths.
        try { await document.fonts?.ready; } catch { /* fonts API optional */ }
        if (cancelled || !rootRef.current) return;

        mm = gsap.matchMedia();

      // Reduced motion: no animation, just make content visible and fill final counts.
      mm.add('(prefers-reduced-motion: reduce)', () => {
        root.classList.remove('relay-preload');
        root.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
          const target = Number(el.getAttribute('data-count')) || 0;
          if (el.firstChild) el.firstChild.nodeValue = target.toLocaleString();
        });
      });

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const q = gsap.utils.selector(root);
        root.classList.remove('relay-preload');
        // --- Hero entrance timeline (block-level reveal) ---
        const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        tl.from(q('[data-hero-eyebrow]'), { y: 20, opacity: 0, duration: 0.6 })
          .from(q('[data-hero-head]'), { y: 30, opacity: 0, duration: 0.75 }, '-=0.35')
          .from(q('[data-hero-copy]'), { y: 24, opacity: 0, duration: 0.7 }, '-=0.45')
          .from(q('[data-hero-art]'), { y: 44, opacity: 0, scale: 0.96, duration: 0.9 }, '-=0.55');

        // --- Hero automation-map parallax (scrubbed) ---
        const canvas = root.querySelector('.hero-canvas');
        if (canvas) {
          gsap.to(canvas, {
            yPercent: 18,
            ease: 'none',
            scrollTrigger: { trigger: '[data-hero]', start: 'top top', end: 'bottom top', scrub: true },
          });
        }

        // --- SplitText word reveals on every [data-split] ---
        const splits: InstanceType<typeof SplitText>[] = [];
        q('[data-split]').forEach((el) => {
          const split = new SplitText(el as HTMLElement, { type: 'words', wordsClass: 'split-word' });
          splits.push(split);
          gsap.from(split.words, {
            yPercent: 115,
            opacity: 0,
            duration: 0.8,
            ease: 'power4.out',
            stagger: 0.045,
            scrollTrigger: { trigger: el, start: 'top 85%', once: true },
          });
        });

        // --- Generic reveal-on-scroll ---
        q('[data-reveal]').forEach((el) => {
          gsap.from(el, {
            y: 32,
            opacity: 0,
            duration: 0.8,
            ease: 'power3.out',
            scrollTrigger: { trigger: el, start: 'top 88%', once: true },
          });
        });

        // --- Count-ups: write into the number text node, keep the suffix sibling ---
        q('[data-count]').forEach((el) => {
          const node = el.firstChild;
          const target = Number(el.getAttribute('data-count')) || 0;
          const proxy = { v: 0 };
          gsap.to(proxy, {
            v: target,
            duration: 1.6,
            ease: 'power2.out',
            scrollTrigger: { trigger: el, start: 'top 90%', once: true },
            onUpdate: () => { if (node) node.nodeValue = Math.round(proxy.v).toLocaleString(); },
          });
        });

        // --- How it works: scrubbed progress bar + active-step tracking ---
        const flow = root.querySelector('[data-flow]');
        if (flow) {
          const fill = flow.querySelector('[data-flow-progress]');
          if (fill) {
            gsap.fromTo(
              fill,
              { scaleX: 0 },
              { scaleX: 1, ease: 'none', scrollTrigger: { trigger: flow, start: 'top 55%', end: 'bottom 75%', scrub: true } },
            );
          }
          const current = flow.querySelector('[data-flow-current]');
          const currentLabel = flow.querySelector('[data-flow-current-label]');
          q('[data-flow-step]').forEach((step, i) => {
            ScrollTrigger.create({
              trigger: step,
              start: 'top 65%',
              end: 'bottom 65%',
              toggleClass: { targets: step, className: 'is-active' },
              onToggle: (self) => {
                if (self.isActive) {
                  if (current) current.textContent = String(i + 1).padStart(2, '0');
                  if (currentLabel) currentLabel.textContent = step.getAttribute('data-flow-label') || '';
                }
              },
            });
          });
        }
        // --- Magnetic buttons via gsap.quickTo (transform owned by GSAP here) ---
        const cleanups: Array<() => void> = [];
        q('[data-magnetic]').forEach((el) => {
          const node = el as HTMLElement;
          const xTo = gsap.quickTo(node, 'x', { duration: 0.4, ease: 'power3' });
          const yTo = gsap.quickTo(node, 'y', { duration: 0.4, ease: 'power3' });
          const onMove = (e: PointerEvent) => {
            const r = node.getBoundingClientRect();
            xTo((e.clientX - (r.left + r.width / 2)) * 0.3);
            yTo((e.clientY - (r.top + r.height / 2)) * 0.4);
          };
          const onLeave = () => { xTo(0); yTo(0); };
          node.addEventListener('pointermove', onMove);
          node.addEventListener('pointerleave', onLeave);
          cleanups.push(() => {
            node.removeEventListener('pointermove', onMove);
            node.removeEventListener('pointerleave', onLeave);
          });
        });

        // matchMedia scope cleanup: revert splits + detach magnetic listeners.
        return () => {
          splits.forEach((s) => s.revert());
          cleanups.forEach((fn) => fn());
        };
      }, root);

      // Horizontal pinned showcase — desktop + motion only; mobile/reduced-motion
      // fall back to the native horizontal swipe defined in CSS.
      mm.add('(prefers-reduced-motion: no-preference) and (min-width: 1024px)', () => {
        const section = root.querySelector<HTMLElement>('[data-hscroll]');
        const track = root.querySelector<HTMLElement>('[data-hscroll-track]');
        if (!section || !track) return;

        section.classList.add('is-pinned');
        const distance = () => Math.max(0, track.scrollWidth - window.innerWidth);

        gsap.to(track, {
          x: () => -distance(),
          ease: 'none',
          scrollTrigger: {
            trigger: section,
            start: 'top top',
            end: () => `+=${distance()}`,
            pin: true,
            scrub: 1,
            anticipatePin: 1,
            invalidateOnRefresh: true,
          },
        });

        return () => {
          section.classList.remove('is-pinned');
          gsap.set(track, { clearProps: 'transform' });
        };
      }, root);

      // Journey slide deck — desktop + motion only: pin the stage and crossfade
      // one stage-slide into the next as the user scrolls. Mobile / reduced-motion
      // keep the plain stacked list defined in CSS.
      mm.add('(prefers-reduced-motion: no-preference) and (min-width: 1024px)', () => {
        const section = root.querySelector<HTMLElement>('[data-journey]');
        const pin = root.querySelector<HTMLElement>('[data-journey-pin]');
        const slides = gsap.utils.toArray<HTMLElement>(root.querySelectorAll('[data-journey-slide]'));
        const railItems = gsap.utils.toArray<HTMLElement>(root.querySelectorAll('[data-journey-rail]'));
        const bar = root.querySelector<HTMLElement>('[data-journey-progress]');
        if (!section || !pin || slides.length < 2) return;

        const n = slides.length;
        section.classList.add('is-slides');
        // Give the section a deterministic scroll runway. The stage itself is
        // CSS-sticky, so no generated pin spacer can overlap the next section or
        // become stale after fonts or responsive content changes the page layout.
        section.style.setProperty('--journey-scroll', `${100 + (n - 1) * 85}vh`);
        gsap.set(slides, { autoAlpha: 0, yPercent: 6 });
        gsap.set(slides[0], { autoAlpha: 1, yPercent: 0 });

        const setActive = (idx: number) => {
          railItems.forEach((it, k) => it.classList.toggle('is-active', k === idx));
        };
        setActive(0);

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: section,
            start: 'top top',
            end: 'bottom bottom',
            scrub: 1,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
              setActive(Math.min(n - 1, Math.round(self.progress * (n - 1))));
              if (bar) gsap.set(bar, { scaleX: self.progress });
            },
          },
        });
        for (let i = 1; i < n; i++) {
          tl.to(slides[i - 1], { autoAlpha: 0, yPercent: -6, duration: 0.6, ease: 'power2.inOut' })
            .to(slides[i], { autoAlpha: 1, yPercent: 0, duration: 0.6, ease: 'power2.out' }, '<0.12');
        }

        // Web fonts load asynchronously, so refresh
        // once the complete deck has contributed its measurements.
        requestAnimationFrame(() => ScrollTrigger.refresh());

        return () => {
          tl.scrollTrigger?.kill();
          tl.kill();
          section.classList.remove('is-slides');
          section.style.removeProperty('--journey-scroll');
          railItems.forEach((it) => it.classList.remove('is-active'));
          gsap.set(slides, { clearProps: 'all' });
          if (bar) gsap.set(bar, { clearProps: 'transform' });
        };
      }, root);
      } catch {
        // GSAP/plugins failed to load — never leave hero content hidden.
        root.classList.remove('relay-preload');
      }
    })();

    return () => {
      cancelled = true;
      mm?.revert();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatus('loading');
    setErrorMsg('');
    const form = e.currentTarget;
    const data = new FormData(form);
    data.append('access_key', WEB3FORMS_ACCESS_KEY);
    data.append('subject', 'New Relay access request');
    data.append('from_name', 'Relay Landing');
    try {
      const res = await fetch('https://api.web3forms.com/submit', { method: 'POST', body: data });
      const json = await res.json();
      if (json.success) {
        setStatus('success');
        form.reset();
      } else {
        setStatus('error');
        setErrorMsg(json.message || 'Something went wrong. Please try again.');
      }
    } catch {
      setStatus('error');
      setErrorMsg('Network error — please check your connection and try again.');
    }
  };

  const scrollToAccess = () => {
    document.getElementById('access')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const primaryCta = () => (accessGranted ? onStart() : scrollToAccess());

  return (
    <main
      ref={rootRef}
      className="relay-landing relay-preload min-h-screen bg-[#f4f1e9] text-[#17221f] antialiased selection:bg-[#e8f1b5] selection:text-[#17221f]"
    >
      <SmoothScroll />

      {/* NAV */}
      <header className="sticky top-0 z-50 border-b border-[color:var(--relay-line)] bg-[#f4f1e9]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <a href="#top" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#17221f] text-[#e8f1b5]">
              <Zap className="h-4 w-4" strokeWidth={2.4} />
            </span>
            Relay
          </a>
          <nav className="hidden items-center gap-8 text-sm text-[color:var(--relay-muted)] md:flex">
            <a href="#workflow" className="transition-colors hover:text-[#17221f]">How it works</a>
            <a href="#features" className="transition-colors hover:text-[#17221f]">Features</a>
            <a href="#pricing" className="transition-colors hover:text-[#17221f]">Pricing</a>
          </nav>
          <div className="flex items-center gap-3">
            <button
              onClick={onStart}
              className="hidden text-sm font-medium text-[color:var(--relay-muted)] transition-colors hover:text-[#17221f] sm:inline-flex"
            >
              Sign in
            </button>
            <button
              onClick={primaryCta}
              data-magnetic
              className="inline-flex items-center gap-1.5 rounded-full bg-[#17221f] px-4 py-2 text-sm font-medium text-[#f4f1e9] shadow-sm transition-shadow hover:shadow-lg"
            >
              {accessGranted ? 'Open Relay' : 'Request access'}
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>
      {/* HERO */}
      <section data-hero id="top" className="relative overflow-hidden">
        <div className="hero-aurora" aria-hidden="true" />
        <div className="hero-canvas" aria-hidden="true">
          <div className="hero-network">
            <svg viewBox="0 0 620 520" fill="none" role="presentation">
              <path className="hero-network-line line-a" d="M72 142C180 142 177 258 288 258S396 135 548 135" />
              <path className="hero-network-line line-b" d="M80 382C190 382 193 258 288 258S403 386 552 386" />
              <path className="hero-network-line line-c" d="M288 258V70M288 258V454" />
              <circle className="hero-network-pulse pulse-a" cx="72" cy="142" r="5" />
              <circle className="hero-network-pulse pulse-b" cx="80" cy="382" r="5" />
            </svg>
            <div className="hero-network-node node-search"><Search className="h-5 w-5" /><span>Find leads</span></div>
            <div className="hero-network-node node-ai"><Sparkles className="h-5 w-5" /><span>AI writes</span></div>
            <div className="hero-network-node node-mail"><Mail className="h-5 w-5" /><span>Gmail sends</span></div>
            <div className="hero-network-node node-sheet"><FileSpreadsheet className="h-5 w-5" /><span>Sheet updates</span></div>
            <div className="hero-network-core"><Zap className="h-7 w-7" /><span>Relay</span></div>
          </div>
        </div>

        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-16 sm:px-8 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8 lg:pb-28 lg:pt-28">
          <div className="min-w-0">
            <div
              data-hero-eyebrow
              className="inline-flex items-center gap-2 rounded-full border border-[color:var(--relay-line-strong)] bg-[#f4f1e9]/70 px-3 py-1 text-xs font-medium tracking-wide text-[color:var(--relay-moss)] backdrop-blur"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI outreach, end to end
            </div>

            <h1
              data-hero-head
              className="mt-5 text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl"
            >
              Find the leads, write the emails,{' '}
              <span className="text-[#66825e]">book the meetings</span> — on autopilot.
            </h1>

            <div data-hero-copy className="mt-6 max-w-xl">
              <p className="text-lg leading-relaxed text-[color:var(--relay-muted)]">
                Relay searches Google for real businesses, reads their sites, drafts a personal
                email for each one, sends it from your own Gmail, and follows up until the call is
                booked. Your Google Sheet stays the single source of truth.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  onClick={primaryCta}
                  data-magnetic
                  className="inline-flex items-center gap-2 rounded-full bg-[#17221f] px-6 py-3 text-sm font-semibold text-[#f4f1e9] shadow-sm transition-shadow hover:shadow-xl"
                >
                  {accessGranted ? 'Open Relay' : 'Request early access'}
                  <ArrowUpRight className="h-4 w-4" />
                </button>
                <a
                  href="#workflow"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#17221f] underline-offset-4 hover:underline"
                >
                  See how it works
                </a>
              </div>

              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[color:var(--relay-muted)]">
                {PROOF.map((p) => (
                  <li key={p} className="inline-flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#66825e]" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Product card — layered over the automation map */}
          <div data-hero-art className="min-w-0">
            <div className="rounded-2xl border border-[color:var(--relay-line-strong)] bg-[#f4f1e9]/80 p-5 shadow-[0_24px_60px_-32px_rgba(23,34,31,0.55)] backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-[color:var(--relay-line)] pb-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Terminal className="h-4 w-4 text-[#66825e]" />
                  Campaign · Live
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8f1b5] px-2.5 py-1 text-xs font-medium text-[#17221f]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#66825e]" />
                  Running
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {STEPS.map((s, i) => (
                  <div
                    key={s.label}
                    className="flex items-center gap-3 rounded-xl border border-[color:var(--relay-line)] bg-[#f4f1e9] px-3 py-2.5"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#17221f] text-[#e8f1b5]">
                      <s.icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{s.label}</p>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-[color:var(--relay-line-strong)]">
                        <span
                          className="block h-full rounded-full bg-gradient-to-r from-[#9fbe80] to-[#e8f1b5]"
                          style={{ width: `${[100, 82, 61, 34][i]}%` }}
                        />
                      </div>
                    </div>
                    {i === 0 ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#66825e]" />
                    ) : (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[color:var(--relay-muted)]" />
                    )}
                  </div>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                {[
                  { k: 'Leads', v: '1,240' },
                  { k: 'Sent', v: '512' },
                  { k: 'Replies', v: '37' },
                ].map((m) => (
                  <div key={m.k} className="rounded-xl bg-[#17221f] px-2 py-3 text-[#f4f1e9]">
                    <p className="text-lg font-semibold">{m.v}</p>
                    <p className="text-[11px] uppercase tracking-wide text-[color:var(--relay-muted-dark)]">{m.k}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* BENEFITS STRIP — Framer Motion owns these (no GSAP data-attrs here) */}
      <section className="border-y border-[color:var(--relay-line)] bg-[#e9e8dc]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="mx-auto grid max-w-6xl grid-cols-2 gap-px px-5 py-1 sm:px-8 lg:grid-cols-4"
        >
          {BENEFITS.map((b) => (
            <motion.div
              key={b.text}
              whileHover={{ y: -3 }}
              transition={{ type: 'spring', stiffness: 300, damping: 20 }}
              className="flex items-center gap-3 px-2 py-6"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f4f1e9] text-[#66825e]">
                <b.icon className="h-5 w-5" />
              </span>
              <span className="text-sm font-medium leading-snug">{b.text}</span>
            </motion.div>
          ))}
        </motion.div>
      </section>

      {/* MARQUEE / TICKER */}
      <section className="bg-[#17221f] py-6 text-[#f4f1e9]">
        <div className="marquee">
          <div className="marquee-track">
            {[...MARQUEE, ...MARQUEE].map((item, i) => (
              <span
                key={`${item}-${i}`}
                className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[color:var(--relay-line-dark)] px-4 py-1.5 text-sm text-[color:var(--relay-muted-dark)]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#9fbe80]" />
                {item}
              </span>
            ))}
          </div>
        </div>
      </section>
      {/* STAT BAND — count-ups on dark surface */}
      <section className="bg-[#17221f] text-[#f4f1e9]">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="stat-band overflow-hidden rounded-2xl border border-[color:var(--relay-line-dark)]">
            {STAT_BAND.map((s) => (
              <div key={s.label} className="bg-[#17221f] px-6 py-10 text-center sm:text-left">
                <p className="stat-num text-4xl font-semibold tracking-tight sm:text-5xl">
                  <span data-count={s.value}>0</span>
                  <span>{s.suffix}</span>
                </p>
                <p className="mt-2 text-sm text-[color:var(--relay-muted-dark)]">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      {/* HOW IT WORKS — sticky visual + scroll-tracked steps */}
      <section id="workflow" data-flow className="mx-auto max-w-6xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="flow-grid">
          <div className="flow-visual">
            <p className="text-sm font-medium uppercase tracking-widest text-[color:var(--relay-moss)]">
              How it works
            </p>
            <h2 data-split className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              Four stages, fully automated.
            </h2>
            <p className="mt-4 max-w-md text-[color:var(--relay-muted)]">
              Watch the pipeline move from a blank sheet to a booked call. Run it hands-off, or drive
              every stage yourself in manual mode.
            </p>

            <div className="mt-8 flex items-baseline gap-4">
              <span data-flow-current className="text-5xl font-semibold tabular-nums text-[#17221f]">01</span>
              <span data-flow-current-label className="text-lg font-medium text-[color:var(--relay-muted)]">
                Discover
              </span>
            </div>
            <div className="flow-bar mt-4 max-w-md">
              <div data-flow-progress className="flow-bar-fill" />
            </div>

            <button
              onClick={primaryCta}
              data-magnetic
              className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#17221f] px-6 py-3 text-sm font-semibold text-[#f4f1e9] shadow-sm transition-shadow hover:shadow-xl"
            >
              {accessGranted ? 'Open Relay' : 'Request access'}
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-5">
            {STEPS.map((s, i) => (
              <div
                key={s.label}
                data-flow-step
                data-flow-label={s.label}
                className="flow-step rounded-2xl border border-[color:var(--relay-line-strong)] bg-[#f4f1e9] p-6"
              >
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#17221f] text-[#e8f1b5]">
                    <s.icon className="h-5 w-5" />
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-semibold tabular-nums text-[color:var(--relay-moss)]">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <h3 className="text-lg font-semibold">{s.label}</h3>
                  </div>
                </div>
                <p className="mt-3 leading-relaxed text-[color:var(--relay-muted)]">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      {/* THE JOURNEY — scroll-triggered slide deck: initial setup → booked call.
         Desktop pins the stage and crossfades slides; mobile stacks them. */}
      <section id="features" data-journey className="journey border-t border-[color:var(--relay-line-dark)] bg-[#17221f] text-[#f4f1e9]">
        <div data-journey-pin className="journey-pin mx-auto max-w-6xl px-5 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-sm font-medium uppercase tracking-widest text-[#9fbe80]">
              Everything Relay does
            </p>
            <h2 data-split className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              The whole engine, stage by stage.
            </h2>
            <p data-reveal className="mt-4 max-w-xl text-[color:var(--relay-muted-dark)]">
              From an empty sheet to a booked call — six stages, one continuous run. Every stage feeds
              the next and writes back to your Google Sheet.
            </p>
          </div>

          <div className="journey-grid mt-10">
            <aside className="journey-rail">
              <ol className="space-y-1">
                {JOURNEY.map((s, i) => (
                  <li key={s.label}>
                    <div data-journey-rail className="journey-rail-item flex items-center gap-3 rounded-xl px-3 py-2">
                      <span className="journey-rail-num text-sm font-semibold tabular-nums">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="text-sm font-medium">{s.label}</span>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="journey-rail-track mt-5">
                <div data-journey-progress className="flow-bar-fill" />
              </div>
            </aside>
            <div className="journey-slides">
              {JOURNEY.map((s, i) => (
                <article
                  key={s.label}
                  data-journey-slide
                  className="journey-slide rounded-3xl border border-[color:var(--relay-line-dark)] bg-[#0f1613] p-8 sm:p-10"
                >
                  <div className="flex items-center justify-between">
                    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#17221f] text-[#e8f1b5]">
                      <s.icon className="h-7 w-7" />
                    </span>
                    <span className="text-xs font-semibold uppercase tracking-widest text-[#9fbe80]">
                      {s.label}
                    </span>
                  </div>
                  <p className="mt-6 text-6xl font-semibold tabular-nums tracking-tight sm:text-7xl">
                    <span className="stat-num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="text-[color:var(--relay-muted)]"> / {String(JOURNEY.length).padStart(2, '0')}</span>
                  </p>
                  <h3 className="mt-4 text-2xl font-semibold leading-tight sm:text-3xl">{s.title}</h3>
                  <p className="mt-3 max-w-xl leading-relaxed text-[color:var(--relay-muted-dark)]">{s.text}</p>
                  <ul className="mt-6 flex flex-wrap gap-2">
                    {s.tags.map((t) => (
                      <li
                        key={t}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--relay-line-dark)] bg-[#17221f] px-3 py-1 text-xs font-medium text-[color:var(--relay-muted-dark)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#9fbe80]" />
                        {t}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>
      {/* HORIZONTAL SHOWCASE — pinned + scroll-scrubbed on desktop, native swipe elsewhere */}
      <section data-hscroll className="hscroll bg-[#17221f] py-20 text-[#f4f1e9]">
        <div className="hscroll-inner" data-hscroll-track>
          {/* lead panel */}
          <div className="hscroll-panel">
            <div className="flex h-full flex-col justify-center">
              <p className="text-sm font-medium uppercase tracking-widest text-[#9fbe80]">
                One run, end to end
              </p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                What a single Relay run looks like.
              </h2>
              <p className="mt-4 max-w-sm text-[color:var(--relay-muted-dark)]">
                Scroll across a real pipeline — from the first Google search to the meeting on your
                calendar.
              </p>
              <span className="mt-6 inline-flex items-center gap-2 text-sm text-[color:var(--relay-muted-dark)]">
                <ArrowUpRight className="h-4 w-4 rotate-45" />
                Keep scrolling
              </span>
            </div>
          </div>

          {SHOWCASE.map((s, i) => (
            <div key={s.label} className="hscroll-panel">
              <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-3xl border border-[color:var(--relay-line-dark)] bg-[#0f1613] p-8">
                {/* internet image (Unsplash) sits behind the content, dimmed + gradient-masked */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={s.img}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  className="showcase-img pointer-events-none absolute inset-0 h-full w-full object-cover opacity-40"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0f1613] via-[#0f1613]/85 to-[#0f1613]/25" />
                <div className="relative z-10 flex items-center justify-between">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#17221f]/80 text-[#e8f1b5] backdrop-blur-sm">
                    <s.icon className="h-6 w-6" />
                  </span>
                  <span className="text-sm tabular-nums text-[color:var(--relay-muted-dark)]">
                    {String(i + 1).padStart(2, '0')} / {String(SHOWCASE.length).padStart(2, '0')}
                  </span>
                </div>
                <div className="relative z-10">
                  <p className="stat-num text-6xl font-semibold tracking-tight">{s.stat}</p>
                  <p className="mt-1 text-lg font-medium capitalize text-[#f4f1e9]">{s.label}</p>
                  <p className="mt-4 leading-relaxed text-[color:var(--relay-muted-dark)]">{s.text}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
      {/* PRICING */}
      <section id="pricing" className="py-24 lg:py-32">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-sm font-medium uppercase tracking-widest text-[color:var(--relay-moss)]">
              Pricing
            </p>
            <h2 data-split className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              Plans that scale with your pipeline.
            </h2>
            <p data-reveal className="mt-4 text-[color:var(--relay-muted)]">
              Every plan includes AI generation, the Sheets CRM, and reply monitoring. Upgrade as
              you add inboxes and volume.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {PRICING.map((p) => (
              <div
                key={p.name}
                data-reveal
                className={`min-w-0 rounded-2xl border p-7 ${
                  p.highlight
                    ? 'border-transparent bg-[#17221f] text-[#f4f1e9] shadow-[0_30px_70px_-40px_rgba(23,34,31,0.7)]'
                    : 'border-[color:var(--relay-line-strong)] bg-[#f4f1e9]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">{p.name}</h3>
                  {p.highlight && (
                    <span className="rounded-full bg-[#e8f1b5] px-2.5 py-1 text-xs font-medium text-[#17221f]">
                      Most popular
                    </span>
                  )}
                </div>
                <p className={`mt-1 text-sm ${p.highlight ? 'text-[color:var(--relay-muted-dark)]' : 'text-[color:var(--relay-muted)]'}`}>
                  {p.tagline}
                </p>
                <p className="mt-5 flex items-baseline gap-1">
                  <span className="text-4xl font-semibold tracking-tight">{p.price}</span>
                  <span className={p.highlight ? 'text-[color:var(--relay-muted-dark)]' : 'text-[color:var(--relay-muted)]'}>
                    {p.cadence}
                  </span>
                </p>
                <button
                  onClick={primaryCta}
                  className={`mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-full px-5 py-3 text-sm font-semibold transition-transform hover:-translate-y-0.5 ${
                    p.highlight
                      ? 'bg-[#e8f1b5] text-[#17221f]'
                      : 'bg-[#17221f] text-[#f4f1e9]'
                  }`}
                >
                  {accessGranted ? 'Open Relay' : 'Request access'}
                  <ArrowUpRight className="h-4 w-4" />
                </button>
                <ul className="mt-6 space-y-3 text-sm">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${p.highlight ? 'text-[#9fbe80]' : 'text-[#66825e]'}`} />
                      <span className={p.highlight ? 'text-[#f4f1e9]' : ''}>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>
      {/* ACCESS FORM */}
      <section id="access" className="bg-[#17221f] py-24 text-[#f4f1e9] lg:py-32">
        <div className="mx-auto max-w-2xl px-5 sm:px-8">
          <div className="text-center">
            <p className="text-sm font-medium uppercase tracking-widest text-[#9fbe80]">
              Request access
            </p>
            <h2 data-split className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              Get on the early-access list.
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-[color:var(--relay-muted-dark)]">
              Relay is rolling out by invitation. Tell us a little about your outreach and our team
              will set up your workspace.
            </p>
          </div>

          <div className="mt-10 rounded-2xl border border-[color:var(--relay-line-dark)] bg-[#0f1613] p-6 sm:p-8">
            {status === 'success' ? (
              <div className="py-6 text-center">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#e8f1b5] text-[#17221f]">
                  <CheckCircle2 className="h-7 w-7" />
                </span>
                <h3 className="mt-5 text-xl font-semibold">Request received 🎉</h3>
                <p className="mx-auto mt-3 max-w-md text-[color:var(--relay-muted-dark)]">
                  Thanks — our team will review your details and reach out shortly to set up your
                  access. Access is granted manually while we finish rolling out, so there&apos;s
                  nothing more to do right now.
                </p>
                <button
                  onClick={onStart}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-[#9fbe80] underline-offset-4 hover:underline"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Already have access? Sign in
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm text-[color:var(--relay-muted-dark)]">Name</span>
                    <input
                      name="name"
                      required
                      autoComplete="name"
                      className="mt-1.5 w-full rounded-xl border border-[color:var(--relay-line-dark)] bg-[#17221f] px-4 py-2.5 text-sm text-[#f4f1e9] outline-none placeholder:text-[color:var(--relay-muted)] focus:border-[#9fbe80]"
                      placeholder="Jane Doe"
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm text-[color:var(--relay-muted-dark)]">Work email</span>
                    <input
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      className="mt-1.5 w-full rounded-xl border border-[color:var(--relay-line-dark)] bg-[#17221f] px-4 py-2.5 text-sm text-[#f4f1e9] outline-none placeholder:text-[color:var(--relay-muted)] focus:border-[#9fbe80]"
                      placeholder="jane@company.com"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="text-sm text-[color:var(--relay-muted-dark)]">Company website</span>
                  <input
                    name="company"
                    className="mt-1.5 w-full rounded-xl border border-[color:var(--relay-line-dark)] bg-[#17221f] px-4 py-2.5 text-sm text-[#f4f1e9] outline-none placeholder:text-[color:var(--relay-muted)] focus:border-[#9fbe80]"
                    placeholder="company.com"
                  />
                </label>
                <label className="block">
                  <span className="text-sm text-[color:var(--relay-muted-dark)]">What are you hoping to automate?</span>
                  <textarea
                    name="message"
                    rows={3}
                    className="mt-1.5 w-full resize-none rounded-xl border border-[color:var(--relay-line-dark)] bg-[#17221f] px-4 py-2.5 text-sm text-[#f4f1e9] outline-none placeholder:text-[color:var(--relay-muted)] focus:border-[#9fbe80]"
                    placeholder="A few words about your outreach…"
                  />
                </label>

                {status === 'error' && (
                  <p className="text-sm text-[#e8b5b5]">{errorMsg}</p>
                )}

                <button
                  type="submit"
                  disabled={status === 'loading'}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#e8f1b5] px-6 py-3 text-sm font-semibold text-[#17221f] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {status === 'loading' ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Sending…</>
                  ) : (
                    <>Request access <ArrowUpRight className="h-4 w-4" /></>
                  )}
                </button>
                <p className="text-center text-xs text-[color:var(--relay-muted)]">
                  No spam. We only use your details to set up access.
                </p>
              </form>
            )}
          </div>
        </div>
      </section>
      {/* FOOTER */}
      <footer className="border-t border-[color:var(--relay-line)] bg-[#f4f1e9]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-10 text-sm text-[color:var(--relay-muted)] sm:flex-row sm:px-8">
          <div className="flex items-center gap-2 font-semibold text-[#17221f]">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-[#17221f] text-[#e8f1b5]">
              <Zap className="h-3.5 w-3.5" strokeWidth={2.4} />
            </span>
            Relay
          </div>
          <p>© {new Date().getFullYear()} Relay. AI outreach, end to end.</p>
          <div className="flex items-center gap-6">
            <a href="#features" className="transition-colors hover:text-[#17221f]">Features</a>
            <a href="#pricing" className="transition-colors hover:text-[#17221f]">Pricing</a>
            <button onClick={onStart} className="transition-colors hover:text-[#17221f]">Sign in</button>
          </div>
        </div>
      </footer>
    </main>
  );
}
