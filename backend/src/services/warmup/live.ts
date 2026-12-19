import { google } from 'googleapis';
import { supabase } from '../supabase';
import { getAuthenticatedClient } from '../googleAuth';
import { loadUserSettings, saveUserSettings } from '../userSettingsStore';
import { resolveSenderHeaders } from '../senderIdentity';
import { filterAllowedUserIds } from '../accessList';
import { logger } from '../../utils/logger';
import {
  DEFAULT_SETTINGS, MailApi, SenderIdentity, WarmupDeps, WarmupEngine, WarmupMessage, WarmupSettings, WarmupStore, clampMax,
} from './engine';

const TABLE = 'warmup_messages';

function throwIf(error: { message: string } | null) {
  if (error) throw new Error(`${error.message}. Run supabase/setup.sql if the warm-up table is missing.`);
}

const emailCache = new Map<string, string>();

export const supabaseWarmupStore: WarmupStore = {
  async getSettings(userId) {
    const all = (await loadUserSettings(userId)) || {};
    const s = { ...DEFAULT_SETTINGS, ...(all.warmup || {}) } as WarmupSettings;
    return { ...s, maxPerDay: clampMax(s.maxPerDay), replyRate: Math.min(0.9, Math.max(0, Number(s.replyRate) || 0)) };
  },
  async saveSettings(userId, settings) {
    await saveUserSettings(userId, { warmup: settings });
  },
  async enabledUserIds() {
    const { data, error } = await supabase.from('user_settings').select('user_id').eq('settings->warmup->>enabled', 'true');
    throwIf(error);
    return (data || []).map((r: { user_id: string }) => r.user_id);
  },
  async accountEmail(userId) {
    const hit = emailCache.get(userId);
    if (hit) return hit;
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (error || !data?.user?.email) return '';
    emailCache.set(userId, data.user.email.toLowerCase());
    return data.user.email.toLowerCase();
  },
  async insert(row) {
    const { error } = await supabase.from(TABLE).insert(row);
    throwIf(error);
  },
  async update(id, patch) {
    const { error } = await supabase.from(TABLE).update(patch).eq('id', id);
    throwIf(error);
  },
  async sentBy(userId, sinceIso) {
    const { data, error } = await supabase.from(TABLE).select('*').eq('sender_user_id', userId).gte('sent_at', sinceIso).order('sent_at', { ascending: false });
    throwIf(error);
    return (data || []) as WarmupMessage[];
  },
  async waitingFor(userId) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('*')
      .eq('recipient_user_id', userId)
      .or('status.eq.sent,and(reply_due_at.not.is.null,replied_at.is.null)')
      .order('sent_at', { ascending: true })
      .limit(100);
    throwIf(error);
    return (data || []) as WarmupMessage[];
  },
  async repliesToCheck(userId) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('*')
      .eq('sender_user_id', userId)
      .not('replied_at', 'is', null)
      .is('reply_status', null)
      .limit(100);
    throwIf(error);
    return (data || []) as WarmupMessage[];
  },
};

export async function gmailMailApi(userId: string): Promise<MailApi> {
  const gmail = google.gmail({ version: 'v1', auth: await getAuthenticatedClient(userId) });
  return {
    async send(raw, threadId) {
      const res = await gmail.users.messages.send({ userId: 'me', requestBody: threadId ? { raw, threadId } : { raw } });
      return { id: res.data.id || '', threadId: res.data.threadId || '' };
    },
    async messageIdHeader(id) {
      const res = await gmail.users.messages.get({ userId: 'me', id, format: 'metadata', metadataHeaders: ['Message-ID', 'Message-Id'] });
      const header = (res.data.payload?.headers || []).find((h) => /^message-id$/i.test(h.name || ''));
      if (!header?.value) throw new Error('Gmail did not return a Message-ID for the sent email.');
      return header.value.trim();
    },
    async findByMessageId(rfcId) {
      const q = `rfc822msgid:${rfcId.replace(/^<|>$/g, '')}`;
      const list = await gmail.users.messages.list({ userId: 'me', q, includeSpamTrash: true, maxResults: 1 });
      const id = list.data.messages?.[0]?.id;
      if (!id) return null;
      const msg = await gmail.users.messages.get({ userId: 'me', id, format: 'minimal' });
      return { id, threadId: msg.data.threadId || '', labelIds: msg.data.labelIds || [] };
    },
    async modify(id, add, remove) {
      await gmail.users.messages.modify({ userId: 'me', id, requestBody: { addLabelIds: add, removeLabelIds: remove } });
    },
  };
}

/** The address this member warms up: the From address chosen in Settings. */
export async function senderIdentity(userId: string): Promise<SenderIdentity> {
  const headers = await resolveSenderHeaders(userId);
  const account = await supabaseWarmupStore.accountEmail(userId);
  const nameMatch = headers.from?.match(/^"?([^"<]+?)"?\s*</);
  let name = nameMatch?.[1]?.trim() || '';
  if (!name) {
    const { data } = await supabase.from('user_profiles').select('display_name').eq('user_id', userId).maybeSingle();
    name = (data?.display_name as string) || '';
  }
  return { fromHeader: headers.from, fromEmail: headers.fromEmail || account, name };
}

export function liveDeps(): WarmupDeps {
  return {
    store: supabaseWarmupStore,
    mail: gmailMailApi,
    identity: senderIdentity,
    allowed: filterAllowedUserIds,
    now: () => new Date(),
    rng: Math.random,
    log: (m) => logger.info(m),
  };
}

export const warmupEngine = new WarmupEngine(liveDeps());
