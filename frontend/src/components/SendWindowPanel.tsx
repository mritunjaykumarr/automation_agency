'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

export interface SendWindow {
  enabled: boolean;
  /** 'working' = 9 am – 5 pm their time; 'best' = 8–10 am and 1–3 pm. */
  hours: 'working' | 'best';
  afternoon: boolean;
  days: number[];
  holidayBreak: boolean;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const REGIONS: Array<{ label: string; zone: string }> = [
  { label: 'UK', zone: 'Europe/London' },
  { label: 'US and Canada, East Coast', zone: 'America/New_York' },
  { label: 'US Central', zone: 'America/Chicago' },
  { label: 'US Mountain', zone: 'America/Denver' },
  { label: 'US and Canada, West Coast', zone: 'America/Los_Angeles' },
];

/** The moment it is `hour`:00 today in `zone`. */
function atLocalHour(zone: string, hour: number, now = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(now).map((p) => [p.type, p.value]),
  );
  const wallAsUtc = (d: Date) => {
    const q = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
        .formatToParts(d).map((p) => [p.type, p.value]),
    );
    return Date.UTC(Number(q.year), Number(q.month) - 1, Number(q.day), Number(q.hour), Number(q.minute));
  };
  let guess = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hour);
  for (let i = 0; i < 2; i++) guess -= wallAsUtc(new Date(guess)) - Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hour);
  return new Date(guess);
}

const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const range = (zone: string, from: number, to: number) => `${clock(atLocalHour(zone, from))} – ${clock(atLocalHour(zone, to))}`;

const DEFAULTS: SendWindow = { enabled: true, hours: 'working', afternoon: true, days: [1, 2, 3, 4, 5], holidayBreak: false };

