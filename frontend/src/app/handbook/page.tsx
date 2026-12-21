import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Download } from 'lucide-react';
import { TOUR } from '../../content/tour';

export const metadata: Metadata = {
  title: 'Handbook | The Dev Scales outreach desk',
  description: 'How the outreach desk finds businesses, researches them, writes emails, sends them from your Gmail and tracks replies.',
};

const SUPPORT = 'info@thedevscales.online';

const SECTIONS: { id: string; title: string }[] = [
  { id: 'overview', title: 'How it works' },
  { id: 'access', title: 'Getting access' },
  { id: 'setup', title: 'First-time setup' },
  { id: 'find', title: 'Finding leads' },
  { id: 'leads', title: 'My leads' },
  { id: 'review', title: 'Writing and reviewing emails' },
  { id: 'sending', title: 'Sending' },
  { id: 'replies', title: 'Replies and meetings' },
  { id: 'campaigns', title: 'Campaigns and Google Sheets' },
  { id: 'results', title: 'Results' },
  { id: 'test', title: 'Test mode' },
  { id: 'warmup', title: 'Warm-up' },
  { id: 'team', title: 'Settings and team access' },
  { id: 'privacy', title: 'Your data and Google permissions' },
  { id: 'trouble', title: 'Fixing common problems' },
  { id: 'owner', title: 'For the owner: running the app' },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-[#DDE0E6] pt-10 first:border-0 first:pt-0">
      <h2 className="text-[24px] font-semibold leading-tight tracking-[-0.01em] text-[#1B1F27]">{title}</h2>
      <div className="handbook-prose mt-4">{children}</div>
    </section>
  );
}

