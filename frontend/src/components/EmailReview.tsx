'use client';

import { useState } from 'react';
import { Loader2, PenLine, X } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { BACKEND_URL } from '../lib/api';

interface Props {
  campaignId: string;
  lead: {
    sheet_row_index?: number;
    company_name?: string;
    business_name?: string;
    email?: string;
    error_message?: string;
    generated_email_subject?: string;
    generated_email_body?: string;
  };
  onClose: () => void;
  onApproved: () => void;
}

const SERVICES: Array<[string, string]> = [
  ['website_development', 'Website development or redesign'],
  ['seo', 'SEO (being found on Google)'],
  ['mobile_app', 'Mobile app'],
  ['digital_marketing', 'Digital marketing'],
  ['content_writing', 'Content writing'],
  ['virtual_assistant', 'Virtual assistant'],
  ['rpo_staffing', 'Staffing / recruitment'],
];

const FONT = "font-family: Arial, Helvetica, sans-serif; color: #222222; line-height: 1.6; font-size: 15px; max-width: 600px;";

// Links are shown as plain addresses while editing and turned back into links on save.
function toText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n\n'), 'text/html');
  doc.querySelectorAll('a[href]').forEach((link) => {
    const href = link.getAttribute('href') || '';
    const label = link.textContent || '';
    const showsAddress = !/^https?:/i.test(href) || href.toLowerCase().includes(label.toLowerCase());
    link.textContent = !/^https?:/i.test(href) ? label : showsAddress ? href : `${label}: ${href}`;
  });
  return (doc.body.textContent || '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function toHtml(text: string): string {
  const escaped = text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  const linked = escaped.replace(/https?:\/\/[^\s<]*[^\s<.,;:)]/g, (url) => `<a href="${url}" style="color: #1a56db;">${url}</a>`);
  const paragraphs = linked.split(/\n{2,}/).map((p) => `<p style="margin: 0 0 14px;">${p.replace(/\n/g, '<br/>')}</p>`);
  return `<div style="${FONT}">${paragraphs.join('')}</div>`;
}

/** Read, edit and approve one generated email. Only approved emails are sent. */
export function EmailReview({ campaignId, lead, onClose, onApproved }: Props) {
  const token = useAuthStore((state) => state.session?.access_token);
  // The written email as HTML, and as the plain text shown for editing.
  const [html, setHtml] = useState(lead.generated_email_body || '');
  const [original, setOriginal] = useState(() => toText(lead.generated_email_body || ''));
  const [subject, setSubject] = useState(lead.generated_email_subject || '');
  const [body, setBody] = useState(original);
  const [note, setNote] = useState(lead.error_message || '');
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState(false);
  const [service, setService] = useState('website_development');
  const [error, setError] = useState<string | null>(null);
  // The AI wrote nothing because it found no clear problem to point out.
  const empty = !html.trim() && !original && !subject.trim();
  const [byHand, setByHand] = useState(false);

  const post = async (action: 'write' | 'skip', payload?: object) => {
    const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/leads/${lead.sheet_row_index}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That did not work. Try again.');
    return data;
  };

  const writeAnyway = async () => {
    setWriting(true);
    setError(null);
    try {
      const data = await post('write', { service });
      const text = toText(data.body);
      setHtml(data.body);
      setOriginal(text);
      setBody(text);
      setSubject(data.subject);
      setNote(data.note);
    } catch (err) {
      setError((err as Error).message);
    }
    setWriting(false);
  };

  const skip = async () => {
    setSaving(true);
    setError(null);
    try {
      await post('skip');
      onApproved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  const approve = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/leads/${lead.sheet_row_index}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        // An unchanged message keeps its original formatting and links.
        body: JSON.stringify({ subject, body: body === original && html ? html : toHtml(body) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The email could not be saved.');
      onApproved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Review email" className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-white">{lead.business_name || lead.company_name}</h3>
            <p className="text-xs text-zinc-400">To: {lead.email}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        {empty && !byHand ? (
          <div className="space-y-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-50">
            <div>
              <p className="font-semibold">No email was written for this business.</p>
              <p className="mt-1 text-amber-100/90">
                The AI looked at their website and found no clear problem to point out, so it held the email back rather than send a generic pitch.
              </p>
              {note && <p className="mt-2 text-xs text-amber-100/80">Reason: {note.replace(/^QA: MANUAL_REVIEW\s*[—-]\s*/, '')}</p>}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold">
                Offer them
                <select value={service} onChange={(e) => setService(e.target.value)} className="mt-1 block rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-normal text-white">
                  {SERVICES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <button type="button" onClick={writeAnyway} disabled={writing || saving} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50 cursor-pointer">
                {writing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />} {writing ? 'Writing…' : 'Write it anyway'}
              </button>
            </div>
            <p className="text-xs text-amber-100/80">
              You read the email before it can be sent. Or <button type="button" onClick={() => setByHand(true)} className="font-semibold underline cursor-pointer">write it yourself</button>, or <button type="button" onClick={skip} disabled={saving} className="font-semibold underline cursor-pointer">skip this lead</button> so it is never emailed.
            </p>
          </div>
        ) : (<>
        {note && <p className="rounded-lg bg-zinc-950 px-3 py-2 text-xs text-zinc-300">{note.replace(/^QA: /, 'Quality check: ')}</p>}
        <label className="text-xs font-semibold text-zinc-300">
          Subject
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-normal text-white outline-none focus:border-violet-500" />
        </label>
        <label className="text-xs font-semibold text-zinc-300">
          Message
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-normal leading-relaxed text-white outline-none focus:border-violet-500" />
        </label>
        <p className="text-xs text-zinc-500">Your greeting, signature and contact details are added when the email is sent.</p>
        </>)}
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!(empty && !byHand) && (
            <button type="button" onClick={skip} disabled={saving} className="mr-auto px-2 py-2 text-xs text-zinc-400 underline hover:text-white cursor-pointer">Skip this lead</button>
          )}
          <button type="button" onClick={onClose} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:text-white cursor-pointer">Cancel</button>
          {!(empty && !byHand) && (
            <button type="button" onClick={approve} disabled={saving || writing || !subject.trim() || !body.trim()} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50 cursor-pointer">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Approve for sending
          </button>
          )}
        </div>
      </div>
    </div>
  );
}
