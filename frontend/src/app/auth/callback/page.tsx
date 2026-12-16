'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { BACKEND_URL } from '@/lib/api';

export default function AuthCallback() {
  const router = useRouter();
  const runOnce = useRef(false);

  useEffect(() => {
    if (runOnce.current) return;
    runOnce.current = true;

    const handleCallback = async () => {
      const { data: { session }, error } = await supabase.auth.getSession();
      
      if (error) {
        console.error('Error exchanging oauth session:', error);
        router.push('/login?error=oauth_failed');
        return;
      }

      if (session) {
        const providerToken = session.provider_token;
        const providerRefreshToken = session.provider_refresh_token;
        // Google access tokens last one hour. The session's own expiry can be longer,
        // which made the server keep using a Google token that had already ended.
        const expiry = Date.now() + 55 * 60 * 1000;

        if (providerToken) {
          try {
            const res = await fetch(`${BACKEND_URL}/api/auth/store-tokens`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
              },
              body: JSON.stringify({
                google_access_token: providerToken,
                google_refresh_token: providerRefreshToken,
                google_token_expiry: expiry,
                google_scopes: [
                  'openid',
                  'profile',
                  'email',
                  'https://www.googleapis.com/auth/gmail.send',
                  'https://www.googleapis.com/auth/gmail.readonly',
                  'https://www.googleapis.com/auth/gmail.modify',
                  'https://www.googleapis.com/auth/spreadsheets',
                  'https://www.googleapis.com/auth/drive.readonly'
                ]
              })
            });

            if (!res.ok) {
              console.error('Failed to store Google tokens on backend');
            }
          } catch (err) {
            console.error('Error saving Google tokens to backend API:', err);
          }
        }
        
        router.push('/');
      } else {
        router.push('/login');
      }
    };

    handleCallback();
  }, [router]);

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
      <div className="text-center">
        <h2 className="text-xl font-semibold mb-2">Authenticating...</h2>
        <p className="text-zinc-400 text-sm">Please wait while we redirect you to your dashboard.</p>
      </div>
    </div>
  );
}
