/**
 * Send windows: emails go out only during working hours (or, if chosen, only the
 * best hours) on a working day where the lead is. The lead's time zone comes
 * from the city in the search, then the phone area code, then the country.
 */
import { loadUserSettings, saveUserSettings } from './userSettingsStore';

export interface SendWindowSettings {
  /** Off = send as soon as an email is ready, as before. */
  enabled: boolean;
  /** 'working' = 9 am – 5 pm their time; 'best' = 8–10 am (and 1–3 pm if `afternoon`). */
  hours: 'working' | 'best';
  /** With 'best' hours: also send 1–3 pm local time, not only 8–10 am. */
  afternoon: boolean;
  /** Local weekdays to send on, 1 = Monday … 7 = Sunday. */
  days: number[];
  /** No sending from 24 December to 2 January (local dates). */
  holidayBreak: boolean;
}

export const DEFAULT_SEND_WINDOW: SendWindowSettings = { enabled: true, hours: 'working', afternoon: true, days: [1, 2, 3, 4, 5], holidayBreak: false };

/** Start and end hours (local), end not included. */
export const MORNING: [number, number] = [8, 10];
export const AFTERNOON: [number, number] = [13, 15];
export const WORKING: [number, number] = [9, 17];

/** The local hour ranges emails may go out in, with these settings. */
export function sendHours(s: SendWindowSettings): [number, number][] {
  if (s.hours === 'working') return [WORKING];
  return s.afternoon ? [MORNING, AFTERNOON] : [MORNING];
}

export function cleanSendWindow(raw: unknown): SendWindowSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SendWindowSettings>;
  const days = Array.isArray(r.days)
    ? [...new Set(r.days.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
    : DEFAULT_SEND_WINDOW.days;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_SEND_WINDOW.enabled,
    hours: r.hours === 'best' || r.hours === 'working' ? r.hours : DEFAULT_SEND_WINDOW.hours,
    afternoon: typeof r.afternoon === 'boolean' ? r.afternoon : DEFAULT_SEND_WINDOW.afternoon,
    days: days.length ? days : DEFAULT_SEND_WINDOW.days,
    holidayBreak: typeof r.holidayBreak === 'boolean' ? r.holidayBreak : DEFAULT_SEND_WINDOW.holidayBreak,
  };
}

const cache = new Map<string, { value: SendWindowSettings; expiry: number }>();

export async function getSendWindow(userId: string): Promise<SendWindowSettings> {
  const hit = cache.get(userId);
  if (hit && hit.expiry > Date.now()) return hit.value;
  const saved = await loadUserSettings(userId);
  const value = cleanSendWindow(saved?.sendWindow);
  cache.set(userId, { value, expiry: Date.now() + 60_000 });
  return value;
}

export async function setSendWindow(userId: string, raw: unknown): Promise<SendWindowSettings> {
  const value = cleanSendWindow(raw);
  await saveUserSettings(userId, { sendWindow: value });
  cache.set(userId, { value, expiry: Date.now() + 60_000 });
  return value;
}

// ---------------------------------------------------------------------------
// Where is the lead?

export interface LeadZone {
  zone: string;
  /** For messages, e.g. "New York". */
  place: string;
}

const Z = {
  london: { zone: 'Europe/London', place: 'UK' },
  eastern: { zone: 'America/New_York', place: 'New York' },
  toronto: { zone: 'America/Toronto', place: 'Toronto' },
  central: { zone: 'America/Chicago', place: 'Chicago' },
  winnipeg: { zone: 'America/Winnipeg', place: 'Winnipeg' },
  regina: { zone: 'America/Regina', place: 'Saskatchewan' },
  mountain: { zone: 'America/Denver', place: 'Denver' },
  edmonton: { zone: 'America/Edmonton', place: 'Alberta' },
  phoenix: { zone: 'America/Phoenix', place: 'Arizona' },
  pacific: { zone: 'America/Los_Angeles', place: 'Los Angeles' },
  vancouver: { zone: 'America/Vancouver', place: 'Vancouver' },
  halifax: { zone: 'America/Halifax', place: 'Halifax' },
  stjohns: { zone: 'America/St_Johns', place: 'Newfoundland' },
  anchorage: { zone: 'America/Anchorage', place: 'Alaska' },
  honolulu: { zone: 'Pacific/Honolulu', place: 'Hawaii' },
} satisfies Record<string, LeadZone>;

