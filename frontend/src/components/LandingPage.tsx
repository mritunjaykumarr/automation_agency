'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, BookOpen, Check, LogIn, Mail } from 'lucide-react';

const SUPPORT = 'support@thedevscales.online';

const STAGES = ['Found on Google', 'Website read', 'Email written', 'Sent from your Gmail', 'Replied'] as const;

const STEPS = [
  { title: 'Find', text: 'Name a kind of business and a country. The desk searches Google for real businesses that match.', sample: 'dentist, United Kingdom: 64 businesses' },
  { title: 'Collect', text: 'It opens each business’s own website and copies the email and phone shown there, then checks every address.', sample: '27 websites read, 19 emails passed' },
  { title: 'Research', text: 'For the leads you pick, the AI reads the website and notes what the business does and what is missing.', sample: '“No online booking, menu is a PDF”' },
  { title: 'Write', text: 'A short email for each lead, built on that research. You can read and edit every one before it goes.', sample: '“Booking button on Oakwood’s homepage”' },
  { title: 'Send and follow up', text: 'Approved emails leave from your Gmail, a few a day. When someone wants to talk, they get your booking link.', sample: '3 replies, 1 call booked' },
];

const SAFETY = [
  ['5 emails a day to start', 'A new Gmail that suddenly sends dozens of cold emails gets flagged. You raise the limit as your account builds a history.'],
  ['A gap between every email', '30 seconds by default, so nothing leaves in one burst.'],
  ['Nothing sends without passing', 'Stock openings, sales phrases, promises, placeholders and emoji are caught and rewritten, or held for you to review.'],
  ['Real addresses only', 'Emails come from the business’s own website. Nothing is guessed, and addresses whose domain can’t receive mail are dropped.'],
  ['An easy way out', 'Every email says they can reply “no”. They are marked not interested and never written to again.'],
  ['Your inbox stays yours', 'Only replies from leads are read. The rest of your Gmail is left exactly as it was.'],
] as const;

function Envelope() {
  const [stage, setStage] = useState(3);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setStage((s) => (s + 1) % STAGES.length), 2400);
    return () => window.clearInterval(id);
  }, []);

  return (
    <figure className="relative">
      <div className="airmail-frame rounded-[10px] p-[7px]" style={{ boxShadow: '0 30px 60px -30px rgba(27,31,39,.45)' }}>
        <div className="rounded-[5px] bg-[#fff] p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4 border-b border-[#DDE0E6] pb-4">
            <div className="min-w-0 text-[13.5px] leading-relaxed text-[#5E6573]">
              <div className="truncate"><span className="inline-block w-16">To</span><span className="text-[#1B1F27]">hello@oakwoodfamilydental.co.uk</span></div>
              <div className="truncate"><span className="inline-block w-16">Subject</span><span className="font-semibold text-[#1B1F27]">Booking button on Oakwood&rsquo;s homepage</span></div>
            </div>
            <div className="postmark hidden shrink-0 sm:flex" aria-hidden="true">
              <span>LEEDS</span>
              <span className="text-[10px]">UK</span>
            </div>
          </div>
          <div className="mt-4 space-y-3 text-[14.5px] leading-[1.6] text-[#262B34]">
            <p>Hi Dr Patel,</p>
            <p>I was looking at Oakwood&rsquo;s site and noticed new patients have to phone to book. Your reviews keep mentioning how easy you are to deal with, and the site could say the same thing.</p>
            <p>I build simple, fast websites for clinics, and a booking button that works on phones is usually the first thing I add. Happy to send two examples if that&rsquo;s useful.</p>
            <p className="text-[#5E6573]">Japjyot Singh<br />The Dev Scales</p>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 flex items-center gap-3 text-[14px] text-[#4A515E]" aria-live="polite">
        <span className="flex gap-1" aria-hidden="true">
          {STAGES.map((s, i) => (
            <span key={s} className={`h-1.5 w-6 rounded-full ${i <= stage ? (i === STAGES.length - 1 ? 'bg-[#1D6E44]' : 'bg-[#23408F]') : 'bg-[#C5CAD3]'}`} style={{ transition: 'background-color .3s' }} />
          ))}
        </span>
        <span>{STAGES[stage]}</span>
      </figcaption>
      <p className="mt-1 text-[12.5px] text-[#848B98]">Example email. Business and names are made up.</p>
    </figure>
  );
}

