'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, BookOpen, Download, LogIn, Mail } from 'lucide-react';
import { TOUR } from '../content/tour';

const SUPPORT = 'support@thedevscales.online';
const HANDBOOK_PDF = '/The-Dev-Scales-Handbook.pdf';
const POINTER_COLORS = ['#23408F', '#B42330', '#1D6E44', '#A0600A', '#0E7490', '#7A3E9D'];

const STEPS = [
  { title: 'Find', text: 'Name a kind of business and a country. The desk searches Google for real businesses that match.', sample: 'dentist, United Kingdom: 64 businesses' },
  { title: 'Collect', text: 'It opens each business’s own website and copies the email and phone shown there, then checks every address.', sample: '27 websites read, 19 emails passed' },
  { title: 'Research', text: 'For the leads you pick, the AI reads the website and notes what the business does and what is missing.', sample: '“No online booking, menu is a PDF”' },
  { title: 'Write', text: 'A short email for each lead, built on that research. You can read and edit every one before it goes.', sample: '“Booking button on Oakwood’s homepage”' },
  { title: 'Send and follow up', text: 'Approved emails leave from your Gmail or your own domain, a few a day. Anyone who wants to talk gets your booking link.', sample: '3 replies, 1 call booked' },
];

const FACTS = [
  ['UK, US and Canada', 'Real businesses from Google'],
  ['Your Gmail or your domain', 'Send as support@yourdomain'],
  ['Built-in warm-up', 'Trust before you send'],
  ['Invite-only', 'You choose who signs in'],
];

const SAFETY = [
  ['5 emails a day to start', 'A new Gmail that suddenly sends dozens of cold emails gets flagged. You raise the limit as your account builds a history.'],
  ['A gap between every email', '30 seconds by default, so nothing leaves in one burst.'],
  ['Nothing sends without passing', 'Stock openings, sales phrases, promises, placeholders and emoji are caught and rewritten, or held for you to review.'],
  ['Real addresses only', 'Emails come from the business’s own website. Nothing is guessed, and addresses whose domain can’t receive mail are dropped.'],
  ['An easy way out', 'Every email says they can reply “no”. They are marked not interested and never written to again.'],
  ['Your inbox stays yours', 'Only replies from leads and warm-up emails are read. The rest of your Gmail is left exactly as it was.'],
] as const;

const FAQ = [
  ['Where do the leads come from?', 'From Google results for the business types and countries you choose. The desk opens each business’s own website and keeps the email and phone printed there. It never buys lists and never guesses addresses.'],
  ['Will my emails land in spam?', 'That depends mostly on your domain setup and history. The desk helps with what it controls: a low daily limit, a gap between emails, quality checks on every email, an option to switch off tracking links, and built-in warm-up. Your domain still needs SPF, DKIM and DMARC records; the handbook explains them.'],
  ['Do I need Google Workspace?', 'No. Any Gmail account works. To send from your own domain, add the address in Gmail under Settings, Accounts, Send mail as, then pick it in the desk.'],
  ['What happens when someone replies?', 'The desk notices the reply. If they want to talk, it answers in the same thread with your booking link. A “no” is respected for good, and questions are marked for you to answer yourself.'],
  ['Can my team use it?', 'Yes, by invitation. Owners add Google accounts in Settings. Each person sends from their own Gmail and sees only their own leads.'],
  ['Can I see everything before it is sent?', 'Yes. Every email can be read and edited first, and Test mode sends one to your own inbox so you see exactly what a lead would receive.'],
];

