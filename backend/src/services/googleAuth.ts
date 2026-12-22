import { notify } from './pushService';
import { google } from 'googleapis';
import { supabase } from './supabase';
import { io } from '../index';
import { logger } from '../utils/logger';

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;

// OAuth errors that mean the stored grant is permanently unusable and the user
// must re-consent — as opposed to transient network/5xx errors we should retry.
const FATAL_OAUTH_ERRORS = ['invalid_grant', 'invalid_client', 'unauthorized_client', 'access_denied'];

/** Thrown when a user's Google grant is dead and they must reconnect. */
export class GoogleReauthRequiredError extends Error {
  code = 'GOOGLE_REAUTH_REQUIRED';
  constructor(message: string) {
    super(message);
    this.name = 'GoogleReauthRequiredError';
  }
}

function getGoogleErrorMessage(error: any): string {
  const responseError = error?.response?.data?.error;
  const responseDescription = error?.response?.data?.error_description;

  if (responseError && responseDescription) {
    return `${responseError}: ${responseDescription}`;
  }

  return responseError || responseDescription || error?.message || String(error);
}

function isFatalAuthError(error: any): boolean {
  const code = getGoogleErrorMessage(error).toLowerCase();
  return (
    FATAL_OAUTH_ERRORS.some((e) => code.includes(e)) ||
    code === 'bad request' || // token endpoint returns a bare "Bad Request" for a dead refresh token
    code.includes('token has been expired or revoked')
  );
}

export function getBaseOAuth2Client() {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error('Google OAuth Credentials missing in backend environment variables');
  }
  return new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, 'postmessage');
}

/**
 * Marks a user's Google connection dead: clears the unusable tokens (so the
 * GmailMonitor's `google_access_token is not null` filter stops polling them)
 * and notifies the frontend to prompt a reconnect. Self-heals when the user
 * re-authenticates — storeTokens repopulates the row.
 */
async function markGoogleConnectionDead(userId: string, reason: string) {
  try {
    // Remove the row. google_access_token is NOT NULL, so the earlier attempt to
    // blank it always failed and the dead account was polled forever.
    const { error } = await supabase.from('user_tokens').delete().eq('user_id', userId);
    if (error) throw new Error(error.message);
  } catch (e: any) {
    logger.error(`[GoogleAuth] Failed to clear dead tokens for ${userId}: ${e.message}`);
  }
  try {
    notify(userId, { title: 'Reconnect your Google account', body: 'Sending and reply checks are paused until you sign in with Google again.', tag: 'google-reconnect' });
    io.to(userId).emit('auth:google_reconnect_required', {
      userId,
      reason,
      message: 'Your Google connection expired. Please reconnect your Google account to resume automation.',
    });
  } catch {
    /* io may not be ready during startup; safe to ignore */
  }
  logger.warn(`[GoogleAuth] Marked Google connection dead for ${userId}: ${reason}`);
}

/**
 * Retrieves and returns an authenticated Google OAuth2 client for a given user.
 * Automatically handles token refreshing if the access token has expired.
 * Throws GoogleReauthRequiredError when the grant is permanently dead so callers
 * can distinguish "needs reconnect" from transient failures.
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
    throw new GoogleReauthRequiredError(`Google connection not found for user: ${userId}`);
  }

  if (!userToken.google_refresh_token || !userToken.google_access_token) {
    throw new GoogleReauthRequiredError('Google account is not connected. Please connect your Google account.');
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

  if (isExpired) {
    try {
      logger.info(`[GoogleAuth] Refreshing Google access token for user ${userId}...`);
      const { credentials: refreshed } = await oauth2Client.refreshAccessToken();

      oauth2Client.setCredentials(refreshed);

      // Update database with new token details
      const updates: any = {
        google_access_token: refreshed.access_token,
        updated_at: new Date(),
      };
      if (refreshed.expiry_date) {
        updates.google_token_expiry = new Date(refreshed.expiry_date);
      }
      if (refreshed.scope) {
        updates.google_scopes = refreshed.scope.split(' ');
      }

      await supabase.from('user_tokens').update(updates).eq('user_id', userId);

      logger.info(`[GoogleAuth] Successfully refreshed Google access token for user ${userId}`);
    } catch (err: any) {
      const reason = getGoogleErrorMessage(err);
      logger.error(`[GoogleAuth] Failed to refresh Google access token for user ${userId}: ${reason}`);

      if (isFatalAuthError(err)) {
        await markGoogleConnectionDead(userId, reason);
        throw new GoogleReauthRequiredError(
          `Google authentication expired or was revoked. Please re-authenticate. (${reason})`
        );
      }
      // Transient failure (network / 5xx): keep the token, surface a retryable error.
      throw new Error(`Temporary Google token refresh failure for ${userId}: ${reason}`);
    }
  }

  return oauth2Client;
}