function MiniStatus() {
  return (
    <div className="rounded-[8px] border border-[#DDE0E6] bg-[#fff]" aria-hidden="true">
      <div className="p-5">
        <div className="text-[15px] font-semibold text-[#1B1F27]">Searching for dentist in United Kingdom</div>
        <div className="mt-0.5 text-[13px] text-[#5E6573]">Reading brightsmiledental.co.uk</div>
        <div className="mt-4 h-[6px] rounded-full bg-[#E4E7EC]"><div className="h-full w-[42%] rounded-full bg-[#23408F]" /></div>
      </div>
      <div className="grid grid-cols-2 border-t border-[#DDE0E6] sm:grid-cols-4">
        {[['Businesses', 64], ['Websites', 27], ['Emails', 19], ['Saved', 23]].map(([l, v], i) => (
          <div key={l} className={`px-4 py-3 ${i % 2 ? 'border-l border-[#DDE0E6]' : ''} ${i >= 2 ? 'border-t border-[#DDE0E6] sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l' : ''}`}>
            <div className="text-[12px] text-[#5E6573]">{l}</div>
            <div className="text-[22px] font-semibold text-[#1B1F27]">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniLeads() {
  const rows: [string, string, string][] = [
    ['Oakwood Family Dental', 'Replied', '#1D6E44'],
    ['Harbour Plumbing', 'Sent', '#1D6E44'],
    ['Leeds Dental Studio', 'Ready to send', '#23408F'],
    ['Northgate Physio', 'Needs review', '#A0600A'],
    ['Maple Accounting', 'New', '#848B98'],
  ];
  return (
    <div className="overflow-hidden rounded-[8px] border border-[#DDE0E6] bg-[#fff]" aria-hidden="true">
      <div className="flex gap-2 border-b border-[#DDE0E6] px-4 py-3 text-[12.5px]">
        {['AI analysis', 'Write emails', 'Send'].map((s, i) => (
          <span key={s} className="rounded-[5px] border border-[#C5CAD3] px-2.5 py-1 text-[#363C47]">{i + 1}. {s}</span>
        ))}
      </div>
      {rows.map(([name, status, color]) => (
        <div key={name} className="flex items-center justify-between gap-3 border-b border-[#EDEFF2] px-4 py-2.5 text-[14px] last:border-0">
          <span className="flex items-center gap-3 text-[#1B1F27]"><span className="h-3.5 w-3.5 rounded-[3px] border border-[#C5CAD3]" />{name}</span>
          <span className="flex items-center gap-1.5 text-[13px] text-[#363C47]"><span className="h-2 w-2 rounded-full" style={{ background: color }} />{status}</span>
        </div>
      ))}
    </div>
  );
}

function MiniReply() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="max-w-[88%] rounded-[8px] border border-[#DDE0E6] bg-[#fff] p-4 text-[14px] leading-relaxed text-[#262B34]">
        <div className="mb-1 text-[12.5px] text-[#5E6573]">Dr Patel, 10:42</div>
        Yes, send them over. Could we have a quick call next week?
      </div>
      <div className="ml-auto max-w-[88%] rounded-[8px] border border-[#D3DCF1] bg-[#F2F5FB] p-4 text-[14px] leading-relaxed text-[#1B3272]">
        <div className="mb-1 text-[12.5px] text-[#4A5E99]">Sent by the desk, 10:42</div>
        Thanks, happy to. Pick any time that suits you here: calendly.com/thedevscales
      </div>
      <div className="flex items-center gap-2 text-[13px] text-[#175937]"><Check className="h-4 w-4" /> Lead marked &ldquo;Meeting link sent&rdquo;, then &ldquo;Booked&rdquo;</div>
    </div>
  );
}

function MiniSheet() {
  return (
    <div className="overflow-hidden rounded-[8px] border border-[#DDE0E6] bg-[#fff] text-[12.5px]" aria-hidden="true">
      <div className="flex items-center gap-2 border-b border-[#DDE0E6] bg-[#F4F5F7] px-3 py-2 text-[#363C47]">
        <span className="h-3 w-3 rounded-[2px] bg-[#1D6E44]" /> Dentists, United Kingdom
      </div>
      <div className="grid grid-cols-[1.4fr_1.6fr_1fr] border-b border-[#DDE0E6] bg-[#FAFBFC] text-[#5E6573]">
        {['Business', 'Email', 'Status'].map((h) => <div key={h} className="border-r border-[#EDEFF2] px-3 py-1.5 last:border-0">{h}</div>)}
      </div>
      {[['Oakwood Family Dental', 'hello@oakwood…', 'Replied'], ['Leeds Dental Studio', 'info@leedsdent…', 'Sent'], ['Bright Smile Dental', 'team@brightsm…', 'Ready']].map((r) => (
        <div key={r[0]} className="grid grid-cols-[1.4fr_1.6fr_1fr] border-b border-[#EDEFF2] text-[#262B34] last:border-0">
          {r.map((c, i) => <div key={i} className="truncate border-r border-[#EDEFF2] px-3 py-1.5 last:border-0">{c}</div>)}
        </div>
      ))}
    </div>
  );
}

export function LandingPage({ onStart }: { onStart: () => void }) {
  const features = [
    {
      title: 'Find leads',
      text: 'Search by business type and country, or one city at a time. Watch it work in plain sentences, pause or stop whenever you like, and run it again later to add only the businesses you don’t have yet.',
      points: ['UK, US and Canada', 'Normal or thorough reading of each website', 'Businesses without an email are kept, with their phone'],
      visual: <MiniStatus />,
    },
    {
      title: 'Pick, research, write, send',
      text: 'Every lead from every search sits in one list. Tick the ones you want and take them through three steps in order. Each status tells you exactly where a lead stands.',
      points: ['Filter by email, phone, no website, ready or sent', 'Edit any email before approving it', 'Send from your Gmail or an address on your own domain'],
      visual: <MiniLeads />,
    },
    {
      title: 'Replies handled for you',
      text: 'The desk watches your inbox for answers from leads. Someone who wants to talk gets your booking link in the same thread. Questions wait for you, and a “no” is respected for good.',
      points: ['Bounces recorded automatically', 'One follow-up after 3 quiet days, when you choose', 'Calendly bookings marked on the lead'],
      visual: <MiniReply />,
    },
    {
      title: 'A Google Sheet for every campaign',
      text: 'Each search becomes a campaign with its own sheet in your Drive: details, research, the email and its status, ready to filter or share. Run each stage by hand, or let them follow on automatically.',
      points: ['Results page: leads per day, sent, replies, meetings', 'Test mode: try it all on your own inbox first', 'Your signature, address and booking link on every email'],
      visual: <MiniSheet />,
    },
  ];

  return (
    <div className="desk min-h-screen w-full bg-[#fff]">
      <div className="airmail" aria-hidden="true" />

      <header className="sticky top-0 z-30 border-b border-[#DDE0E6] bg-[#fff]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <a href="#top" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[5px] bg-[#23408F] text-[15px] font-bold text-[#fff]">D</span>
            <span className="text-[16px] font-semibold text-[#1B1F27]">The Dev Scales</span>
          </a>
          <nav className="flex items-center gap-1 text-[14.5px] sm:gap-2">
            <a href="#how" className="hidden rounded-[5px] px-3 py-2 text-[#363C47] hover:bg-[#F4F5F7] md:inline">How it works</a>
            <a href="#features" className="hidden rounded-[5px] px-3 py-2 text-[#363C47] hover:bg-[#F4F5F7] md:inline">Features</a>
            <a href="/handbook" className="hidden rounded-[5px] px-3 py-2 text-[#363C47] hover:bg-[#F4F5F7] sm:inline">Handbook</a>
            <button type="button" onClick={onStart} className="desk-btn !py-2">Sign in</button>
          </nav>
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[#DDE0E6] bg-[#ECEEF1]">
          <div className="mx-auto grid max-w-[1180px] items-center gap-12 px-5 py-14 sm:px-8 md:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
            <div>
              <h1 className="text-[40px] font-semibold leading-[1.04] tracking-[-0.025em] text-[#1B1F27] sm:text-[54px] lg:text-[60px]">
                Find clients abroad. Write to each one like a person.
              </h1>
              <p className="mt-6 max-w-[54ch] text-[18px] leading-relaxed text-[#4A515E]">
                The outreach desk finds real businesses in the UK, US and Canada, reads their websites, writes a short personal email for each, and sends it from your own Gmail. A few a day, never a blast.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <button type="button" onClick={onStart} className="desk-btn !px-5 !py-3 !text-[15.5px]"><LogIn className="h-4 w-4" /> Sign in with Google</button>
                <a href="/handbook" className="desk-btn-quiet !px-5 !py-3 !text-[15.5px]"><BookOpen className="h-4 w-4" /> Read the handbook</a>
              </div>
              <p className="mt-5 text-[14px] text-[#5E6573]">
                Invite-only. Ask <a className="text-[#23408F] underline underline-offset-2" href={`mailto:${SUPPORT}`}>{SUPPORT}</a> for access.
              </p>
            </div>
            <Envelope />
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-16 border-b border-[#DDE0E6]">
          <div className="mx-auto max-w-[1180px] px-5 py-16 sm:px-8 md:py-24">
            <h2 className="max-w-[22ch] text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[40px]">Five jobs, done in order</h2>
            <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-[#4A515E]">You decide how far each search goes. Stop after collecting, or let it run all the way to sending.</p>
            <ol className="mt-12 grid gap-px overflow-hidden rounded-[10px] border border-[#DDE0E6] bg-[#DDE0E6] sm:grid-cols-2 lg:grid-cols-5">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex flex-col bg-[#fff] p-6">
                  <span className="text-[34px] font-semibold leading-none text-[#23408F]">{i + 1}</span>
                  <h3 className="mt-4 text-[18px] font-semibold text-[#1B1F27]">{step.title}</h3>
                  <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-[#4A515E]">{step.text}</p>
                  <p className="mt-5 border-t border-dashed border-[#C5CAD3] pt-3 text-[13px] text-[#5E6573]">{step.sample}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-16 border-b border-[#DDE0E6] bg-[#F4F5F7]">
          <div className="mx-auto max-w-[1180px] px-5 py-16 sm:px-8 md:py-24">
            <h2 className="max-w-[24ch] text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[40px]">Everything on the desk</h2>
            <div className="mt-14 space-y-16 md:space-y-24">
              {features.map((f, i) => (
                <article key={f.title} className="grid items-center gap-8 md:grid-cols-2 md:gap-14">
                  <div className={i % 2 ? 'md:order-2' : ''}>
                    <h3 className="text-[24px] font-semibold tracking-[-0.01em] text-[#1B1F27] sm:text-[28px]">{f.title}</h3>
                    <p className="mt-3 max-w-[52ch] text-[16.5px] leading-relaxed text-[#4A515E]">{f.text}</p>
                    <ul className="mt-5 space-y-2">
                      {f.points.map((p) => (
                        <li key={p} className="flex gap-2.5 text-[15px] text-[#262B34]"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#23408F]" />{p}</li>
                      ))}
                    </ul>
                  </div>
                  <div className={i % 2 ? 'md:order-1' : ''}>{f.visual}</div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Safety */}
        <section className="bg-[#1B1F27]">
          <div className="mx-auto max-w-[1180px] px-5 py-16 sm:px-8 md:py-24">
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
          <div className="mx-auto grid max-w-[1180px] gap-8 px-5 py-16 sm:px-8 md:grid-cols-[1fr_1.4fr] md:py-20">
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

        {/* Access */}
        <section className="bg-[#ECEEF1]">
          <div className="mx-auto max-w-[1180px] px-5 py-16 sm:px-8 md:py-20">
            <div className="airmail-frame rounded-[10px] p-[7px]">
              <div className="flex flex-col items-start justify-between gap-8 rounded-[5px] bg-[#fff] p-7 sm:p-10 md:flex-row md:items-center">
                <div>
                  <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-[#1B1F27] sm:text-[34px]">Invite-only</h2>
                  <p className="mt-2 max-w-[56ch] text-[16px] leading-relaxed text-[#4A515E]">
                    Only Google accounts the owner approves can sign in. Email us with the account you&rsquo;d like to use and we&rsquo;ll add it.
                  </p>
                </div>
                <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                  <a href={`mailto:${SUPPORT}?subject=${encodeURIComponent('Access to the outreach desk')}`} className="desk-btn justify-center !px-5 !py-3"><Mail className="h-4 w-4" /> {SUPPORT}</a>
                  <button type="button" onClick={onStart} className="desk-btn-quiet justify-center !px-5 !py-3">I have access</button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DDE0E6] bg-[#fff]">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-4 px-5 py-8 text-[14px] text-[#5E6573] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>&copy; {new Date().getFullYear()} The Dev Scales</span>
          <nav className="flex flex-wrap gap-5">
            <a href="/handbook" className="hover:text-[#1B1F27]">Handbook</a>
            <a href="/handbook#privacy" className="hover:text-[#1B1F27]">Data and permissions</a>
            <a href={`mailto:${SUPPORT}`} className="hover:text-[#1B1F27]">{SUPPORT}</a>
            <a href="#top" className="inline-flex items-center gap-1 hover:text-[#1B1F27]"><ArrowDown className="h-3.5 w-3.5 rotate-180" /> Back to top</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
