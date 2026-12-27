'use client';

import { useEffect, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { playTone } from '../lib/notifications';

/** Chrome's install prompt event (not in the standard DOM types). */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Registers the service worker once, so the site can be installed and works with the Android app. */
export function ServiceWorkerSetup() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => undefined);
    // A notification that arrives while the app is open asks the app to play its tone.
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'play-tone') playTone();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);
  return null;
}

/** "Install app" in the sidebar: shown on Android Chrome and desktop Chrome/Edge when the app can be installed. */
export function InstallAppButton({ className = '' }: { className?: string }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    // Already running as the installed app: nothing to offer.
    const timer = standalone ? window.setTimeout(() => setInstalled(true), 0) : undefined;
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.clearTimeout(timer);
    };
  }, []);

  if (installed || !prompt) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') setPrompt(null);
      }}
      className={`inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#23408F] hover:underline ${className}`}
    >
      <Download className="h-3.5 w-3.5" /> Install app
    </button>
  );
}

/** The Android app's file, served from public/downloads. Change APK_VERSION when the file is replaced. */
const APK_VERSION = '1';
export const APK_URL = `/downloads/dev-scales.apk?v=${APK_VERSION}`;

/**
 * Downloads the Android app (APK). Hidden inside the installed app itself.
 * `compact` is the small phone top-bar version; `androidOnly` hides it on iPhones and computers.
 */
export function DownloadApkButton({ className = '', compact = false, androidOnly = false }: { className?: string; compact?: boolean; androidOnly?: boolean }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const installed =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      document.referrer.startsWith('android-app://') ||
      new URLSearchParams(window.location.search).get('source') === 'app';
    const android = /android/i.test(navigator.userAgent);
    const timer = window.setTimeout(() => setShow(!installed && (!androidOnly || android)), 0);
    return () => window.clearTimeout(timer);
  }, [androidOnly]);

  if (!show) return null;
  return (
    <a
      href={APK_URL}
      download="Dev Scales.apk"
      title="Download the Android app (1.1 MB)"
      className={
        className ||
        (compact
          ? 'inline-flex items-center gap-1.5 rounded-[5px] border border-[#C5CAD3] px-2.5 py-1 text-[13px] font-semibold text-[#23408F]'
          : 'inline-flex items-center gap-1.5 text-[13px] font-medium text-[#23408F] hover:underline')
      }
    >
      <Smartphone className="h-3.5 w-3.5" />
      {compact ? 'Get app' : 'Download Android app'}
    </a>
  );
}

