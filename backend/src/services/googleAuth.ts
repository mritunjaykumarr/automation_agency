import { google } from 'googleapis';
import { supabase } from './supabase';

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;

function getGoogleErrorMessage(error: any): string {
  const responseError = error?.response?.data?.error;
  const responseDescription = error?.response?.data?.error_description;

  if (responseError && responseDescription) {
    return `${responseError}: ${responseDescription}`;
  }

  return responseError || responseDescription || error?.message || String(error);
}

export function getBaseOAuth2Client() {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error('Google OAuth Credentials missing in backend environment variables');
  }
  return new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, 'postmessage');
}

/**
 * Retrieves and returns an authenticated Google OAuth2 client for a given user.
 * Automatically handles token refreshing if the access token has expired.
 */
export async function getAuthenticatedClient(userId: string) {
  const oauth2Client = getBaseOAuth2Client();

  // Fetch tokens from supabase
  const { data: userToken, error } = await supabase
    .from('user_tokens')
    .select('*')
    .eq('user_id', userId)
    .single();

  if (error || !userToken) {
    throw new Error(`Google connection not found for user: ${userId}`);
  }

  const credentials: any = {
    access_token: userToken.google_access_token,
    refresh_token: userToken.google_refresh_token,
  };

  if (userToken.google_token_expiry) {
    credentials.expiry_date = new Date(userToken.google_token_expiry).getTime();
  }

  oauth2Client.setCredentials(credentials);

  // Check if token needs refresh
  const isExpired = userToken.google_token_expiry
    ? new Date(userToken.google_token_expiry).getTime() < Date.now() + 60000 // 1 minute buffer
    : true;

  if (isExpired && userToken.google_refresh_token) {
    try {
      console.log(`Refreshing Google access token for user ${userId}...`);
      const { credentials } = await oauth2Client.refreshAccessToken();

      oauth2Client.setCredentials(credentials);

      // Update database with new token details
      const updates: any = {
        google_access_token: credentials.access_token,
        updated_at: new Date(),
      };
      if (credentials.expiry_date) {
        updates.google_token_expiry = new Date(credentials.expiry_date);
      }
      if (credentials.scope) {
        updates.google_scopes = credentials.scope.split(' ');
      }

      await supabase.from('user_tokens').update(updates).eq('user_id', userId);

      console.log(`Successfully refreshed Google access token for user ${userId}`);
    } catch (err: any) {
      const reason = getGoogleErrorMessage(err);
      console.error(`Failed to refresh Google access token for user ${userId}: ${reason}`);
      throw new Error(
        `Google authentication expired or was revoked. Please re-authenticate. (${reason})`
      );
    }
  }

  return oauth2Client;
}
