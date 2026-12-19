import { supabase } from './supabase';
import { logger } from '../utils/logger';

/**
 * Who may use the app.
 *
 * Owners come from OWNER_EMAILS (comma separated) and can always sign in. They
 * add and remove everyone else from the Settings page; that list lives in the
 * allowed_users table. Anyone else who signs in with Google is refused before
 * any of their Google tokens are stored.
 *
 * Set OPEN_ACCESS=true to switch the lock off (not recommended).
 */

const DEFAULT_OWNER = 'support@thedevscales.online';
const CACHE_MS = 30_000;

let cache: { emails: Set<string>; at: number } | null = null;

export function normaliseEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function ownerEmails(): string[] {
  const raw = process.env.OWNER_EMAILS || DEFAULT_OWNER;
  return raw.split(',').map(normaliseEmail).filter(Boolean);
}

export function isOwner(email?: string | null): boolean {
  return ownerEmails().includes(normaliseEmail(email));
}

export function accessIsOpen(): boolean {
  return String(process.env.OPEN_ACCESS || '').toLowerCase() === 'true';
}

async function loadAllowed(): Promise<Set<string>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.emails;
  const { data, error } = await supabase.from('allowed_users').select('email');
  if (error) {
    // Fail closed: if the table is missing, only owners get in.
    logger.warn(`[Access] Could not read allowed_users (${error.message}). Only owners can sign in. Run supabase/setup.sql.`);
    return new Set();
  }
  const emails = new Set((data || []).map((row: { email: string }) => normaliseEmail(row.email)));
  cache = { emails, at: Date.now() };
  return emails;
}

export function clearAccessCache() {
  cache = null;
}

export async function isAllowed(email?: string | null): Promise<boolean> {
  if (accessIsOpen()) return true;
  const e = normaliseEmail(email);
  if (!e) return false;
  if (isOwner(e)) return true;
  return (await loadAllowed()).has(e);
}

export interface AllowedUser {
  email: string;
  note: string | null;
  added_by: string | null;
  created_at: string;
  owner?: boolean;
}

export async function listAllowed(): Promise<AllowedUser[]> {
  const { data, error } = await supabase
    .from('allowed_users')
    .select('email, note, added_by, created_at')
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const owners: AllowedUser[] = ownerEmails().map((email) => ({ email, note: 'Owner', added_by: null, created_at: '', owner: true }));
  const rest = (data || []).filter((row: AllowedUser) => !isOwner(row.email));
  return [...owners, ...rest];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function addAllowed(email: string, addedBy: string, note?: string): Promise<AllowedUser> {
  const e = normaliseEmail(email);
  if (!EMAIL_RE.test(e)) throw new Error('Enter a full email address, like name@gmail.com.');
  const { data, error } = await supabase
    .from('allowed_users')
    .upsert({ email: e, added_by: normaliseEmail(addedBy), note: note?.trim() || null }, { onConflict: 'email' })
    .select('email, note, added_by, created_at')
    .single();
  if (error) throw new Error(error.message);
  clearAccessCache();
  return data as AllowedUser;
}

/** Finds the app account for an email, if that person has ever signed in. */
async function findUserIdByEmail(email: string): Promise<string | null> {
  const target = normaliseEmail(email);
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 }).catch(() => ({ data: null, error: true }));
    if (error || !data) return null;
    const hit = data.users.find((u) => normaliseEmail(u.email) === target);
    if (hit) return hit.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

/**
 * Removes someone's access. Their stored Google tokens are deleted at once, so
 * the app stops reading their inbox or sending from their Gmail straight away.
 */
export async function removeAllowed(email: string): Promise<void> {
  const e = normaliseEmail(email);
  if (isOwner(e)) throw new Error('Owners are set in OWNER_EMAILS on the server and cannot be removed here.');
  const { error } = await supabase.from('allowed_users').delete().eq('email', e);
  if (error) throw new Error(error.message);
  clearAccessCache();
  const userId = await findUserIdByEmail(e);
  if (userId) {
    const { error: tokenError } = await supabase.from('user_tokens').delete().eq('user_id', userId);
    if (tokenError) logger.error(`[Access] Removed ${e} but could not delete their Google tokens: ${tokenError.message}`);
  }
}

/**
 * For background jobs: which of these user IDs still have access.
 * Looks up every account's email once per call.
 */
export async function filterAllowedUserIds(userIds: string[]): Promise<string[]> {
  if (accessIsOpen() || userIds.length === 0) return userIds;
  const emailById = new Map<string, string>();
  try {
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data) throw new Error(error?.message || 'no data');
      for (const u of data.users) emailById.set(u.id, normaliseEmail(u.email));
      if (data.users.length < 200) break;
    }
  } catch (err: any) {
    // Removed people have their Google tokens deleted anyway, so carrying on
    // is safe and keeps reply checks running for everyone else.
    logger.warn(`[Access] Could not list accounts (${err.message}); checking replies for all connected accounts this round.`);
    return userIds;
  }
  const result: string[] = [];
  for (const id of userIds) {
    if (await isAllowed(emailById.get(id))) result.push(id);
  }
  return result;
}
