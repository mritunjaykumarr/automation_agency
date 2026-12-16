import { supabase } from './supabase';
import { logger } from '../utils/logger';

/**
 * Durable storage for discovered leads (Supabase `leads` table).
 *
 * Every lead is saved here first, the moment it is found. Google Sheets is a
 * second copy used by the outreach steps, so a missing Google connection or a
 * Sheets quota error can no longer lose a lead.
 */

export interface StoredLead {
  user_id: string;
  business_name: string | null;
  company_name: string | null;
  website: string;
  domain: string;
  email: string;
  contact_phone: string | null;
  contact_page: string | null;
  address?: string | null;
  search_keyword: string;
  country: string;
  google_query: string;
  google_page_number: number;
  status: string;
  lead_status?: string;
  email_source?: string | null;
  email_source_url?: string | null;
  campaign_id?: string | undefined;
  spreadsheet_id?: string | null | undefined;
}

export type SaveResult = { outcome: 'saved' | 'duplicate' } | { outcome: 'error'; message: string };

export interface KnownLeads {
  domains: Set<string>;
  emails: Set<string>;
  phones: Set<string>;
}

// Columns created by the very first migration. Used as a fallback so leads are
// still saved when supabase/setup.sql has not been run yet.
const ORIGINAL_COLUMNS = new Set([
  'user_id', 'business_name', 'website', 'email', 'contact_page', 'company_name',
  'search_keyword', 'country', 'google_query', 'google_page_number', 'domain', 'status',
]);

let warnedAboutColumns = false;

export async function saveLead(lead: StoredLead): Promise<SaveResult> {
  const row: Record<string, unknown> = {
    user_id: lead.user_id,
    business_name: lead.business_name,
    company_name: lead.company_name,
    website: lead.website || null,
    domain: lead.domain || null,
    // NULL, not '': the (user_id, email) unique rule must not treat every lead
    // without an email as a duplicate of the first one.
    email: lead.email || null,
    contact_phone: lead.contact_phone,
    contact_page: lead.contact_page,
    address: lead.address ?? null,
    search_keyword: lead.search_keyword,
    country: lead.country,
    google_query: lead.google_query,
    google_page_number: lead.google_page_number,
    status: lead.status,
    lead_status: lead.lead_status ?? null,
    email_source: lead.email_source ?? null,
    email_source_url: lead.email_source_url ?? null,
    campaign_id: lead.campaign_id ?? null,
    spreadsheet_id: lead.spreadsheet_id ?? null,
  };

  let { error } = await supabase.from('leads').insert(row);

  // PGRST204 / 42703: the table exists but lacks one of the newer columns.
  if (error && (error.code === 'PGRST204' || error.code === '42703')) {
    if (!warnedAboutColumns) {
      warnedAboutColumns = true;
      logger.warn('[LeadStore] The leads table is missing columns. Run supabase/setup.sql in the Supabase SQL Editor.');
    }
    const basic = Object.fromEntries(Object.entries(row).filter(([key]) => ORIGINAL_COLUMNS.has(key)));
    ({ error } = await supabase.from('leads').insert(basic));
  }

  if (!error) return { outcome: 'saved' };
  if (error.code === '23505') return { outcome: 'duplicate' };
  return { outcome: 'error', message: error.message };
}

/** Loads what this user already has, so a new run only brings new businesses. */
export async function loadKnownLeads(userId: string): Promise<KnownLeads> {
  const known: KnownLeads = { domains: new Set(), emails: new Set(), phones: new Set() };
  const pageSize = 1000; // Supabase returns at most 1000 rows per request.
  let columns = 'id, domain, email, contact_phone';

  for (let from = 0; ; from += pageSize) {
    let { data, error } = await supabase
      .from('leads').select(columns).eq('user_id', userId).order('id').range(from, from + pageSize - 1);
    if (error && columns.includes('contact_phone')) {
      columns = 'id, domain, email';
      ({ data, error } = await supabase
        .from('leads').select(columns).eq('user_id', userId).order('id').range(from, from + pageSize - 1));
    }
    if (error) throw new Error(error.message);
    const rows = (data || []) as unknown as Array<{ domain?: string; email?: string; contact_phone?: string }>;
    for (const row of rows) {
      if (row.domain) known.domains.add(row.domain.toLowerCase());
      if (row.email) known.emails.add(row.email.toLowerCase());
      if (row.contact_phone) known.phones.add(row.contact_phone);
    }
    if (rows.length < pageSize) return known;
  }
}

