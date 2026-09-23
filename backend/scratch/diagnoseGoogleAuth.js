/* eslint-disable */
// One-off diagnostic: reads the stored Google refresh token and asks Google's
// token endpoint to refresh it, printing the EXACT error. No secrets are printed.
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const USER_ID = process.argv[2] || 'a32b546f-4c97-41ec-b142-74c4077e87cb';

function mask(v) {
  if (!v) return String(v);
  const s = String(v);
  return s.length <= 10 ? '****' : `${s.slice(0, 6)}…${s.slice(-4)} (len ${s.length})`;
}

(async () => {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: row, error } = await supabase
    .from('user_tokens')
    .select('*')
    .eq('user_id', USER_ID)
    .single();

  if (error || !row) {
    console.log('No user_tokens row found:', error?.message);
    process.exit(1);
  }

  console.log('=== Stored token row ===');
  console.log('user_id            :', row.user_id);
  console.log('has access_token   :', !!row.google_access_token, mask(row.google_access_token));
  console.log('has refresh_token  :', !!row.google_refresh_token, mask(row.google_refresh_token));
  console.log('token_expiry       :', row.google_token_expiry);
  console.log('scopes             :', row.google_scopes);
  console.log('updated_at         :', row.updated_at);

  const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
  const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
  console.log('\n=== Backend OAuth client (.env) ===');
  console.log('GOOGLE_CLIENT_ID   :', CLIENT_ID);
  console.log('has CLIENT_SECRET  :', !!CLIENT_SECRET, mask(CLIENT_SECRET));

  if (!row.google_refresh_token) {
    console.log('\nNo refresh token stored — cannot test refresh. User must re-authenticate.');
    process.exit(0);
  }

  console.log('\n=== Asking Google to refresh the stored token ===');
  const body = new URLSearchParams({
    client_id: CLIENT_ID || '',
    client_secret: CLIENT_SECRET || '',
    refresh_token: row.google_refresh_token,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  const json = await res.json().catch(() => ({}));
  console.log('HTTP status        :', res.status, res.statusText);
  console.log('Google error       :', json.error || '(none)');
  console.log('Google description :', json.error_description || '(none)');
  if (json.access_token) {
    console.log('\n✅ Refresh SUCCEEDED — token is valid. The problem is elsewhere.');
  } else {
    console.log('\n❌ Refresh FAILED.');
    console.log('   invalid_client        -> backend GOOGLE_CLIENT_ID/SECRET are wrong/unknown.');
    console.log('   unauthorized_client   -> client not allowed for this grant.');
    console.log('   invalid_grant         -> token revoked/expired OR issued by a DIFFERENT client than this one.');
  }
})().catch((e) => {
  console.error('Diagnostic crashed:', e.message);
  process.exit(1);
});
