'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { BACKEND_URL } from '../lib/api';

interface Check {
  id: string;
  ok: boolean;
  needed: 'leads' | 'emails';
  label: string;
  fix: string;
}

/** Shows what is still missing before leads or emails can work. Hidden when all is set. */
export function SetupChecklist() {
  const token = useAuthStore((state) => state.session?.access_token);
  const [checks, setChecks] = useState<Check[]>([]);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch(`${BACKEND_URL}/api/leads/setup`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => setChecks(res.ok ? (await res.json()).checks : []))
      .catch(() => setUnreachable(true));
  }, [token]);

  if (unreachable) {
    return (
      <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-900/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
        <AlertTriangle className="h-4 w-4 shrink-0" /> The backend at {BACKEND_URL} cannot be reached. Start it, then reload this page.
      </div>
    );
  }
  if (checks.every((check) => check.ok)) return null;

  return (
    <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5">
      <h2 className="text-sm font-bold text-amber-100">Finish the setup</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {checks.map((check) => (
          <li key={check.id} className="flex gap-2.5 text-xs">
            {check.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <Circle className="h-4 w-4 shrink-0 text-amber-400" />}
            <div>
              <div className={check.ok ? 'text-zinc-400' : 'font-semibold text-white'}>
                {check.label}{!check.ok && (check.needed === 'leads' ? ' (needed to find leads)' : ' (needed to send emails)')}
              </div>
              {!check.ok && <div className="mt-0.5 text-zinc-400">{check.fix}</div>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
