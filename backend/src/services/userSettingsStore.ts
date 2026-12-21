import { supabase } from './supabase';
import { logger } from '../utils/logger';

/**
 * Small per-user settings document (Supabase `user_settings`).
 * Holds the things that must survive a restart: automation mode, send limits
 * and how many emails were sent in the current 24 hours.
 */
const pending = new Map<string, Promise<void>>();
let warned = false;

function warnOnce(message: string) {
  if (warned) return;
  warned = true;
  logger.warn(`[Settings] Settings are only kept in memory: ${message}. Run supabase/setup.sql to fix this.`);
}

/** Returns null when the settings could not be read (as opposed to {} = none saved). */
export async function loadUserSettings(userId: string): Promise<Record<string, any> | null> {
  try {
    const { data, error } = await supabase.from('user_settings').select('settings').eq('user_id', userId).maybeSingle();
    if (error) {
      warnOnce(error.message);
      return null;
    }
    return (data?.settings as Record<string, any>) || {};
  } catch (err: any) {
    warnOnce(err.message);
    return null;
  }
}

/** Merges a patch into the saved settings. Writes for one user run one after another. */
export function saveUserSettings(userId: string, patch: Record<string, unknown>): Promise<void> {
  const previous = pending.get(userId) || Promise.resolve();
  const next = previous.then(async () => {
    const current = await loadUserSettings(userId);
    if (current === null) return;
    const { error } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, settings: { ...current, ...patch } }, { onConflict: 'user_id' });
    if (error) warnOnce(error.message);
  }).catch((err: any) => warnOnce(err.message));
  pending.set(userId, next);
  return next;
}

/** Changes the saved settings with a function of the current ones. Runs in turn with other writes for this user. */
export function updateUserSettings(userId: string, change: (current: Record<string, any>) => Record<string, unknown>): Promise<void> {
  const previous = pending.get(userId) || Promise.resolve();
  const next = previous.then(async () => {
    const current = await loadUserSettings(userId);
    if (current === null) return;
    const { error } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, settings: { ...current, ...change(current) } }, { onConflict: 'user_id' });
    if (error) warnOnce(error.message);
  }).catch((err: any) => warnOnce(err.message));
  pending.set(userId, next);
  return next;
}

/** Every user's saved settings, for jobs that resume after a restart. */
export async function allUserSettings(): Promise<Array<{ user_id: string; settings: Record<string, any> }>> {
  try {
    const { data, error } = await supabase.from('user_settings').select('user_id, settings');
    if (error) return [];
    return (data || []) as any;
  } catch {
    return [];
  }
}