export interface LeadFilter {
  type?: string | undefined;
  search?: string | undefined;
  campaignId?: string | undefined;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilter(query: any, filter: LeadFilter): any {
  if (filter.campaignId) query = query.or(`campaign_id.eq.${cleanTerm(filter.campaignId)},spreadsheet_id.eq.${cleanTerm(filter.campaignId)}`);
  if (filter.type === 'email') query = query.not('email', 'is', null);
  else if (filter.type === 'phone') query = query.not('contact_phone', 'is', null);
  else if (filter.type === 'no_website') query = query.is('website', null);
  const term = cleanTerm(filter.search || '');
  if (term) {
    query = query.or(
      ['business_name', 'email', 'website', 'search_keyword', 'contact_phone'].map((c) => `${c}.ilike.%${term}%`).join(','),
    );
  }
  return query;
}

// Characters with a meaning in PostgREST filter strings are removed.
function cleanTerm(value: string): string {
  return value.replace(/[(),"\\%*:]/g, ' ').trim();
}

export async function listLeads(userId: string, filter: LeadFilter, page: number, limit: number) {
  const from = (page - 1) * limit;
  const { data, count, error } = await applyFilter(
    supabase.from('leads').select('*', { count: 'exact' }).eq('user_id', userId), filter,
  ).order('created_at', { ascending: false }).order('id').range(from, from + limit - 1);
  if (error) throw new Error(error.message);
  return { leads: data || [], total: count || 0 };
}

export async function countLeads(userId: string) {
  const count = async (type: string) => {
    const { count: n, error } = await applyFilter(
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('user_id', userId), { type },
    );
    if (error) throw new Error(error.message || 'Could not count leads');
    return n || 0;
  };
  const [total, email, phone, noWebsite] = await Promise.all(['all', 'email', 'phone', 'no_website'].map(count));
  return { total, email, phone, noWebsite };
}

const CSV_COLUMNS: Array<[string, string]> = [
  ['Business', 'business_name'], ['Email', 'email'], ['Phone', 'contact_phone'], ['Website', 'website'],
  ['Address', 'address'], ['Country', 'country'], ['Keyword', 'search_keyword'],
  ['Contact page', 'contact_page'], ['Found on', 'created_at'],
];

export function toCsv(rows: Array<Record<string, unknown>>): string {
  const cell = (value: unknown, column: string) => {
    let text = value === null || value === undefined ? '' : String(value);
    // Text scraped from a website must not run as a formula when opened in Excel.
    // Phone numbers such as +44... are kept as they are.
    const isPhone = column === 'contact_phone' && /^\+?[\d\s().-]+$/.test(text);
    if (/^[=+\-@\t\r]/.test(text) && !isPhone) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = rows.map((row) => CSV_COLUMNS.map(([, key]) => cell(row[key], key)).join(','));
  // The BOM makes Excel read accented names correctly.
  return `\uFEFF${[CSV_COLUMNS.map(([title]) => title).join(','), ...lines].join('\r\n')}`;
}

export async function exportLeads(userId: string, filter: LeadFilter): Promise<string> {
  const rows: Array<Record<string, unknown>> = [];
  for (let page = 1; ; page++) {
    const { leads } = await listLeads(userId, filter, page, 1000);
    rows.push(...leads);
    if (leads.length < 1000) return toCsv(rows);
  }
}
