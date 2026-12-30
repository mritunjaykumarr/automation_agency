/** Send windows: where each lead is, and when its morning is. No network or database. */
import assert from 'node:assert/strict';
process.env.SUPABASE_URL ||= 'http://supabase.test';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
// Loaded after the variables above: the settings store needs them.
const { DEFAULT_SEND_WINDOW, cleanSendWindow, inHolidayBreak, isOpen, leadZone, nextOpen, timeIn } = require('../services/sendWindow') as typeof import('../services/sendWindow');

let passed = 0;
function step(name: string, work: () => void) {
  try {
    work();
  } catch (error) {
    console.error(`[FAIL] ${name}`);
    throw error;
  }
  passed++;
  console.log(`[PASS] ${name}`);
}

const zoneOf = (lead: Parameters<typeof leadZone>[0]) => leadZone(lead).zone;
const on = { ...DEFAULT_SEND_WINDOW, hours: 'best' as const, holidayBreak: true };
const working = { ...DEFAULT_SEND_WINDOW };

step('UK leads use London time', () => {
  assert.equal(zoneOf({ country: 'United Kingdom', contact_phone: '+1 312 555 0100' }), 'Europe/London');
  assert.equal(zoneOf({ country: '', website: 'https://oakwood.co.uk' }), 'Europe/London');
});

step('the city in the search decides first', () => {
  assert.equal(zoneOf({ country: 'United States', google_query: 'dentist in Chicago' }), 'America/Chicago');
  assert.equal(zoneOf({ country: 'United States', google_query: 'plumbers in Los Angeles', contact_phone: '+1 212 555 0100' }), 'America/Los_Angeles');
  assert.equal(zoneOf({ country: 'United States', google_query: 'roofers in Phoenix' }), 'America/Phoenix');
  assert.equal(zoneOf({ country: 'United States', google_query: 'dentist in Portland' }), 'America/Los_Angeles');
  assert.equal(zoneOf({ country: 'Canada', google_query: 'dentist in Calgary' }), 'America/Edmonton');
  assert.equal(zoneOf({ country: 'Canada', google_query: 'law firm in Vancouver' }), 'America/Vancouver');
  assert.equal(zoneOf({ country: 'United States', google_query: 'dentist in Arkansas' }), 'America/Chicago');
});

step('then the phone area code', () => {
  assert.equal(zoneOf({ country: 'United States', google_query: 'dentists in United States', contact_phone: '(713) 555-0100' }), 'America/Chicago');
  assert.equal(zoneOf({ country: 'United States', contact_phone: '+1 415 555 0100' }), 'America/Los_Angeles');
  assert.equal(zoneOf({ country: 'United States', contact_phone: '+1-303-555-0100' }), 'America/Denver');
  assert.equal(zoneOf({ country: 'Canada', contact_phone: '+1 604 555 0100' }), 'America/Vancouver');
  assert.equal(zoneOf({ country: 'United States', contact_phone: '+1 212 555 0100' }), 'America/New_York');
});

step('toll-free numbers and unknown places fall back to the country', () => {
  assert.equal(zoneOf({ country: 'United States', contact_phone: '1-800-555-0100' }), 'America/New_York');
  assert.equal(zoneOf({ country: 'Canada', contact_phone: 'N/A' }), 'America/Toronto');
  assert.equal(zoneOf({ country: 'United States', google_query: 'dentist in Columbus' }), 'America/New_York');
});

step('the window is 8–10 am and 1–3 pm on working days', () => {
  // Tue 12 Jan 2027. London is UTC+0 in winter.
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T07:59:00Z'), on), false);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T08:00:00Z'), on), true);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T09:59:00Z'), on), true);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T10:00:00Z'), on), false);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T13:30:00Z'), on), true);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T13:30:00Z'), { ...on, afternoon: false }), false);
  // 8:30 am in New York is 13:30 UTC in winter.
  assert.equal(isOpen('America/New_York', new Date('2027-01-12T13:30:00Z'), on), true);
  // Saturday.
  assert.equal(isOpen('Europe/London', new Date('2027-01-16T09:00:00Z'), on), false);
  assert.equal(isOpen('Europe/London', new Date('2027-01-16T09:00:00Z'), { ...on, enabled: false }), true);
});

