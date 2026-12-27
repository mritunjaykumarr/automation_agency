'use client';

/**
 * Phone and browser notifications, and the app's own tone.
 * The tone plays when the app is open (from a notification, or from live
 * updates on devices without notifications), unless turned off in Settings.
 */
import { BACKEND_URL } from './api';

const SOUND_KEY = 'devscales-notification-sound';
let audio: HTMLAudioElement | null = null;
let lastPlay = 0;

export function toneEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setToneEnabled(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the page closes */
  }
}

/** Plays the Dev Scales tone. Several events at once play it once. */
export function playTone(force = false) {
  if (!force && !toneEnabled()) return;
  const now = Date.now();
  if (!force && now - lastPlay < 1500) return;
  lastPlay = now;
  try {
    audio ??= new Audio('/sounds/notify.mp3');
    audio.currentTime = 0;
    void audio.play().catch(() => undefined); // browsers block sound until the page was touched once
  } catch {
    /* no audio support */
  }
}

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registration() {
  return navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready);
}

/** This device's current sign-up, if notifications are on here. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!notificationsSupported()) return null;
  return (await registration()).pushManager.getSubscription();
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function post(path: string, token: string | undefined, body: unknown) {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'That did not work. Try again.');
  return data;
}

/** Asks for permission and signs this device up. Returns how many devices get notifications. */
export async function turnOnNotifications(token: string | undefined): Promise<number> {
  if (!notificationsSupported()) throw new Error('This browser cannot show notifications. On iPhone, add the app to your home screen first.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked for this app. Allow them in your phone or browser settings, then try again.'
      : 'Notifications were not allowed.');
  }
  const reg = await registration();
  const { publicKey } = await fetch(`${BACKEND_URL}/api/push/key`).then((r) => r.json());
  if (!publicKey) throw new Error('The server could not give a notification key. Try again in a minute.');
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const data = await post('/api/push/subscribe', token, { subscription: sub.toJSON() });
  return data.devices;
}

export async function turnOffNotifications(token: string | undefined): Promise<number> {
  const sub = await currentSubscription();
  if (!sub) return 0;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => undefined);
  const data = await post('/api/push/unsubscribe', token, { endpoint });
  return data.devices;
}

export async function sendTestNotification(token: string | undefined): Promise<number> {
  const data = await post('/api/push/test', token, {});
  return data.sent;
}
