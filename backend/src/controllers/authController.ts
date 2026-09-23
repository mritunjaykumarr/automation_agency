import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { supabase } from '../services/supabase';

export async function storeTokens(req: AuthenticatedRequest, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: 'User ID missing in request' });
    return;
  }

  const { google_access_token, google_refresh_token, google_token_expiry, google_scopes } =
    req.body;

  if (!google_access_token) {
    res.status(400).json({ error: 'Missing google_access_token' });
    return;
  }

  try {
    const expiryDate = google_token_expiry ? new Date(google_token_expiry) : null;

    // Google does not always return a refresh token on subsequent OAuth
    // exchanges. Preserve the last valid token instead of overwriting it with
    // null, otherwise background Gmail/Sheets jobs stop after the access token
    // expires.
    let refreshToken = google_refresh_token;
    if (!refreshToken) {
      const { data: existingToken, error: lookupError } = await supabase
        .from('user_tokens')
        .select('google_refresh_token')
        .eq('user_id', userId)
        .maybeSingle();

      if (lookupError) {
        console.error('Error loading existing Google refresh token:', lookupError);
        res.status(500).json({ error: 'Failed to save tokens in database' });
        return;
      }

      refreshToken = existingToken?.google_refresh_token ?? null;
    }

    // Upsert into public.user_tokens
    const { data, error } = await supabase.from('user_tokens').upsert(
      {
        user_id: userId,
        google_access_token,
        google_refresh_token: refreshToken,
        google_token_expiry: expiryDate,
        google_scopes,
        updated_at: new Date(),
      },
      {
        onConflict: 'user_id',
      },
    );

    if (error) {
      console.error('Error inserting tokens into Supabase:', error);
      res.status(500).json({ error: 'Failed to save tokens in database' });
      return;
    }

    res.json({ message: 'Tokens stored successfully' });
  } catch (err: any) {
    console.error('Error storing tokens:', err);
    res.status(500).json({ error: 'Internal server error during token storage' });
  }
}
