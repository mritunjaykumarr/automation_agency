'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/authStore';

export default function LoginPage() {
  const router = useRouter();
  const { loginWithGoogle, isLoading, session, checkSession } = useAuthStore();

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (!isLoading && session) {
      router.push('/');
    }
  }, [session, isLoading, router]);

  return (
    <div className="desk flex min-h-screen w-full flex-col">
      <div className="airmail" aria-hidden="true" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="desk-panel w-full max-w-[400px] px-8 py-9">
          <span className="flex h-9 w-9 items-center justify-center rounded-[5px] bg-[#23408F] text-[16px] font-bold text-[#fff]">A</span>
          <h1 className="mt-5 text-[24px] font-semibold leading-tight">Sign in to AI Automation Agency</h1>
          <p className="mt-1.5 text-[14px] text-[#5E6573]">Find businesses abroad, write to them, and keep track of who replies.</p>

          <button
            type="button"
            onClick={loginWithGoogle}
            disabled={isLoading}
            className="desk-btn-quiet mt-7 w-full justify-center !py-2.5 !text-[15px]"
          >
            {isLoading ? (
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#C5CAD3] border-t-[#23408F]" />
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12.24 10.285V13.4h6.887C18.2 15.614 15.645 18 12.24 18c-3.86 0-7-3.14-7-7s3.14-7 7-7c1.82 0 3.48.7 4.77 1.83l2.45-2.45A10.87 10.87 0 0 0 12.24 2c-5.977 0-10.8 4.823-10.8 10.8s4.823 10.8 10.8 10.8c6.2 0 11.2-4.466 11.2-10.8 0-.74-.08-1.46-.226-2.15H12.24Z" />
              </svg>
            )}
            Sign in with Google
          </button>

          <p className="mt-6 border-t border-[#DDE0E6] pt-4 text-[13px] leading-relaxed text-[#5E6573]">
            Google will ask to let this app send email from your Gmail, read replies, and write your leads to Google Sheets. No email is sent until you choose to send it.
          </p>
        </div>
      </main>
    </div>
  );
}
