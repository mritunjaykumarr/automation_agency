'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Download, Loader2, Volume2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import {
  currentSubscription,
  notificationsSupported,
  playTone,
  sendTestNotification,
  setToneEnabled,
  toneEnabled,
  turnOffNotifications,
  turnOnNotifications,
} from '../lib/notifications';

/** Settings: phone notifications and the notification tone. */
export function NotificationPanel() {
  const token = useAuthStore((state) => state.session?.access_token);
  const [supported, setSupported] = useState(true);
  const [onHere, setOnHere] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(true);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    // Read once in the browser: support, this device's sign-up and the sound choice.
    const ok = notificationsSupported();
    void currentSubscription()
      .then((sub) => {
        setSupported(ok);
        setOnHere(Boolean(sub));
        setSound(toneEnabled());
      })
      .catch(() => setOnHere(false));
  }, []);

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ ok: true, text: await work() });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  };

  return (
    <section className="desk-panel p-6" aria-labelledby="notify-title">
      <h2 id="notify-title" className="text-[17px] font-semibold">Phone notifications</h2>
      <p className="mt-1 max-w-[68ch] text-[14px] text-[#5E6573]">
        Get a notification with the Dev Scales tone when a lead replies or books a meeting, when a search finishes, when emails are
        written or sent, and when something needs you, such as the daily limit or a Gmail reconnect. Turn it on separately on each
        phone or computer.
      </p>

      {!supported ? (
        <p className="mt-4 text-[14px] text-[#8A5A00]">
          This browser can&rsquo;t show notifications. On Android, open the Dev Scales app or Chrome. On iPhone, add the app to your home
          screen first (Share, then Add to Home Screen) and open it from there.
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {onHere ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#1D6B3A]">
                <Bell className="h-4 w-4" /> On for this device
              </span>
              <button type="button" disabled={busy} className="desk-btn" onClick={() => run(async () => {
                const sent = await sendTestNotification(token);
                return sent ? 'Test sent. It should arrive in a few seconds.' : 'No device got the test. Turn notifications off and on again here.';
              })}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send a test
              </button>
              <button type="button" disabled={busy} className="desk-btn-quiet" onClick={() => run(async () => {
                await turnOffNotifications(token);
                setOnHere(false);
                return 'Notifications are off for this device.';
              })}>
                <BellOff className="h-4 w-4" /> Turn off here
              </button>
            </>
          ) : (
            <button type="button" disabled={busy || onHere === null} className="desk-btn" onClick={() => run(async () => {
              const devices = await turnOnNotifications(token);
              setOnHere(true);
              return `Notifications are on. ${devices} ${devices === 1 ? 'device gets' : 'devices get'} them.`;
            })}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Turn on notifications
            </button>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-[#E4E6EB] pt-4">
        <label className="flex items-start gap-3 text-[14px]">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => {
              setSound(e.target.checked);
              setToneEnabled(e.target.checked);
              if (e.target.checked) playTone(true);
            }}
            className="mt-0.5 h-4 w-4 accent-[#23408F]"
          />
          <span>
            <span className="font-semibold">Play the Dev Scales tone while the app is open</span>
            <span className="block text-[13px] text-[#5E6573]">When the app is open, its tone plays instead of the phone&rsquo;s notification sound.</span>
          </span>
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className="desk-btn-quiet" onClick={() => playTone(true)}>
            <Volume2 className="h-4 w-4" /> Play the tone
          </button>
          <a href="/sounds/dev-scales-tone.ogg" download="Dev Scales tone.ogg" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#23408F] hover:underline">
            <Download className="h-3.5 w-3.5" /> Download the tone
          </a>
        </div>
        <p className="mt-2 max-w-[68ch] text-[13px] text-[#5E6573]">
          When the app is closed, Android plays the sound chosen for the app. To use the Dev Scales tone there too: download it, then
          open Settings, Apps, Dev Scales, Notifications, pick the notification category, tap Sound and choose the downloaded file.
        </p>
      </div>

      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`mt-3 text-[13.5px] ${notice.ok ? 'text-[#1D6B3A]' : 'text-[#B42330]'}`}>{notice.text}</p>
      )}
    </section>
  );
}
