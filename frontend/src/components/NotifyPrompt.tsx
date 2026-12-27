'use client';

import { useEffect, useState } from 'react';
import { Bell, Loader2, X } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { BACKEND_URL } from '../lib/api';
import { currentSubscription, notificationsSupported, turnOnNotifications } from '../lib/notifications';

const DISMISSED = 'devscales-notify-prompt-dismissed';

/**
 * Asks this device to turn on notifications, so campaign progress shows in the phone's notification panel.
 * A device that is already signed up is quietly re-sent to the server, in case the server lost it.
 */
export function NotifyPrompt() {
  const token = useAuthStore((state) => state.session?.access_token);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      if (!notificationsSupported()) return;
      const sub = await currentSubscription().catch(() => null);
      if (sub) {
        // Signed up here already: make sure the server has it.
        await fetch(`${BACKEND_URL}/api/push/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        }).catch(() => undefined);
        return;
      }
      let dismissed = false;
      try {
        dismissed = localStorage.getItem(DISMISSED) === '1';
      } catch {
        // Storage can be unavailable; show the prompt.
      }
      if (!cancelled && !dismissed) setShow(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!show) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED, '1');
    } catch {
      // Ignore: it will just ask again next time.
    }
    setShow(false);
  };

  if (done) {
    return (
      <div role="status" className="flex items-center justify-between gap-3 rounded-[6px] border border-[#B9DCC4] bg-[#EEF7F1] px-4 py-3 text-[14px] text-[#1D6B3A]">
        Notifications are on for this device. Campaign progress will show in your notification panel.
        <button type="button" onClick={() => setShow(false)} aria-label="Close" className="shrink-0 p-1"><X className="h-4 w-4" /></button>
      </div>
    );
  }

  return (
    <div className="rounded-[6px] border border-[#C9D4EE] bg-[#F2F5FB] px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Bell className="h-5 w-5 shrink-0 text-[#23408F]" />
        <p className="min-w-[14rem] flex-1 text-[14px] text-[#1B1F27]">
          <span className="font-semibold">See campaign progress on this device.</span>{' '}
          <span className="text-[#5E6573]">Progress, finished steps and replies show in your notification panel, even when the app is closed.</span>
        </p>
        <span className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={busy}
            className="desk-btn"
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await turnOnNotifications(token);
                setDone(true);
              } catch (err) {
                setError((err as Error).message);
              }
              setBusy(false);
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Turn on
          </button>
          <button type="button" onClick={dismiss} className="desk-btn-quiet">Not now</button>
        </span>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-[#871A22]">{error}</p>}
    </div>
  );
}
