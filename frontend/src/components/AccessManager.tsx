'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Trash2, UserPlus } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

interface Person { email: string; note: string | null; created_at: string; owner?: boolean }

/** Owners decide which Google accounts may sign in. */
export function AccessManager() {
  const { session } = useAuthStore();
  const token = session?.access_token;
  const [people, setPeople] = useState<Person[] | null>(null);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ users: Person[] }>('/api/access/users', token);
      setPeople(data.users);
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
      setPeople([]);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api<{ users: Person[] }>('/api/access/users', token)
      .then((data) => { if (!cancelled) setPeople(data.users); })
      .catch((err: Error) => { if (!cancelled) { setMessage({ ok: false, text: err.message }); setPeople([]); } });
    return () => { cancelled = true; };
  }, [token]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('add');
    setMessage(null);
    try {
      await api('/api/access/users', token, { method: 'POST', body: JSON.stringify({ email, note }) });
      setMessage({ ok: true, text: `${email.trim().toLowerCase()} can now sign in with Google.` });
      setEmail('');
      setNote('');
      await load();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (person: Person) => {
    if (!window.confirm(`Remove ${person.email}? They are signed out of the app and it stops using their Gmail straight away.`)) return;
    setBusy(person.email);
    setMessage(null);
    try {
      await api(`/api/access/users/${encodeURIComponent(person.email)}`, token, { method: 'DELETE' });
      setMessage({ ok: true, text: `${person.email} no longer has access.` });
      await load();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="desk-panel p-6">
      <h2 className="text-[17px] font-semibold">Who can sign in</h2>
      <p className="mt-1 max-w-[68ch] text-[14px] text-[#5E6573]">
        Only the Google accounts listed here can use the app. Anyone else who tries to sign in is turned away before the app stores any access to their Gmail or Sheets.
      </p>

      <form onSubmit={add} className="mt-5 grid gap-3 sm:grid-cols-[1fr_200px_auto]">
        <label className="block">
          <span className="text-[13px] font-semibold">Google email</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" className="mt-1 w-full rounded-[5px] border border-[#C5CAD3] bg-[#fff] px-3 py-2 text-[14px] outline-none focus:border-[#23408F]" />
        </label>
        <label className="block">
          <span className="text-[13px] font-semibold">Note <span className="font-normal text-[#5E6573]">(optional)</span></span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sales, Priya" className="mt-1 w-full rounded-[5px] border border-[#C5CAD3] bg-[#fff] px-3 py-2 text-[14px] outline-none focus:border-[#23408F]" />
        </label>
        <button type="submit" disabled={busy === 'add'} className="desk-btn self-end justify-center">
          {busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Give access
        </button>
      </form>

      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`mt-4 rounded-[5px] border px-3 py-2 text-[14px] ${message.ok ? 'border-[#CFE6D8] bg-[#E5F2EA] text-[#175937]' : 'border-[#F3D2D4] bg-[#FBE9EA] text-[#871A22]'}`}>{message.text}</p>
      )}

      <div className="mt-5 overflow-hidden rounded-[6px] border border-[#DDE0E6]">
        {people === null ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[#23408F]" /></div>
        ) : (
          <ul>
            {people.map((person) => (
              <li key={person.email} className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDEFF2] px-4 py-3 last:border-0">
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-medium">{person.email}</div>
                  <div className="text-[12.5px] text-[#5E6573]">
                    {person.owner ? 'Owner. Set on the server, cannot be removed here.' : person.note || 'Can use every part of the app'}
                  </div>
                </div>
                {!person.owner && (
                  <button type="button" onClick={() => remove(person)} disabled={busy === person.email} className="desk-btn-quiet !py-1.5 !text-[13px] !text-[#A51F29]">
                    {busy === person.email ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Remove
                  </button>
                )}
              </li>
            ))}
            {people.length === 1 && people[0]?.owner && (
              <li className="px-4 py-3 text-[13.5px] text-[#5E6573]">Nobody else has access yet. Add a Google email above to let a teammate in.</li>
            )}
          </ul>
        )}
      </div>
      <p className="mt-3 text-[13px] text-[#5E6573]">
        Each person uses their own Gmail to send and sees only their own leads.
      </p>
    </section>
  );
}
