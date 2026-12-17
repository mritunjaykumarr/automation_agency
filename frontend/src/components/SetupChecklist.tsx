'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { api } from '../lib/api';

interface Check {
  id: string;
  ok: boolean;
  needed: 'leads' | 'emails';
  label: string;
  fix: string;
}

/** Shows what is still missing before leads or emails can work. Hidden when all is set, unless `always`. */
export function SetupChecklist({ always = false }: { always?: boolean }) {
  const token = useAuthStore((state) => state.session?.access_token);
  const [checks, setChecks] = useState<Check[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api<{ checks: Check[] }>('/api/leads/setup', token)
      .then((data) => {
        setChecks(data.checks);
        setProblem(null);
      })
      .catch((err: Error) => setProblem(err.message));
  }, [token]);

  if (problem) {
    return (
      <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-900/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
        <AlertTriangle className="h-4 w-4 shrink-0" /> {problem}
      </div>
    );
  }
  const done = checks.every((check) => check.ok);
  if (checks.length === 0 || (done && !always)) return null;

  return (
    <section className={`rounded-2xl border p-5 ${done ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-amber-500/30 bg-amber-500/5'}`}>
      <h2 className="text-sm font-bold text-white">{done ? 'Everything is connected' : 'Finish the setup'}</h2>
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
