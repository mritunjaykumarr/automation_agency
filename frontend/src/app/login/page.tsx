'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/authStore';
import { motion } from 'framer-motion';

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
    <div className="relative flex h-screen w-screen items-center justify-center bg-black overflow-hidden font-sans">
      {/* Decorative gradient glowing spots */}
      <div className="absolute top-[-10%] left-[-10%] w-[600px] h-[600px] rounded-full bg-violet-600/10 blur-[120px]" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] rounded-full bg-emerald-500/5 blur-[120px]" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="z-10 w-full max-w-md p-8 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 backdrop-blur-xl shadow-2xl"
      >
        <div className="text-center mb-8">
          <motion.div
            initial={{ scale: 0.8 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-violet-600 text-white font-bold text-lg mb-4"
          >
            A
          </motion.div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            AI Automation Agency
          </h1>
          <p className="text-zinc-400 text-sm mt-2">
            Secure login to your autonomous sales engine
          </p>
        </div>

        <div className="space-y-4">
          <button
            onClick={loginWithGoogle}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl border border-zinc-800 hover:border-zinc-700 bg-zinc-950 text-zinc-100 hover:bg-zinc-900 transition-all font-medium disabled:opacity-50 cursor-pointer shadow-lg active:scale-[0.98]"
          >
            {isLoading ? (
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-200" />
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12.24 10.285V13.4h6.887C18.2 15.614 15.645 18 12.24 18c-3.86 0-7-3.14-7-7s3.14-7 7-7c1.82 0 3.48.7 4.77 1.83l2.45-2.45A10.87 10.87 0 0 0 12.24 2c-5.977 0-10.8 4.823-10.8 10.8s4.823 10.8 10.8 10.8c6.2 0 11.2-4.466 11.2-10.8 0-.74-.08-1.46-.226-2.15H12.24Z" />
              </svg>
            )}
            Sign in with Google
          </button>
        </div>

        <div className="mt-8 text-center text-xs text-zinc-500">
          By signing in, you grant authorization to access your Gmail and Google Sheets to enable automated workflows.
        </div>
      </motion.div>
    </div>
  );
}