step('by default emails go out 9 am – 5 pm on weekdays, their time, with no holiday pause', () => {
  assert.equal(DEFAULT_SEND_WINDOW.hours, 'working');
  assert.equal(DEFAULT_SEND_WINDOW.holidayBreak, false);
  // Tue 12 Jan 2027, London (UTC+0).
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T08:59:00Z'), working), false);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T09:00:00Z'), working), true);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T12:00:00Z'), working), true);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T16:59:00Z'), working), true);
  assert.equal(isOpen('Europe/London', new Date('2027-01-12T17:00:00Z'), working), false);
  // 4 pm in Los Angeles is midnight in London: open for the LA lead, closed for the London one.
  const laAfternoon = new Date('2027-01-13T00:00:00Z');
  assert.equal(isOpen('America/Los_Angeles', laAfternoon, working), true);
  assert.equal(isOpen('Europe/London', laAfternoon, working), false);
  // 30 December is a normal working day now.
  assert.equal(isOpen('Europe/London', new Date('2026-12-30T11:40:00Z'), working), true);
});

step('no sending over Christmas and New Year, when the pause is on', () => {
  assert.equal(isOpen('Europe/London', new Date('2026-12-29T09:00:00Z'), on), false);
  assert.equal(isOpen('Europe/London', new Date('2026-12-29T09:00:00Z'), { ...on, holidayBreak: false }), true);
  assert.equal(nextOpen('Europe/London', new Date('2026-12-23T15:00:00Z'), on)!.toISOString(), '2027-01-04T08:00:00.000Z');
});

step('the next opening is found, also across a clock change', () => {
  // Friday 3 pm in New York → Monday 8 am.
  assert.equal(nextOpen('America/New_York', new Date('2027-01-15T20:00:00Z'), on)!.toISOString(), '2027-01-18T13:00:00.000Z');
  // US clocks go forward on Sunday 14 March 2027: Monday 8 am EDT is 12:00 UTC.
  assert.equal(nextOpen('America/New_York', new Date('2027-03-13T12:00:00Z'), on)!.toISOString(), '2027-03-15T12:00:00.000Z');
  const now = new Date('2027-01-12T08:30:00Z');
  assert.equal(nextOpen('Europe/London', now, on), now, 'open now means now');
});

step('settings are cleaned', () => {
  assert.deepEqual(cleanSendWindow(undefined), DEFAULT_SEND_WINDOW);
  assert.deepEqual(cleanSendWindow({ enabled: false, days: [9, 2, 2, 'x'] }), { ...DEFAULT_SEND_WINDOW, enabled: false, days: [2] });
  assert.deepEqual(cleanSendWindow({ days: [] }).days, DEFAULT_SEND_WINDOW.days);
});

step('times read naturally', () => {
  assert.equal(timeIn('America/New_York', new Date('2027-01-18T13:00:00Z')), 'Mon 18 Jan, 8:00 am');
  // The holiday pause: on 30 December the next UK slot is Monday 4 January (2 January is a Saturday).
  const settings = { enabled: true, hours: 'best' as const, afternoon: true, days: [1, 2, 3, 4, 5], holidayBreak: true };
  const wed = new Date('2026-12-30T11:40:00Z');
  assert.equal(inHolidayBreak('Europe/London', wed, settings), true);
  assert.equal(timeIn('Europe/London', nextOpen('Europe/London', wed, settings)!), 'Mon 4 Jan, 8:00 am');
  // With the pause off, the next slot is today at 1 pm (11:40 is between the morning and afternoon windows).
  const off = { ...settings, holidayBreak: false };
  assert.equal(inHolidayBreak('Europe/London', wed, off), false);
  assert.equal(timeIn('Europe/London', nextOpen('Europe/London', wed, off)!), 'Wed 30 Dec, 1:00 pm');
});

console.log(`=== SEND WINDOW: ${passed} passed ===`);