function Frame({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[10px] border border-[#C5CAD3] bg-[#fff] ${className}`} style={{ boxShadow: '0 30px 70px -35px rgba(27,31,39,.55)' }}>
      {children}
    </div>
  );
}

function Pin({ n, show }: { n: number; show: boolean }) {
  if (!show) return null;
  return (
    <span className="mr-1.5 inline-flex h-5 w-5 -translate-y-px items-center justify-center rounded-full align-middle text-[11px] font-bold text-[#fff]" style={{ background: POINTER_COLORS[n - 1] }} aria-hidden="true">{n}</span>
  );
}

function Envelope({ compact = false, pins = false }: { compact?: boolean; pins?: boolean }) {
  return (
    <div className="airmail-frame min-w-0 rounded-[10px] p-[6px]" style={{ boxShadow: '0 24px 50px -24px rgba(27,31,39,.5)' }}>
      <div className={`rounded-[5px] bg-[#fff] ${compact ? 'p-4' : 'p-5 sm:p-7'}`}>
        <div className="flex items-start justify-between gap-4 border-b border-[#DDE0E6] pb-3">
          <div className="min-w-0 text-[13px] leading-relaxed text-[#5E6573]">
            <div className="truncate"><span className="inline-block w-16">From</span><span className="text-[#1B1F27]">support@thedevscales.online</span></div>
            <div className="truncate"><span className="inline-block w-16">To</span><span className="text-[#1B1F27]">hello@oakwoodfamilydental.co.uk</span></div>
            <div className="truncate"><span className="inline-block w-16">Subject</span><Pin n={1} show={pins} /><span className="font-semibold text-[#1B1F27]">Booking button on Oakwood&rsquo;s homepage</span></div>
          </div>
          {!compact && (
            <div className="postmark hidden shrink-0 sm:flex" aria-hidden="true"><span>LEEDS</span><span className="text-[10px]">UK</span></div>
          )}
        </div>
        <div className={`mt-3 space-y-2.5 text-[#262B34] ${compact ? 'text-[13px] leading-[1.55]' : 'text-[14.5px] leading-[1.6]'}`}>
          <p>Hi Dr Patel,</p>
          <p><Pin n={2} show={pins} />I was looking at Oakwood&rsquo;s site and noticed new patients have to phone to book. Your reviews keep mentioning how easy you are to deal with, and the site could say the same thing.</p>
          {!compact && <p><Pin n={3} show={pins} />I build simple, fast websites for clinics, and a booking button that works on phones is usually the first thing I add. Happy to send two examples if that&rsquo;s useful.</p>}
          <p className="text-[#5E6573]"><Pin n={4} show={pins} />Japjyot Singh<br />The Dev Scales</p>
        </div>
      </div>
    </div>
  );
}

function PointerList({ pointers, columns = 2 }: { pointers: { n: number; color: string; label: string }[]; columns?: 1 | 2 }) {
  return (
    <ol className={`grid gap-x-8 gap-y-3 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}>
      {pointers.map((p) => (
        <li key={p.n} className="flex gap-3 text-[15px] leading-snug text-[#262B34]">
          <span className="mt-[-1px] flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-[#fff]" style={{ background: p.color }}>{p.n}</span>
          {p.label}
        </li>
      ))}
    </ol>
  );
}

function Tour() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const item = TOUR[active]!;

  const onKey = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const i = (active + step + TOUR.length) % TOUR.length;
    setActive(i);
    tabs.current[i]?.focus();
  };

  return (
    <div className="mt-12 grid gap-8 lg:grid-cols-[230px_1fr] lg:gap-12">
      <div role="tablist" aria-label="Screens" aria-orientation="vertical" onKeyDown={onKey}
        className="-mx-5 flex gap-1 overflow-x-auto px-5 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {TOUR.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => { tabs.current[i] = el; }}
            type="button"
            role="tab"
            id={`tour-tab-${t.id}`}
            aria-selected={i === active}
            aria-controls="tour-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`shrink-0 rounded-[6px] px-3.5 py-2.5 text-left text-[15px] lg:rounded-l-none lg:border-l-[3px] ${i === active ? 'bg-[#fff] font-semibold text-[#1B3272] lg:border-[#23408F]' : 'text-[#4A515E] hover:bg-[#fff] lg:border-transparent'}`}
          >
            {t.name}
          </button>
        ))}
      </div>

      <div id="tour-panel" role="tabpanel" aria-labelledby={`tour-tab-${item.id}`} className="min-w-0">
        <h3 className="text-[26px] font-semibold leading-tight tracking-[-0.015em] text-[#1B1F27] sm:text-[30px]">{item.title}</h3>
        <p className="mt-3 max-w-[64ch] text-[16.5px] leading-relaxed text-[#4A515E]">{item.text}</p>
        <Frame className="mt-7">
          <Image key={item.id} src={item.image} alt={`${item.name} screen with numbered pointers`} width={item.width} height={item.height} sizes="(min-width: 1024px) 860px, 100vw" className="h-auto w-full" />
        </Frame>
        <div className="mt-6">
          <PointerList pointers={item.pointers} />
        </div>
        <p className="mt-6 text-[13px] text-[#848B98]">Screens shown with example data.</p>
      </div>
    </div>
  );
}

export function LandingPage({ onStart }: { onStart: () => void }) {
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => setYear(new Date().getFullYear()), 0);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="desk min-h-screen w-full bg-[#fff]">
      <div className="airmail" aria-hidden="true" />

      <header className="sticky top-0 z-30 border-b border-[#DDE0E6] bg-[#fff]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <a href="#top" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[5px] bg-[#23408F] text-[15px] font-bold text-[#fff]">D</span>
            <span className="text-[16px] font-semibold text-[#1B1F27]">The Dev Scales</span>
          </a>
          <nav className="flex items-center gap-1 text-[14.5px] sm:gap-1.5">
            {[['#how', 'How it works'], ['#tour', 'Tour'], ['#faq', 'Questions']].map(([href, label]) => (
              <a key={href} href={href} className="hidden rounded-[5px] px-3 py-2 text-[#363C47] hover:bg-[#F4F5F7] md:inline">{label}</a>
            ))}
            <a href="/handbook" className="hidden rounded-[5px] px-3 py-2 text-[#363C47] hover:bg-[#F4F5F7] sm:inline">Handbook</a>
            <button type="button" onClick={onStart} className="desk-btn !py-2">Sign in</button>
          </nav>
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[#DDE0E6] bg-[#ECEEF1]">
          <div className="mx-auto grid max-w-[1200px] items-center gap-14 px-5 pb-16 pt-14 sm:px-8 md:pt-20 lg:grid-cols-[1fr_1.15fr] lg:gap-12 lg:pb-24">
            <div>
              <h1 className="text-[42px] font-semibold leading-[1.03] tracking-[-0.03em] text-[#1B1F27] sm:text-[56px] lg:text-[62px]">
                Find clients abroad. Write to each one like a person.
              </h1>
              <p className="mt-6 max-w-[52ch] text-[18px] leading-relaxed text-[#4A515E]">
                The outreach desk finds real businesses in the UK, US and Canada, reads their websites, writes a short personal email for each, and sends it from your Gmail or your own domain. A few a day, never a blast.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <button type="button" onClick={onStart} className="desk-btn !px-5 !py-3 !text-[15.5px]"><LogIn className="h-4 w-4" /> Sign in with Google</button>
                <a href="#tour" className="desk-btn-quiet !px-5 !py-3 !text-[15.5px]">Take the tour</a>
              </div>
              <p className="mt-5 text-[14px] text-[#5E6573]">
                Invite-only. Ask <a className="text-[#23408F] underline underline-offset-2" href={`mailto:${SUPPORT}`}>{SUPPORT}</a> for access.
              </p>
            </div>

            <div className="relative pb-28 sm:pb-32 lg:pb-16">
              <Frame className="lg:translate-x-6">
                <Image src="/tour/find-leads.webp" alt="The Find leads screen during a search" width={1600} height={1176} priority sizes="(min-width: 1024px) 640px, 100vw" className="h-auto w-full" />
              </Frame>
              <div className="absolute bottom-0 left-0 w-[88%] max-w-[420px] sm:-left-4 lg:-left-10">
                <Envelope compact />
              </div>
            </div>
          </div>

          <div className="border-t border-[#D3D7DE] bg-[#fff]">
            <dl className="mx-auto grid max-w-[1200px] grid-cols-2 px-5 sm:px-8 lg:grid-cols-4">
              {FACTS.map(([title, text], i) => (
                <div key={title} className={`py-5 pr-4 ${i % 2 ? 'border-l border-[#DDE0E6] pl-4 sm:pl-6' : ''} ${i >= 2 ? 'border-t border-[#DDE0E6] lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l lg:pl-6' : ''}`}>
                  <dt className="flex items-center gap-2 text-[15.5px] font-semibold text-[#1B1F27]">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: POINTER_COLORS[i] }} aria-hidden="true" />{title}
                  </dt>
                  <dd className="mt-0.5 text-[14px] text-[#5E6573]">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-16 border-b border-[#DDE0E6]">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 md:py-24">
            <h2 className="max-w-[22ch] text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[42px]">Five jobs, done in order</h2>
            <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-[#4A515E]">You decide how far each search goes. Stop after collecting, or let it run all the way to sending.</p>
            <ol className="mt-12 grid gap-px overflow-hidden rounded-[10px] border border-[#DDE0E6] bg-[#DDE0E6] sm:grid-cols-2 lg:grid-cols-5">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex flex-col bg-[#fff] p-6">
                  <span className="text-[34px] font-semibold leading-none" style={{ color: POINTER_COLORS[i] }}>{i + 1}</span>
                  <h3 className="mt-4 text-[18px] font-semibold text-[#1B1F27]">{step.title}</h3>
                  <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-[#4A515E]">{step.text}</p>
                  <p className="mt-5 border-t border-dashed border-[#C5CAD3] pt-3 text-[13px] text-[#5E6573]">{step.sample}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Tour */}
        <section id="tour" className="scroll-mt-16 border-b border-[#DDE0E6] bg-[#F4F5F7]">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 md:py-24">
            <h2 className="max-w-[24ch] text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[42px]">Every screen, explained</h2>
            <p className="mt-4 max-w-[62ch] text-[17px] leading-relaxed text-[#4A515E]">Pick a screen. The coloured numbers on each one match the notes underneath.</p>
            <Tour />
          </div>
        </section>

        {/* What leads receive */}
        <section className="border-b border-[#DDE0E6]">
          <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 py-16 sm:px-8 md:py-24 lg:grid-cols-[1.1fr_1fr]">
            <Envelope pins />
            <div>
              <h2 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[40px]">What your leads receive</h2>
              <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-[#4A515E]">Short, specific and written to one business. Never a template with the name swapped in.</p>
              <div className="mt-8">
                <PointerList columns={1} pointers={[
                  { n: 1, color: POINTER_COLORS[0]!, label: 'A subject about their business, not about you' },
                  { n: 2, color: POINTER_COLORS[1]!, label: 'Something real from their own website, found by the AI' },
                  { n: 3, color: POINTER_COLORS[2]!, label: 'One clear offer that fits what is missing' },
                  { n: 4, color: POINTER_COLORS[3]!, label: 'Your name, website and booking link, and an easy way to say no' },
                ]} />
              </div>
              <p className="mt-6 text-[13px] text-[#848B98]">Example email. Business and names are made up.</p>
            </div>
          </div>
        </section>

        {/* Safety */}
        <section className="bg-[#1B1F27]">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 md:py-24">
            <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
              <div>
                <h2 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#fff] sm:text-[40px]">Careful with your Gmail and your name</h2>
                <p className="mt-4 max-w-[46ch] text-[16.5px] leading-relaxed text-[#B7BDC8]">Cold email only works if it reaches the inbox and reads like you wrote it. These rules are built in.</p>
              </div>
              <dl className="grid gap-x-10 sm:grid-cols-2">
                {SAFETY.map(([title, text]) => (
                  <div key={title} className="border-t border-[#3A404C] py-5">
                    <dt className="text-[16px] font-semibold text-[#fff]">{title}</dt>
                    <dd className="mt-1.5 text-[14.5px] leading-relaxed text-[#B7BDC8]">{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* Who it suits */}
        <section className="border-b border-[#DDE0E6]">
          <div className="mx-auto grid max-w-[1200px] gap-8 px-5 py-16 sm:px-8 md:grid-cols-[1fr_1.4fr] md:py-20">
            <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#1B1F27] sm:text-[34px]">Works for any local business with a website, or without one</h2>
            <div>
              <p className="text-[16.5px] leading-relaxed text-[#4A515E]">Clinics, trades, shops and services that win customers locally are the easiest to help. A few searches that work well:</p>
              <ul className="mt-5 flex flex-wrap gap-2">
                {['dentist', 'physiotherapist', 'accountant', 'solicitor', 'plumber', 'roofer', 'HVAC contractor', 'beauty salon', 'wedding photographer', 'driving school', 'veterinary clinic', 'plumber in Leeds'].map((k) => (
                  <li key={k} className="rounded-[5px] border border-[#C5CAD3] bg-[#fff] px-3 py-1.5 text-[14px] text-[#262B34]">{k}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-16 border-b border-[#DDE0E6]">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-16 sm:px-8 md:py-24 lg:grid-cols-[1fr_1.7fr]">
            <div>
              <h2 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[40px]">Questions people ask</h2>
              <p className="mt-4 text-[16.5px] leading-relaxed text-[#4A515E]">Everything else is in the <a href="/handbook" className="text-[#23408F] underline underline-offset-2">handbook</a>.</p>
            </div>
            <div className="divide-y divide-[#DDE0E6] border-y border-[#DDE0E6]">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[17px] font-semibold text-[#1B1F27]">
                    {q}
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#C5CAD3] text-[18px] leading-none text-[#23408F] transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                  </summary>
                  <p className="max-w-[68ch] pb-5 text-[15.5px] leading-relaxed text-[#4A515E]">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Access and handbook */}
        <section className="bg-[#ECEEF1]">
          <div className="mx-auto grid max-w-[1200px] gap-6 px-5 py-16 sm:px-8 md:py-20 lg:grid-cols-[1.4fr_1fr]">
            <div className="airmail-frame rounded-[10px] p-[7px]">
              <div className="flex h-full flex-col justify-between gap-8 rounded-[5px] bg-[#fff] p-7 sm:p-10">
                <div>
                  <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-[#1B1F27] sm:text-[34px]">Invite-only</h2>
                  <p className="mt-2 max-w-[52ch] text-[16px] leading-relaxed text-[#4A515E]">
                    Only Google accounts the owner approves can sign in. Email us with the account you&rsquo;d like to use and we&rsquo;ll add it.
                  </p>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <a href={`mailto:${SUPPORT}?subject=${encodeURIComponent('Access to the outreach desk')}`} className="desk-btn justify-center !px-5 !py-3"><Mail className="h-4 w-4" /> {SUPPORT}</a>
                  <button type="button" onClick={onStart} className="desk-btn-quiet justify-center !px-5 !py-3">I have access</button>
                </div>
              </div>
            </div>
            <div className="flex flex-col justify-between gap-6 rounded-[10px] border border-[#DDE0E6] bg-[#fff] p-7 sm:p-10">
              <div>
                <h2 className="text-[24px] font-semibold leading-tight text-[#1B1F27]">The handbook</h2>
                <p className="mt-2 text-[15.5px] leading-relaxed text-[#4A515E]">Every feature with annotated screens and coloured pointers, setup, sending rules, warm-up and fixes. Read it online or keep the PDF.</p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
                <a href={HANDBOOK_PDF} download className="desk-btn justify-center !px-5 !py-3"><Download className="h-4 w-4" /> Download PDF</a>
                <a href="/handbook" className="desk-btn-quiet justify-center !px-5 !py-3"><BookOpen className="h-4 w-4" /> Read online</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DDE0E6] bg-[#fff]">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 py-8 text-[14px] text-[#5E6573] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>&copy; {year ?? ''} The Dev Scales</span>
          <nav className="flex flex-wrap gap-5">
            <a href="/handbook" className="hover:text-[#1B1F27]">Handbook</a>
            <a href={HANDBOOK_PDF} download className="hover:text-[#1B1F27]">Handbook PDF</a>
            <a href="/handbook#privacy" className="hover:text-[#1B1F27]">Data and permissions</a>
            <a href={`mailto:${SUPPORT}`} className="hover:text-[#1B1F27]">{SUPPORT}</a>
            <a href="#top" className="inline-flex items-center gap-1 hover:text-[#1B1F27]"><ArrowDown className="h-3.5 w-3.5 rotate-180" /> Back to top</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
