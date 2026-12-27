'use client';

import { AccessManager } from './AccessManager';
import { SenderPicker } from './SenderSettings';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';
import { SetupChecklist } from './SetupChecklist';
import { SendWindowPanel } from './SendWindowPanel';
import { NotificationPanel } from './NotificationPanel';
import { AiKeysPanel } from './AiKeysPanel';
import { SerperKeysPanel } from './SerperKeysPanel';

type Profile = Record<'display_name' | 'title' | 'agency_name' | 'portfolio_url' | 'calendly_url' | 'email' | 'phone' | 'postal_address', string>;
type Defaults = Partial<Omit<Profile, 'display_name'>>;

const FIELDS: Array<{ key: keyof Profile; label: string; hint?: string; type?: string }> = [
  { key: 'display_name', label: 'Your name', hint: 'The name your leads see. The other details are filled in for The Dev Scales.' },
  { key: 'title', label: 'Your role' },
  { key: 'agency_name', label: 'Agency name' },
  { key: 'portfolio_url', label: 'Website', type: 'url' },
  { key: 'email', label: 'Contact email', type: 'email' },
  { key: 'phone', label: 'Phone', hint: 'With country code, so people abroad can call.', type: 'tel' },
  { key: 'calendly_url', label: 'Booking link', hint: 'Your Calendly page. Leave empty to leave it out.', type: 'url' },
  { key: 'postal_address', label: 'Business address', hint: 'The US and Canada require one in business emails.' },
];

/** The sender details that appear in every email, with a preview of the result. */
export function SettingsTab({ owner = false }: { owner?: boolean }) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    Promise.all([api<Profile & { defaults?: Defaults }>('/api/leads/profile', token), api<{ subject: string; html: string }>('/api/leads/profile/preview', token)])
      .then(([{ defaults: builtIn, ...saved }, example]) => {
        setProfile((current) => current ?? saved); // keep edits when the session refreshes
        setDefaults(builtIn ?? null);
        setPreview(example);
      })
      .catch((err: Error) => setNotice({ ok: false, text: err.message }));
  }, [token]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await api<{ message: string }>('/api/leads/profile', token, { method: 'PUT', body: JSON.stringify(profile) });
      setPreview(await api('/api/leads/profile/preview', token));
      setNotice({ ok: true, text: result.message });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    setSaving(false);
  };

  // Every detail except the name goes back to The Dev Scales values. Nothing is saved until "Save details".
  const useDefaults = () => {
    if (!profile || !defaults) return;
    setProfile({ ...profile, ...defaults });
    setNotice({ ok: true, text: 'The Dev Scales details are filled in. Press Save details to keep them.' });
  };
  const differsFromDefaults = Boolean(profile && defaults && (Object.keys(defaults) as Array<keyof Defaults>).some((k) => (profile[k] || '') !== (defaults[k] || '')));

  return (
    <div className="space-y-5">
      <SetupChecklist always />
      <section className="desk-panel p-6"><SenderPicker /></section>
      <SerperKeysPanel />
      <AiKeysPanel />
      <NotificationPanel />
      <SendWindowPanel />
      {owner && <AccessManager />}
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`rounded-xl border px-4 py-3 text-sm ${notice.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100' : 'border-red-900/40 bg-red-950/40 text-red-200'}`}>{notice.text}</p>
      )}
      {!profile ? (!notice && <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-violet-400" />) : (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <form onSubmit={save} className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-6">
            <h2 className="text-lg font-bold text-white">Sender details</h2>
            <p className="mt-1 text-sm text-zinc-400">These appear under every email, so people know who you are and how to reach you.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {FIELDS.map((field) => (
                <label key={field.key} className="text-xs font-semibold text-zinc-300">
                  {field.label}
                  <input
                    type={field.type || 'text'}
                    value={profile[field.key]}
                    onChange={(e) => setProfile({ ...profile, [field.key]: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-normal text-white outline-none focus:border-violet-500"
                  />
                  {field.hint && <span className="mt-1 block font-normal text-zinc-500">{field.hint}</span>}
                </label>
              ))}
            </div>
            <button type="submit" disabled={saving} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50 cursor-pointer">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save details
            </button>
            {differsFromDefaults && (
              <button type="button" onClick={useDefaults} className="desk-btn-quiet mt-6 ml-3">
                Use The Dev Scales details
              </button>
            )}
          </form>
          {preview && (
            <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/35 p-6">
              <h2 className="text-lg font-bold text-white">Email preview</h2>
              <p className="mt-1 text-sm text-zinc-400">An example for an invented business. Real emails are written for each lead.</p>
              <div className="mt-5 overflow-hidden rounded-xl bg-[#ffffff]">
                <p className="border-b border-zinc-800 px-5 py-3 text-sm font-semibold text-zinc-100">{preview.subject}</p>
                <iframe title="Email preview" sandbox="" srcDoc={`<body style="margin:20px">${preview.html}</body>`} className="h-[560px] w-full" />
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
