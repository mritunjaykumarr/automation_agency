// Generated from the annotated screenshots in public/tour. Pointer numbers and colours match the images.
export interface TourPointer { n: number; color: string; label: string }
export interface TourItem { id: string; name: string; title: string; text: string; image: string; width: number; height: number; pointers: TourPointer[] }

export const TOUR: TourItem[] = [
  {
    id: "find-leads", name: "Find leads", title: "Watch every search in plain words",
    text: "Name a business type and a country, and the desk searches Google for real businesses, opens each website and collects the email and phone shown there. You see what it’s doing, how far it’s got, and every email it found with the result of its check.",
    image: '/tour/find-leads-pointers.webp', width: 1600, height: 1176,
    pointers: [
      { n: 1, color: '#23408F', label: "What the search is doing right now, in plain words" },
      { n: 2, color: '#B42330', label: "Pause, resume or stop at any time. Nothing found so far is lost" },
      { n: 3, color: '#1D6E44', label: "Progress and time left" },
      { n: 4, color: '#A0600A', label: "Businesses found, websites read, emails found, leads saved" },
      { n: 5, color: '#0E7490', label: "The full breakdown when you need it" },
      { n: 6, color: '#7A3E9D', label: "Every email found, with its check result: passed, failed, repeated, no email" },
    ],
  },
  {
    id: "new-search", name: "New search", title: "Tell it what to find, in one form",
    text: "Business types, countries, how many leads, which services to offer, how closely to read each website, and whether to stop after saving or carry on to writing and sending.",
    image: '/tour/new-search-pointers.webp', width: 1600, height: 1576,
    pointers: [
      { n: 1, color: '#23408F', label: "Business types to find, or one city: “plumber in Leeds”" },
      { n: 2, color: '#B42330', label: "United Kingdom, United States, Canada" },
      { n: 3, color: '#1D6E44', label: "Where the search stops" },
      { n: 4, color: '#A0600A', label: "What your emails offer, or let the AI choose per business" },
      { n: 5, color: '#0E7490', label: "Normal is faster; Thorough reads more pages and finds more emails" },
      { n: 6, color: '#7A3E9D', label: "Stop after saving, or go on to write and send" },
    ],
  },
  {
    id: "my-leads", name: "My leads", title: "Pick leads, then research, write and send",
    text: "Every lead from every search in one list. Filter it, tick the ones you want, and take them through three steps in order. Each lead shows exactly where it stands.",
    image: '/tour/my-leads-pointers.webp', width: 1600, height: 1176,
    pointers: [
      { n: 1, color: '#23408F', label: "Filter: with email, phone, no website, ready, needs review, sent" },
      { n: 2, color: '#B42330', label: "Find a lead by name, email, phone or type" },
      { n: 3, color: '#1D6E44', label: "Three steps for picked leads: research, write, send" },
      { n: 4, color: '#A0600A', label: "Each lead’s status, from New to Replied" },
      { n: 5, color: '#0E7490', label: "Businesses without a website: your easiest pitch" },
    ],
  },
  {
    id: "campaigns", name: "Campaigns", title: "A Google Sheet and a control panel per search",
    text: "Each search becomes a campaign with its own Google Sheet. Run each stage yourself or let them follow on automatically, with the daily limit and gap between emails always in view.",
    image: '/tour/campaigns-pointers.webp', width: 1600, height: 1294,
    pointers: [
      { n: 1, color: '#23408F', label: "Manual: you start each stage. Auto: stages follow on by themselves" },
      { n: 2, color: '#B42330', label: "Today’s sending, daily limit and gap between emails" },
      { n: 3, color: '#1D6E44', label: "Each campaign’s numbers at a glance" },
      { n: 4, color: '#A0600A', label: "Emails that need your eyes before they go" },
      { n: 5, color: '#0E7490', label: "Every campaign has its own Google Sheet" },
    ],
  },
  {
    id: "results", name: "Results", title: "See what is working",
    text: "Leads, emails, replies and meetings over time, and which business types and countries give you the most usable leads.",
    image: '/tour/results-pointers.webp', width: 1600, height: 1176,
    pointers: [
      { n: 1, color: '#23408F', label: "Leads, emails ready, sent, replies and meetings in one row" },
      { n: 2, color: '#B42330', label: "New leads per day, last 14 days" },
      { n: 3, color: '#1D6E44', label: "Which business types and countries give the most emails" },
      { n: 4, color: '#A0600A', label: "Sent, replies, reply rate and meetings for each campaign" },
    ],
  },
  {
    id: "warmup", name: "Warm-up", title: "Build trust before you send cold email",
    text: "Your own accounts send each other everyday emails, rescue them from spam and reply in the thread, so Gmail learns to trust a new address. The table doubles as a daily inbox test.",
    image: '/tour/warmup-pointers.webp', width: 1600, height: 1176,
    pointers: [
      { n: 1, color: '#23408F', label: "The address being warmed up and today’s progress" },
      { n: 2, color: '#B42330', label: "Switch on or off; Send one now for a quick test" },
      { n: 3, color: '#1D6E44', label: "Group size, sent today, inbox rate, rescued from spam" },
      { n: 4, color: '#A0600A', label: "Daily limit: starts at 3, grows by one a day" },
      { n: 5, color: '#0E7490', label: "Inbox or spam, day by day: a free inbox test" },
    ],
  },
  {
    id: "sender-prompt", name: "Your From address", title: "Send from your own domain",
    text: "Right after sign-in, choose which address your emails come from: your Gmail or any confirmed “Send mail as” address. It is checked with Gmail before every send.",
    image: '/tour/sender-prompt-pointers.webp', width: 1600, height: 1176,
    pointers: [
      { n: 1, color: '#23408F', label: "Asked right after sign-in: which address your emails come from" },
      { n: 2, color: '#B42330', label: "Where replies should arrive" },
      { n: 3, color: '#1D6E44', label: "Saved, and checked with Gmail before every send" },
    ],
  },
  {
    id: "settings", name: "Settings and team", title: "Your details, your address, your team",
    text: "The signature on every email, the From and Reply-To addresses, and, for owners, exactly which Google accounts may use the app.",
    image: '/tour/settings-pointers.webp', width: 1600, height: 1294,
    pointers: [
      { n: 1, color: '#23408F', label: "Send from your Gmail or a “Send mail as” address on your domain" },
      { n: 2, color: '#B42330', label: "Where answers land, so the app can see them" },
      { n: 3, color: '#1D6E44', label: "Read new addresses from Gmail" },
      { n: 4, color: '#A0600A', label: "Invite-only: owners add or remove Google accounts" },
    ],
  },
  {
    id: "test-mode", name: "Test mode", title: "Try everything on yourself first",
    text: "Send one real email to your own inbox using any website, then reply to it to see how answers and booking links are handled. Real leads are never touched.",
    image: '/tour/test-mode-pointers.webp', width: 1600, height: 1176,
    pointers: [
      { n: 1, color: '#23408F', label: "An inbox you can open, like your own Gmail" },
      { n: 2, color: '#B42330', label: "Any website: the AI researches it like a real lead" },
      { n: 3, color: '#1D6E44', label: "Sends one real email so you see exactly what leads get" },
    ],
  },
];
