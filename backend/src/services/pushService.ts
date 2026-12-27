/**
 * Phone notifications (Web Push). Works in the installed app on Android,
 * in Chrome/Edge on computers, and on iPhone once the app is on the home
 * screen. The server's push keys are made on first use and kept in Supabase
 * (table app_secrets), so there is nothing to set up.
 */
import webpush from 'web-push';
import { supabase } from './supabase';
import { logger } from '../utils/logger';

export interface PushMessage {
  title: string;
  body: string;
  /** Page to open when the notification is tapped. */
  url?: string;
  /** Notifications with the same tag replace each other instead of piling up. */
  tag?: string;
  /** Progress updates: replace the old one without sound or vibration. */
  quiet?: boolean;
}

type Keys = { publicKey: string; privateKey: string };
let keys: Keys | null = null;
let loading: Promise<Keys> | null = null;

async function vapidKeys() {
  if (keys) return keys;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else {
    loading ??= (async () => {
      const { data } = await supabase.from('app_secrets').select('value').eq('name', 'vapid').maybeSingle();
      if (data?.value?.publicKey) return data.value as Keys;
      const made = webpush.generateVAPIDKeys();
      const { error } = await supabase.from('app_secrets').upsert({ name: 'vapid', value: made }, { onConflict: 'name' });
      if (error) throw new Error(`Could not save the push keys (run supabase/setup.sql): ${error.message}`);
      // Another server may have saved keys at the same time: use whatever is stored.
      const { data: stored } = await supabase.from('app_secrets').select('value').eq('name', 'vapid').maybeSingle();
      return (stored?.value as typeof made) || made;
    })().finally(() => {
      loading = null;
    });
    keys = await loading;
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:info@thedevscales.online', keys!.publicKey, keys!.privateKey);
  return keys!;
}

export async function pushPublicKey(): Promise<string> {
  return (await vapidKeys()).publicKey;
}

export async function saveSubscription(userId: string, sub: any, userAgent: string) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) throw new Error('This browser did not give a usable notification address.');
  const { error } = await supabase.from('push_subscriptions').upsert(
    { user_id: userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: userAgent.slice(0, 300), last_used_at: new Date().toISOString() },
    { onConflict: 'endpoint' },
  );
  if (error) throw new Error(error.message);
}

export async function removeSubscription(userId: string, endpoint: string) {
  await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint);
}

export async function subscriptionCount(userId: string): Promise<number> {
  const { data } = await supabase.from('push_subscriptions').select('endpoint').eq('user_id', userId);
  return data?.length || 0;
}

/** Sends to every phone and computer the user turned notifications on for. Never throws. */
export async function sendPush(userId: string, message: PushMessage): Promise<number> {
  try {
    const { data: subs } = await supabase.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', userId);
    if (!subs?.length) return 0;
    await vapidKeys();
    const payload = JSON.stringify({ ...message, url: message.url || '/?source=notification' });
    let sent = 0;
    await Promise.all(
      subs.map(async (s: any) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 24 * 3600, urgency: message.quiet ? 'normal' : 'high', topic: message.tag?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined });
          sent++;
        } catch (err: any) {
          // The phone removed the app or turned notifications off: forget that address.
          if (err?.statusCode === 404 || err?.statusCode === 410) await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
          else logger.warn(`[Push] Could not notify: ${err?.statusCode || ''} ${String(err?.body || err?.message).slice(0, 160)}`);
        }
      }),
    );
    return sent;
  } catch (err: any) {
    logger.warn(`[Push] ${err?.message || err}`);
    return 0;
  }
}

/** Fire-and-forget wrapper for event handlers. */
export function notify(userId: string | undefined | null, message: PushMessage) {
  if (userId) void sendPush(userId, message);
}
