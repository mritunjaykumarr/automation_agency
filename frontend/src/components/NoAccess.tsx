'use client';

import { LogOut, Mail } from 'lucide-react';

export const SUPPORT_EMAIL = 'support@thedevscales.online';

/** Shown when someone signs in with a Google account that is not on the access list. */
export function NoAccess({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const subject = encodeURIComponent('Access to The Dev Scales outreach desk');
  const body = encodeURIComponent(`Hello,\n\nPlease give access to this Google account: ${email}\n\nThank you.`);
  return (
    <div className="desk flex min-h-screen w-full flex-col">
      <div className="airmail" aria-hidden="true" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="desk-panel w-full max-w-[440px] px-8 py-9">
          <h1 className="text-[22px] font-semibold leading-tight">This account doesn&rsquo;t have access yet</h1>
          <p className="mt-2 text-[14.5px] leading-relaxed text-[#4A515E]">
            You signed in as <strong className="font-semibold text-[#1B1F27]">{email || 'an unknown account'}</strong>. Only Google accounts that the owner has approved can use this app, and the app has not saved any access to your Gmail or Sheets.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <a href={`mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`} className="desk-btn justify-center">
              <Mail className="h-4 w-4" /> Ask for access
            </a>
            <button type="button" onClick={onSignOut} className="desk-btn-quiet justify-center">
              <LogOut className="h-4 w-4" /> Use another account
            </button>
          </div>
          <p className="mt-6 border-t border-[#DDE0E6] pt-4 text-[13px] text-[#5E6573]">
            Requests go to {SUPPORT_EMAIL}. Once you&rsquo;re added, sign in again with the same Google account.
          </p>
        </div>
      </main>
    </div>
  );
}
