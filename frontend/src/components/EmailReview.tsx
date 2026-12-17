'use client';

import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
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
  const [original] = useState(() => toText(lead.generated_email_body || ''));
  const [subject, setSubject] = useState(lead.generated_email_subject || '');
  const [body, setBody] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const approve = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${BACKEND_URL}/api/campaigns/${campaignId}/leads/${lead.sheet_row_index}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        // An unchanged message keeps its original formatting and links.
        body: JSON.stringify({ subject, body: body === original ? lead.generated_email_body : toHtml(body) }),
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
        {lead.error_message && <p className="rounded-lg bg-zinc-950 px-3 py-2 text-xs text-zinc-300">{lead.error_message}</p>}
        <label className="text-xs font-semibold text-zinc-300">
          Subject
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-normal text-white outline-none focus:border-violet-500" />
        </label>
        <label className="text-xs font-semibold text-zinc-300">
          Message
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-normal leading-relaxed text-white outline-none focus:border-violet-500" />
        </label>
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:text-white cursor-pointer">Cancel</button>
          <button type="button" onClick={approve} disabled={saving || !subject.trim() || !body.trim()} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50 cursor-pointer">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Approve for sending
          </button>
        </div>
      </div>
    </div>
  );
}
