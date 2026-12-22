'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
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