/** Settings: emails and follow-ups go out in each lead's working hours, in their own time zone. */
export function SendWindowPanel() {
  const token = useAuthStore((state) => state.session?.access_token);
  const [value, setValue] = useState<SendWindow | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const myZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

  useEffect(() => {
    if (!token) return;
    api<{ sendWindow?: SendWindow }>('/api/campaigns/sending-settings', token)
      .then((data) => setValue((current) => current ?? { ...DEFAULTS, ...data.sendWindow }))
      .catch((err: Error) => setNotice({ ok: false, text: err.message }));
  }, [token]);

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setNotice(null);
    try {
      await api('/api/campaigns/sending-settings', token, { method: 'PUT', body: JSON.stringify({ sendWindow: value }) });
      setNotice({
        ok: true,
        text: !value.enabled
          ? 'Saved. Emails will go out as soon as they are ready.'
          : value.hours === 'working'
            ? 'Saved. Emails, follow-ups and replies go out between 9 am and 5 pm in each lead’s own time.'
            : 'Saved. Emails, follow-ups and replies go out 8–10 am and 1–3 pm in each lead’s own time.',
      });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setSaving(false);
  };

  const toggleDay = (day: number) => {
    if (!value) return;
    const days = value.days.includes(day) ? value.days.filter((d) => d !== day) : [...value.days, day].sort();
    if (days.length) setValue({ ...value, days });
  };

  return (
    <section className="desk-panel p-6" aria-labelledby="send-window-title">
      <h2 id="send-window-title" className="text-[17px] font-semibold">When emails go out</h2>
      <p className="mt-1 max-w-[68ch] text-[14px] text-[#5E6573]">
        First emails, follow-ups and your replies wait for the lead’s working hours in their own time zone, so a
        business in London and one in Los Angeles each get your email during their day. The app works out where each
        lead is from the city searched and their phone number.
      </p>

      {!value ? (
        !notice && <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-[#23408F]" />
      ) : (
        <>
          <label className="mt-5 flex items-start gap-3 text-[14px]">
            <input type="checkbox" checked={value.enabled} onChange={(e) => setValue({ ...value, enabled: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[#23408F]" />
            <span>
              <span className="font-semibold">Send only at the right time for each lead</span>
              <span className="block text-[13px] text-[#5E6573]">Turn this off to send as soon as an email is ready.</span>
            </span>
          </label>

          <fieldset disabled={!value.enabled} className="mt-4 space-y-4 disabled:opacity-50">
            <div role="radiogroup" aria-labelledby="send-hours" className="space-y-2.5">
              <span className="text-[13px] font-semibold" id="send-hours">Hours, their time</span>
              <label className="flex items-start gap-3 text-[14px]">
                <input type="radio" name="send-hours" checked={value.hours === 'working'} onChange={() => setValue({ ...value, hours: 'working' })} className="mt-0.5 h-4 w-4 accent-[#23408F]" />
                <span>
                  Working hours, 9 am – 5 pm
                  <span className="block text-[13px] text-[#5E6573]">Recommended. Spreads your emails over the whole working day.</span>
                </span>
              </label>
              <label className="flex items-start gap-3 text-[14px]">
                <input type="radio" name="send-hours" checked={value.hours === 'best'} onChange={() => setValue({ ...value, hours: 'best', afternoon: true })} className="mt-0.5 h-4 w-4 accent-[#23408F]" />
                <span>
                  Best hours only, 8–10 am and 1–3 pm
                  <span className="block text-[13px] text-[#5E6573]">When people tend to clear their inbox. Fewer emails go out per day.</span>
                </span>
              </label>
            </div>
            <label className="flex items-start gap-3 text-[14px]">
              <input type="checkbox" checked={value.holidayBreak} onChange={(e) => setValue({ ...value, holidayBreak: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[#23408F]" />
              <span>
                Pause from 24 December to 2 January
                <span className="block text-[13px] text-[#5E6573]">Optional. Many small businesses are closed then.</span>
              </span>
            </label>
            <div>
              <span className="text-[13px] font-semibold" id="send-days">Sending days, their time</span>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-labelledby="send-days">
                {DAYS.map((name, i) => {
                  const on = value.days.includes(i + 1);
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleDay(i + 1)}
                      className={`h-9 min-w-[48px] rounded-[5px] border px-2 text-[13px] font-semibold cursor-pointer ${on ? 'border-[#23408F] bg-[#23408F] text-[#fff]' : 'border-[#C5CAD3] bg-[#fff] text-[#1B1F27] hover:border-[#23408F]'}`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative overflow-x-auto">
              <table className="mt-1 w-full min-w-[360px] border-collapse text-left text-[13.5px]">
                <caption className="pb-2 text-left text-[13px] text-[#5E6573]">Today, in your time ({myZone.replace(/_/g, ' ')})</caption>
                <thead>
                  <tr className="border-b border-[#DDE0E6] text-[13px] text-[#5E6573]">
                    <th scope="col" className="py-2 pr-3 font-semibold">Leads in</th>
                    {value.hours === 'working' ? (
                      <th scope="col" className="py-2 font-semibold">Their 9 am – 5 pm</th>
                    ) : (
                      <>
                        <th scope="col" className="py-2 pr-3 font-semibold">Their 8–10 am</th>
                        <th scope="col" className="py-2 font-semibold">Their 1–3 pm</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {REGIONS.map((r) => (
                    <tr key={r.zone} className="border-b border-[#EEF0F3]">
                      <th scope="row" className="py-2 pr-3 font-normal">{r.label}</th>
                      {value.hours === 'working' ? (
                        <td className="py-2 tabular-nums">{range(r.zone, 9, 17)}</td>
                      ) : (
                        <>
                          <td className="py-2 pr-3 tabular-nums">{range(r.zone, 8, 10)}</td>
                          <td className="py-2 tabular-nums">{range(r.zone, 13, 15)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[13px] text-[#5E6573]">
              Clock changes in spring and autumn are handled by themselves. Keep the server awake (an uptime monitor on Render) so it is running when the windows open.
            </p>
          </fieldset>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={save} disabled={saving} className="desk-btn">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save sending times
            </button>
          </div>
        </>
      )}
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`mt-3 text-[13.5px] ${notice.ok ? 'text-[#1D6B3A]' : 'text-[#B42330]'}`}>{notice.text}</p>
      )}
    </section>
  );
}