/** Area codes outside Eastern time. Anything not listed counts as Eastern. */
const AREA_CODES: Array<[LeadZone, string]> = [
  [Z.central, // AL AR IL IA KS LA MN MS MO NE ND OK SD TX WI, middle/west TN, west KY
    '205 251 256 334 659 938 327 479 501 870 217 224 309 312 331 447 464 618 630 708 730 773 779 815 847 872 ' +
    '319 515 563 641 712 316 620 785 913 225 318 337 504 985 218 320 507 612 651 763 952 228 601 662 769 ' +
    '314 417 557 573 636 660 816 975 308 402 531 701 405 539 572 580 918 605 ' +
    '210 214 254 281 325 346 361 409 430 432 469 512 682 713 726 737 806 817 830 832 903 936 940 945 956 972 979 ' +
    '262 274 414 534 608 715 920 615 629 731 901 931 270 364'],
  [Z.winnipeg, '204 431 584'],
  [Z.regina, '306 474 639'],
  [Z.mountain, '303 719 720 970 983 208 986 406 505 575 385 435 801 307 915'],
  [Z.edmonton, '368 403 587 780 825'],
  [Z.phoenix, '480 520 602 623 928'],
  [Z.pacific,
    '209 213 279 310 323 341 350 369 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 747 760 ' +
    '805 818 820 831 840 858 909 916 925 949 951 702 725 775 458 503 541 971 206 253 360 425 509 564'],
  [Z.vancouver, '236 250 257 604 672 778'],
  [Z.halifax, '782 902 428 506'],
  [Z.stjohns, '709'],
  [Z.anchorage, '907'],
  [Z.honolulu, '808'],
];
const BY_AREA = new Map<string, LeadZone>();
for (const [zone, codes] of AREA_CODES) for (const code of codes.split(/\s+/)) BY_AREA.set(code, zone);
const TOLL_FREE = new Set(['800', '833', '844', '855', '866', '877', '888']);

/** Cities and states in a search, for leads outside Eastern time. */
const PLACES: Array<[LeadZone, string[]]> = [
  [Z.central, ['chicago', 'houston', 'dallas', 'austin', 'san antonio', 'fort worth', 'kansas city', 'minneapolis', 'st. paul', 'saint paul',
    'nashville', 'memphis', 'new orleans', 'st. louis', 'saint louis', 'milwaukee', 'oklahoma city', 'tulsa', 'omaha', 'des moines',
    'madison', 'little rock', 'birmingham, al', 'baton rouge', 'texas', 'illinois', 'minnesota', 'wisconsin', 'missouri', 'oklahoma',
    'louisiana', 'iowa', 'arkansas', 'alabama', 'mississippi', 'nebraska', 'kansas']],
  [Z.winnipeg, ['winnipeg', 'manitoba']],
  [Z.regina, ['regina', 'saskatoon', 'saskatchewan']],
  [Z.edmonton, ['calgary', 'edmonton', 'alberta']],
  [Z.mountain, ['denver', 'colorado springs', 'colorado', 'salt lake city', 'utah', 'albuquerque', 'new mexico', 'boise', 'el paso', 'montana', 'wyoming']],
  [Z.phoenix, ['phoenix', 'tucson', 'scottsdale', 'mesa, az', 'arizona']],
  [Z.vancouver, ['vancouver', 'victoria, bc', 'kelowna', 'surrey, bc', 'british columbia']],
  [Z.pacific, ['los angeles', 'san diego', 'san francisco', 'san jose', 'sacramento', 'oakland', 'fresno', 'seattle', 'tacoma', 'spokane',
    'portland, or', 'portland oregon', 'las vegas', 'reno', 'california', 'oregon', 'washington state', 'nevada']],
  [Z.halifax, ['halifax', 'nova scotia', 'new brunswick', 'moncton', 'prince edward island']],
  [Z.stjohns, ["st. john's", 'newfoundland']],
  [Z.anchorage, ['anchorage', 'alaska']],
  [Z.honolulu, ['honolulu', 'hawaii']],
];