function Term({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-dotted border-[#C5CAD3] py-2.5 sm:grid-cols-[190px_1fr] sm:gap-6">
      <dt className="font-semibold text-[#1B1F27]">{name}</dt>
      <dd className="text-[#363C47]">{children}</dd>
    </div>
  );
}

function Shot({ id }: { id: string }) {
  const item = TOUR.find((t) => t.id === id);
  if (!item) return null;
  return (
    <figure className="!my-6">
      <div className="overflow-hidden rounded-[8px] border border-[#C5CAD3]">
        <Image src={item.image} alt={`${item.name} screen with numbered pointers`} width={item.width} height={item.height} sizes="(min-width: 1024px) 760px, 100vw" className="h-auto w-full" />
      </div>
      <ol className="!mt-4 grid list-none gap-x-6 gap-y-2.5 !pl-0 sm:grid-cols-2">
        {item.pointers.map((p) => (
          <li key={p.n} className="!mt-0 flex gap-2.5 text-[14.5px] leading-snug">
            <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-[#fff]" style={{ background: p.color }}>{p.n}</span>
            {p.label}
          </li>
        ))}
      </ol>
    </figure>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="!my-5 rounded-[6px] border-l-4 border-[#23408F] bg-[#F2F5FB] px-4 py-3 text-[15px] text-[#1B3272]">{children}</p>;
}

export default function HandbookPage() {
  return (
    <div className="desk min-h-screen w-full">
      <div className="airmail" aria-hidden="true" />
      <header className="sticky top-0 z-20 border-b border-[#DDE0E6] bg-[#fff]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[5px] bg-[#23408F] text-[15px] font-bold text-[#fff]">D</span>
            <span className="text-[15px] font-semibold text-[#1B1F27]">The Dev Scales <span className="font-normal text-[#5E6573]">Handbook</span></span>
          </Link>
          <nav className="flex items-center gap-2 text-[14px]">
            <Link href="/" className="hidden px-2 text-[#363C47] hover:text-[#1B1F27] sm:inline">Home</Link>
            <a href="/The-Dev-Scales-Handbook.pdf" download className="desk-btn-quiet !py-2"><Download className="h-4 w-4" /><span className="hidden sm:inline">Download PDF</span><span className="sm:hidden">PDF</span></a>
            <Link href="/login" className="desk-btn !py-2">Sign in</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1160px] gap-10 px-5 py-10 sm:px-8 lg:grid-cols-[230px_1fr] lg:py-14">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <details className="desk-panel group lg:!border-0 lg:!bg-transparent" open>
            <summary className="cursor-pointer list-none px-4 py-3 text-[14px] font-semibold text-[#1B1F27] lg:hidden">Contents</summary>
            <ol className="space-y-0.5 px-2 pb-3 lg:px-0 lg:pb-0">
              {SECTIONS.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="flex gap-2 rounded-[5px] px-2 py-1.5 text-[14px] text-[#363C47] hover:bg-[#E8EDF8] hover:text-[#1B3272]">
                    <span className="w-5 shrink-0 text-right text-[#848B98]">{i + 1}</span>{s.title}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        </aside>

        <main className="min-w-0 max-w-[74ch]">
          <h1 className="text-[36px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#1B1F27] sm:text-[44px]">How the outreach desk works</h1>
          <p className="mt-4 text-[18px] leading-relaxed text-[#4A515E]">
            Everything the app does, in plain words: how it finds businesses, what it writes, when it sends, and what it keeps.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[#DDE0E6] bg-[#fff] px-5 py-4">
            <div>
              <div className="text-[15.5px] font-semibold text-[#1B1F27]">Keep a copy</div>
              <div className="text-[14px] text-[#5E6573]">The full handbook as a PDF: 23 pages, every screen with coloured pointers.</div>
            </div>
            <a href="/The-Dev-Scales-Handbook.pdf" download className="desk-btn"><Download className="h-4 w-4" /> Download PDF</a>
          </div>

          <div className="mt-12 space-y-12">
            <Section id="overview" title="How it works">
              <p>The app does five jobs, in this order. You decide how far each search goes.</p>
              <ol>
                <li><strong>Find.</strong> You name a kind of business and a country. The app searches Google for real businesses of that kind.</li>
                <li><strong>Collect.</strong> It opens each business&rsquo;s own website and copies the email and phone number shown there. Every email is checked before it&rsquo;s used.</li>
                <li><strong>Research.</strong> For the leads you pick, the AI reads the website and notes what the business does and what could be improved.</li>
                <li><strong>Write.</strong> The AI writes a short, personal email for each lead, based on that research. You can read and edit every email.</li>
                <li><strong>Send and follow up.</strong> Approved emails go out from your Gmail or your own domain, a few a day. The app watches for replies and sends your booking link to anyone who wants to talk.</li>
              </ol>
              <Note>Nothing is invented. The app only uses businesses that appear on Google and emails printed on their own websites. It never guesses addresses like info@ or sales@.</Note>
            </Section>

            <Section id="access" title="Getting access">
              <p>The app is invite-only. Only Google accounts the owner has approved can sign in.</p>
              <ul>
                <li>To ask for access, email <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a> with the Google account you want to use.</li>
                <li>If you sign in with an account that isn&rsquo;t approved, you&rsquo;ll see &ldquo;This account doesn&rsquo;t have access yet&rdquo;. The app doesn&rsquo;t save any access to that account&rsquo;s Gmail or Sheets.</li>
                <li>Once you&rsquo;re approved, sign in again with the same Google account.</li>
              </ul>
            </Section>

            <Section id="setup" title="First-time setup">
              <h3>1. Sign in with Google</h3>
              <p>Click <em>Sign in with Google</em> and allow everything Google asks for. The app needs these permissions to send from your Gmail, see replies and save leads to your Google Sheets. Each one is explained in <a href="#privacy">Your data and Google permissions</a>.</p>
              <h3>2. Fill in your sender details</h3>
              <p>Open <em>Settings</em>. What you enter here appears under every email, so people know who wrote to them.</p>
              <dl>
                <Term name="Your name and role">Shown in the signature, for example &ldquo;Japjyot Singh, Founder&rdquo;.</Term>
                <Term name="Agency name">Your business name.</Term>
                <Term name="Website">Your portfolio or agency site. Clients will check it, so it should show real work.</Term>
                <Term name="Contact email and phone">Use a phone number with the country code, so people abroad can call.</Term>
                <Term name="Booking link">Your Calendly page. Leave it empty and emails simply ask people to reply.</Term>
                <Term name="Business address">Required in business emails to the US and Canada. It appears in small print at the bottom.</Term>
              </dl>
              <p>The preview on the right shows exactly how the signature will look.</p>
              <Shot id="sender-prompt" />
              <h3>3. Choose the address your emails come from</h3>
              <p>Right after you sign in, the app asks <em>Which address should your emails come from?</em> The list shows your Gmail itself and every address you have added in Gmail under <em>Settings, Accounts, Send mail as</em>, for example <code>info@yourdomain.com</code>. You can change it any time in <em>Settings</em>, under <em>Send emails from</em>.</p>
              <ul>
                <li>Only addresses Gmail has confirmed are offered. A new address appears after you click the link in the confirmation email Google sends to it. Then click <em>Refresh list</em>.</li>
                <li>Before every send, the app checks the address is still confirmed in your Gmail. If it isn&rsquo;t, sending stops and a red notice tells you, so nothing goes out from the wrong address.</li>
                <li><em>Replies go to</em> sets where answers land. The app notices replies only when they arrive in this Gmail inbox, so if mail to your domain address goes to another mailbox, choose your Gmail here or forward that address to it.</li>
              </ul>
              <h3>4. Check the setup box</h3>
              <p>The <em>Finish the setup</em> box on Find leads lists anything still missing, such as the search key or the Gmail connection, and how to fix it. When everything is ready, it turns green.</p>
            </Section>

            <Section id="find" title="Finding leads">
              <p>On <em>Find leads</em>, click <em>New search</em> and fill in the form.</p>
              <Shot id="new-search" />
              <dl>
                <Term name="Business types">The kinds of business to find, separated by commas: <code>dentist, physiotherapist, accountant</code>. To focus on one city, write it out: <code>plumber in Leeds</code>.</Term>
                <Term name="Countries">United Kingdom, United States and Canada. Pick one or more.</Term>
                <Term name="How many leads">25, 50, 100 or 250. The search stops at this number. Larger searches use more search credits.</Term>
                <Term name="Services to offer">What your emails will offer. Leave all unticked and the AI picks the best fit for each business. With <em>Let the AI suggest a better service</em> ticked, it may suggest something else when the website clearly needs it.</Term>
                <Term name="How closely to look">
                  <em>Normal</em> reads the home and contact pages and is faster. <em>Thorough</em> reads more pages per website, finds more emails, and takes longer.
                </Term>
                <Term name="When the search ends">
                  <em>Just save the leads</em> stops after collecting, so you choose later who gets an email. <em>Write and send emails too</em> carries straight on: research, writing and sending, up to your daily limit.
                </Term>
              </dl>
              <h3>While a search runs</h3>
              <Shot id="find-leads" />
              <p>The top of the screen says what is happening now, for example &ldquo;Searching for dentist in United Kingdom&rdquo; and the website being read. Below it:</p>
              <dl>
                <Term name="Businesses found">Businesses Google returned for your search.</Term>
                <Term name="Websites checked">Websites the app has opened and read.</Term>
                <Term name="Emails found">Emails copied from those websites.</Term>
                <Term name="Leads saved">New leads added to My leads. Businesses you already have are skipped.</Term>
              </dl>
              <p><em>More numbers</em> shows the full breakdown, and the <em>Activity log</em> lists every step if you need to see what went wrong.</p>
              <p>You can <em>Pause</em> and <em>Resume</em> without losing anything, or <em>Stop</em> to end the search. Leads found so far are kept. <em>Run again</em> repeats your last search with the same settings and only adds businesses you don&rsquo;t have yet.</p>
              <h3>The email check</h3>
              <p>Every email is checked before it can be used. <em>Passed</em> means the address looks right and its domain can receive mail. <em>Failed</em> means it can&rsquo;t be used, and the reason is shown, for example &ldquo;Domain has no mail server&rdquo;. <em>Repeated</em> means it was already found. Only passed emails are ever written to.</p>
              <Note>Many small businesses don&rsquo;t show an email on their website. They are still saved with their phone number and website, so you&rsquo;ll always have fewer emails than businesses. A business with no website at all is often your easiest pitch.</Note>
            </Section>

            <Section id="leads" title="My leads">
              <p><em>My leads</em> holds every lead from every search. Use the filters to narrow the list: <em>With email</em>, <em>With phone</em>, <em>No website</em>, <em>Ready to send</em>, <em>Needs review</em> and <em>Sent</em>. The search box finds a lead by name, email, phone or business type.</p>
              <Shot id="my-leads" />
              <h3>Working with selected leads</h3>
              <p>Tick the leads you want, then either press <em>Do all 3 steps</em>, or run the steps one at a time.</p>
              <ul>
                <li><strong>Do all 3 steps</strong> analyses each website, writes the emails and sends them, without you pressing anything else. Each email goes out in its lead&rsquo;s morning, their time. Emails that need your review are not sent, and the daily limit still applies.</li>
                <li><strong>One at a time:</strong> <em>1. AI analysis</em>, <em>2. Write emails</em>, <em>3. Send emails</em>. The next step to run is highlighted. A step that is finished for every selected lead shows a tick and can&rsquo;t be pressed again. The number on a step is how many selected leads still need it.</li>
              </ul>
              <h3>What each status means</h3>
              <dl>
                <Term name="New">Saved, nothing done yet.</Term>
                <Term name="Analysed">The AI has read the website.</Term>
                <Term name="Writing">The email is being written.</Term>
                <Term name="Ready to send">The email is written and passed the quality checks.</Term>
                <Term name="Needs review">The email needs your eyes before it can go. See <a href="#review">reviewing emails</a>.</Term>
                <Term name="Sent">Delivered from your Gmail.</Term>
                <Term name="Replied">The business wrote back.</Term>
                <Term name="Bounced">The address turned out not to work.</Term>
                <Term name="Check Gmail">The app couldn&rsquo;t confirm whether the email went out. Look in your Gmail Sent folder before sending again.</Term>
                <Term name="Failed, try again">Research or writing didn&rsquo;t finish, usually because the AI service was busy. Run the step again.</Term>
              </dl>
              <h3>Working on picked leads</h3>
              <p>Tick the leads you want, then use the three steps at the top. They go in order, and each one only works on leads that finished the step before:</p>
              <ol>
                <li><strong>AI analysis</strong> reads each website and notes what could be improved.</li>
                <li><strong>Write emails</strong> writes a personal email for each analysed lead.</li>
                <li><strong>Send</strong> sends the ready emails from your Gmail, up to your daily limit.</li>
              </ol>
              <p>Progress shows live. <em>Stop</em> ends the current step after the lead it is working on. You can also export leads as a CSV file.</p>
            </Section>

            <Section id="review" title="Writing and reviewing emails">
              <p>Each email is short and specific to the business. It mentions something real from their website and offers one service that fits. It ends with your signature, your booking link if you added one, and a line saying they can reply &ldquo;no&rdquo; and you won&rsquo;t write again.</p>
              <p>Before an email can be sent, the app checks it for things that make cold emails look like spam or templates:</p>
              <ul>
                <li>stock openings such as &ldquo;I hope this email finds you well&rdquo; or &ldquo;Dear Sir&rdquo;</li>
                <li>sales phrases such as &ldquo;world-class&rdquo;, &ldquo;skyrocket&rdquo; or &ldquo;take it to the next level&rdquo;</li>
                <li>promises such as &ldquo;guaranteed&rdquo; or &ldquo;100%&rdquo;</li>
                <li>claims of work that wasn&rsquo;t done, such as &ldquo;I&rsquo;ve prepared a plan for you&rdquo;</li>
                <li>placeholders, exclamation marks and emoji</li>
              </ul>
              <p>If a check fails, the AI rewrites the email. If it still isn&rsquo;t right, the email is marked <em>Needs review</em> and is never sent on its own.</p>
              <h3>Reviewing an email</h3>
              <p>Open a lead marked <em>Needs review</em> (<em>Read email</em> in My leads, or <em>Review emails</em> on a campaign). Edit the subject or message if you like, then press <em>Approve for sending</em>. It then goes out with the next send, in the lead&rsquo;s morning.</p>
              <p>Sometimes the window says <em>No email was written</em>. That means the AI found no clear problem on the website, so it held the email back instead of sending a generic pitch. You can then:</p>
              <ul>
                <li><strong>Write it anyway:</strong> pick the service to offer. The AI writes a gentle email that suggests it as an idea, without claiming anything is wrong. You read it and approve it.</li>
                <li><strong>Write it yourself</strong> in the empty boxes.</li>
                <li><strong>Skip this lead:</strong> it is marked <em>Skipped</em> and never emailed.</li>
              </ul>
              <p>To review, open the email from My leads or from the campaign. You can edit the subject and text, then approve it. Approved emails become <em>Ready to send</em>.</p>
            </Section>

            <Section id="sending" title="Sending">
              <ul>
                <li>Emails go through your own Gmail account, from the address you chose in <em>Settings</em>: your Gmail or one of its confirmed <em>Send mail as</em> addresses. Each email appears in your Gmail Sent folder.</li>
                <li>Only emails marked <em>Ready to send</em> are ever sent, and each lead gets the first email once.</li>
                <li><strong>Daily limit:</strong> 5 emails per 24 hours by default. A new Gmail account that suddenly sends many cold emails gets flagged as spam, so raise the limit slowly as your account builds a history.</li>
                <li><strong>Gap between emails:</strong> 30 seconds by default, so they don&rsquo;t leave in one burst.</li>
                <li>You can change the limit and the gap on <em>Campaigns</em>, under <em>Configure safety limits</em>. The card there shows how many you have sent today and how many are left.</li>
                <li>Opens and link clicks are counted when the app runs at a public web address.</li>
              </ul>
              <h3>When emails go out</h3>
              <p>An email is sent only once the search, the AI analysis and the writing are done and it is ready. It then waits for the start of the lead&rsquo;s working day, in their own time zone: 8&ndash;10 am, and 1&ndash;3 pm if you allow it, Monday to Friday. Nothing is sent from 24 December to 2 January.</p>
              <p>The app works out where each lead is from the city in the search, then their phone number, then their country. In India time during winter, UK emails go out from 1:30 pm and US East Coast emails from 6:30 pm. <em>Settings</em> shows today&rsquo;s times in your own time zone, and you can change the days or turn this off there.</p>
              <p>A waiting campaign shows <em>waiting for the right time</em> and when its next email goes out. Waiting emails carry on by themselves after the server restarts, but the server has to be awake: on Render&rsquo;s free plan, keep it awake with an uptime monitor.</p>
            </Section>

            <Section id="replies" title="Replies and meetings">
              <p>While the app is running, it checks your inbox about every 30 seconds for replies from your leads. It only looks at emails from leads. Your other mail is left exactly as it was.</p>
              <dl>
                <Term name="They want to talk">The app replies in the same thread with your booking link and marks the lead <em>Meeting link sent</em>. If you use Calendly, it marks the lead <em>Booked</em> once they pick a time.</Term>
                <Term name="Not interested">Marked <em>Not interested</em>. They get no more emails.</Term>
                <Term name="A question">Marked <em>Needs your reply</em> so you can answer yourself.</Term>
                <Term name="Bounce">The lead is marked <em>Bounced</em> and won&rsquo;t be written to again.</Term>
              </dl>
              <h3>Follow-ups</h3>
              <p>If a lead hasn&rsquo;t replied after 3 days, you can send one short follow-up in the same thread. Click <em>Run follow-ups</em> on the campaign. Anyone who replied, opted out or bounced is skipped.</p>
            </Section>

            <Section id="campaigns" title="Campaigns and Google Sheets">
              <p>Each search becomes a campaign with its own Google Sheet in your Google Drive. The sheet holds every lead with their details, the research, the email and its status, so you can share or filter it like any spreadsheet.</p>
              <Shot id="campaigns" />
              <p>Each campaign card shows the totals (leads, valid emails, analysed, ready, sent, replies and meetings) and the stage the campaign is at.</p>
              <dl>
                <Term name="Manual mode">Each stage waits for you. Use the buttons on the card: <em>Run AI analysis</em>, <em>Generate emails</em>, <em>Send campaign</em>, <em>Check replies</em> and <em>Run follow-ups</em>.</Term>
                <Term name="Auto mode">Each stage starts by itself when the one before finishes. The daily limit and the quality checks still apply.</Term>
              </dl>
              <p><em>Review emails</em> appears when some emails need your eyes. <em>View data</em> opens the campaign&rsquo;s leads in the app, and <em>Google Sheet</em> opens the sheet.</p>
            </Section>

            <Section id="results" title="Results">
              <Shot id="results" />
              <p><em>Results</em> shows what your outreach has done: leads found per day, emails sent, replies and meetings, and which business types and countries give you the most leads with emails. Use it to decide which searches to repeat.</p>
            </Section>

            <Section id="test" title="Test mode">
              <Shot id="test-mode" />
              <p>Test mode lets you try every step on one business before you write to real leads. Enter an inbox you can open, such as your own Gmail, and any website. The app researches that website, writes an email and sends it to your inbox. You can then reply to it to see how replies and booking links are handled. Your real leads are not touched.</p>
            </Section>

            <Section id="warmup" title="Warm-up">
              <p>A new address that suddenly sends cold emails often lands in spam. Warm-up builds trust first, by having the accounts in this app send each other everyday emails.</p>
              <ol>
                <li>Open <em>Warm-up</em> and click <em>Switch on</em>. At least two accounts in the app need it switched on, for example your domain address and one or two of your Gmail accounts.</li>
                <li>Each account sends a few short, normal-looking emails a day to the others, from its chosen From address. It starts at 3 a day and adds one a day, up to the limit you set (12 by default).</li>
                <li>Every 5 minutes, each receiving Gmail finds those exact emails. Any that landed in spam are moved to the inbox, all are marked read, and some are marked important.</li>
                <li>About half get a short reply in the same thread, 15 minutes to 2 hours later. The sender&rsquo;s Gmail rescues and reads the reply too.</li>
              </ol>
              <Shot id="warmup" />
              <p>The page shows where each email landed: inbox, spam or never arrived. That doubles as a daily inbox test. When most emails land in the inbox for a week or two, raise your cold-email limit slowly.</p>
              <p>Warm-up only reads the warm-up emails it sent, found by their exact message ID. Warm-up emails don&rsquo;t count towards your cold-email limit. <em>Send one now</em> sends a single warm-up email straight away so you can check it works.</p>
              <Note>Warm-up between your own accounts helps most with Gmail. Adding free Outlook or Yahoo accounts, and real replies from real people, helps more. It cannot make up for missing SPF, DKIM or DMARC records.</Note>
            </Section>

            <Section id="team" title="Settings and team access">
              <p><em>Settings</em> holds your sender details and a preview of your signature.</p>
              <Shot id="settings" />
              <p>Owners also see <em>Who can sign in</em>:</p>
              <ul>
                <li>Type a Google email and click <em>Give access</em>. That person can sign in straight away.</li>
                <li>Click <em>Remove</em> to take access away. The app stops using their Gmail and deletes its access to their account immediately.</li>
                <li>Each person sends from their own Gmail and sees only their own leads and campaigns.</li>
              </ul>
            </Section>

            <Section id="privacy" title="Your data and Google permissions">
              <p>Google asks you to allow these permissions when you sign in. This is what each one is used for:</p>
              <dl>
                <Term name="Send email">Sends the emails you approve, from your Gmail or the Send mail as address you chose.</Term>
                <Term name="Read email">Finds replies and bounces from your leads, and lists your Send mail as addresses so you can pick one. Other emails are not read or stored.</Term>
                <Term name="Modify email">Marks those replies as read once they are handled. Nothing is deleted.</Term>
                <Term name="Google Sheets">Creates and updates one sheet per campaign.</Term>
                <Term name="Google Drive (view only)">Finds your existing campaign sheets.</Term>
              </dl>
              <p>Leads, campaign details and your settings are stored in the app&rsquo;s database and in your Google Sheets. Your Google sign-in is stored securely on the server so emails can go out while you&rsquo;re away. When an owner removes your access, that stored sign-in is deleted.</p>
              <p>The leads themselves are public business details: the business name, website, address, and the email and phone number shown on its website.</p>
            </Section>

            <Section id="trouble" title="Fixing common problems">
              <dl>
                <Term name="“This account doesn’t have access yet”">Ask {SUPPORT} to add the Google account you signed in with, then sign in again.</Term>
                <Term name="The page takes a minute to open">The server sleeps when nobody uses it for a while and needs up to a minute to wake up. While it sleeps, it can&rsquo;t send emails or check replies.</Term>
                <Term name="“Search stopped: no search credits left”">The search service account is out of credits. Once credits are added, start the search again.</Term>
                <Term name="Reconnect Google banner">Google ended the app&rsquo;s access, often after a password change. Click <em>Reconnect Google</em> and allow all permissions again.</Term>
                <Term name="“No longer a confirmed Send mail as address”">The From address you chose was removed or unconfirmed in Gmail. Pick another one in Settings, or add it again in Gmail and confirm it.</Term>
                <Term name="Few emails found">This is normal for small local businesses. Try <em>Thorough</em>, or business types that usually list an email, such as clinics, accountants and law firms.</Term>
                <Term name="An email shows “Check Gmail”">Look in your Gmail Sent folder. If it isn&rsquo;t there, send it again from My leads.</Term>
                <Term name="Something else">Open the Activity log on Find leads, take a screenshot, and send it to <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>.</Term>
              </dl>
            </Section>

            <Section id="owner" title="For the owner: running the app">
              <p>These steps are only for the person who deploys the app.</p>
              <ul>
                <li><strong>Owners.</strong> Set <code>OWNER_EMAILS</code> on the backend server. It defaults to <code>{SUPPORT}</code>. Separate several owners with commas. Owners can always sign in and manage the access list.</li>
                <li><strong>Database.</strong> Run <code>supabase/setup.sql</code> once in the Supabase SQL editor after updating. It creates the access list table and is safe to run again.</li>
                <li><strong>Google sign-in screen.</strong> While your Google Cloud app is in &ldquo;Testing&rdquo;, add each person as a test user on the OAuth consent screen too. Google then won&rsquo;t even show the sign-in to anyone else.</li>
                <li><strong>Lock switch.</strong> <code>OPEN_ACCESS=true</code> turns the lock off so any Google account can sign in. Leave it unset.</li>
              </ul>
            </Section>
          </div>

          <footer className="mt-16 border-t border-[#DDE0E6] pt-6 text-[14px] text-[#5E6573]">
            Questions or access requests: <a className="text-[#23408F] underline underline-offset-2" href={`mailto:${SUPPORT}`}>{SUPPORT}</a>
          </footer>
        </main>
      </div>
    </div>
  );
}