function placeIn(text: string): LeadZone | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9.,' ]+/g, ' ')} `;
  // Searches made for the US list "Portland" (Oregon) in the city list.
  if (/\bportland\b/.test(t) && !/\bmaine\b|, me\b/.test(t)) return Z.pacific;
  for (const [zone, names] of PLACES) {
    for (const name of names) {
      const at = t.indexOf(name);
      if (at < 0) continue;
      const before = t[at - 1] || ' ';
      const after = t[at + name.length] || ' ';
      if (!/[a-z]/.test(before) && !/[a-z]/.test(after)) return zone;
    }
  }
  return null;
}

function countryOf(lead: { country?: string; website?: string }): 'uk' | 'us' | 'ca' | '' {
  const c = String(lead.country || '').toLowerCase();
  if (/united kingdom|\buk\b|england|scotland|wales|britain/.test(c)) return 'uk';
  if (/canada/.test(c)) return 'ca';
  if (/united states|\busa?\b|america/.test(c)) return 'us';
  const site = String(lead.website || '').toLowerCase();
  if (/\.uk(\/|$)/.test(site)) return 'uk';
  if (/\.ca(\/|$)/.test(site)) return 'ca';
  return '';
}

/** The lead's time zone. Unknown places count as US Eastern, where most leads are. */
export function leadZone(lead: { country?: string; website?: string; contact_phone?: string; google_query?: string; search_keyword?: string }): LeadZone {
  const country = countryOf(lead);
  if (country === 'uk') return Z.london;
  const fromSearch = placeIn(`${lead.google_query || ''} ${lead.search_keyword || ''}`);
  if (fromSearch) return fromSearch;
  const digits = String(lead.contact_phone || '').replace(/\D/g, '');
  const area = digits.length === 11 && digits.startsWith('1') ? digits.slice(1, 4) : digits.length === 10 ? digits.slice(0, 3) : '';
  if (area && !TOLL_FREE.has(area) && !(country === '' && digits.startsWith('44'))) {
    const byArea = BY_AREA.get(area);
    if (byArea) return byArea;
  }
  if (country === 'ca') return Z.toronto;
  if (country === '' && digits.startsWith('44')) return Z.london;
  return Z.eastern;
}

// ---------------------------------------------------------------------------
// Is it the right time there?

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(zone: string, at: Date) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    formatters.set(zone, f);
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(at)) p[part.type] = part.value;
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday || '') + 1;
  return { weekday, month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute) };
}

const inBreak = (t: { month: number; day: number }) => (t.month === 12 && t.day >= 24) || (t.month === 1 && t.day <= 2);

/** True while the 24 December – 2 January pause is on and today falls in it (in that zone). */
export function inHolidayBreak(zone: string, at: Date, s: SendWindowSettings): boolean {
  return s.enabled && s.holidayBreak && inBreak(partsIn(zone, at));
}

export function isOpen(zone: string, at: Date, s: SendWindowSettings): boolean {
  if (!s.enabled) return true;
  const t = partsIn(zone, at);
  if (!s.days.includes(t.weekday)) return false;
  if (s.holidayBreak && inBreak(t)) return false;
  return sendHours(s).some(([from, to]) => t.hour >= from && t.hour < to);
}

/** The next time the window opens there (now, if it is open). Checked in 15-minute steps, up to 3 weeks ahead. */
export function nextOpen(zone: string, from: Date, s: SendWindowSettings): Date | null {
  if (isOpen(zone, from, s)) return from;
  const step = 15 * 60_000;
  let at = Math.ceil(from.getTime() / step) * step;
  for (let i = 0; i < 4 * 24 * 21; i++, at += step) {
    if (isOpen(zone, new Date(at), s)) return new Date(at);
  }
  return null;
}

/** "Mon 4 Jan, 8:00 am" in a zone. The date is always shown, so a later week is not mistaken for this one. */
export function timeIn(zone: string, at: Date): string {
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...o }).format(at);
  const time = part({ hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([ap])m/i, ' $1m');
  return `${part({ weekday: 'short' })} ${part({ day: 'numeric', month: 'short' })}, ${time}`;
}
