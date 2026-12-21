import { google } from 'googleapis';
import { getAuthenticatedClient } from '../googleAuth';
import {
  EmailProvider,
  SendEmailOptions,
  SendEmailResult,
  EmailErrorClassification,
} from './EmailProvider';
import { logger } from '../../utils/logger';
import { resolveSenderHeaders, SenderNotReadyError, recordSenderUse, recordCampaignSender } from '../senderIdentity';

/** Line breaks in a header value would let it add extra headers. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

export class GmailProvider implements EmailProvider {
  public name = 'Gmail';

  /**
   * Classify any error returned by Gmail API or mail transport
   */
  public classifyError(error: any): EmailErrorClassification {
    const rawMsg = (error?.message || error?.toString() || '').toLowerCase();
    const code = error?.code || error?.status || error?.response?.status;
    const errorsArray = error?.response?.data?.error?.errors || [];
    const reason = errorsArray[0]?.reason?.toLowerCase() || '';

    // 1. Account Send Limit (Critical restriction)
    // Matches "You have reached a limit for sending mail", "daily sending limit", "dailyLimitExceeded", "rateLimitExceeded", "quotaExceeded", etc.
    const isAccountSendLimit =
      rawMsg.includes('reached a limit for sending mail') ||
      rawMsg.includes('limit for sending mail') ||
      rawMsg.includes('daily sending limit') ||
      rawMsg.includes('sending limit') ||
      rawMsg.includes('dailylimitexceeded') ||
      rawMsg.includes('user sends too many') ||
      rawMsg.includes('too many messages') ||
      reason === 'dailylimitexceeded' ||
      reason === 'useragentlimitexceeded';

    if (isAccountSendLimit) {
      return {
        category: 'ACCOUNT_SEND_LIMIT',
        isFatalForAccount: true,
        canRetry: false,
        userFriendlyReason: 'Gmail has temporarily restricted sending for this account (daily/account sending limit reached).',
        originalError: error,
      };
    }

    // 2. Temporary Rate Limit / Too Many Requests (429 or transient 403 rate limits)
    const isRateLimit =
      code === 429 ||
      rawMsg.includes('429') ||
      rawMsg.includes('ratelimitexceeded') ||
      rawMsg.includes('rate limit') ||
      rawMsg.includes('too many requests') ||
      reason === 'ratelimitexceeded' ||
      reason === 'userratelimitexceeded';

    if (isRateLimit) {
      return {
        category: 'TEMPORARY_RATE_LIMIT',
        isFatalForAccount: false,
        canRetry: true,
        retryDelayMs: 60000, // 1 minute cooldown
        userFriendlyReason: 'Temporary rate limit from Gmail. Cooldown applied.',
        originalError: error,
      };
    }

    // 3. API Quota Limit
    if (reason === 'quotaexceeded' || rawMsg.includes('quotaexceeded')) {
      return {
        category: 'API_QUOTA_LIMIT',
        isFatalForAccount: true,
        canRetry: false,
        userFriendlyReason: 'Google Cloud Gmail API quota exceeded.',
        originalError: error,
      };
    }

    // 4. Authentication Error
    const isAuthError =
      code === 401 ||
      rawMsg.includes('invalid_grant') ||
      rawMsg.includes('token expired') ||
      rawMsg.includes('unauthorized') ||
      code === 'GOOGLE_REAUTH_REQUIRED' ||
      reason === 'autherror';

    if (isAuthError) {
      return {
        category: 'AUTHENTICATION_ERROR',
        isFatalForAccount: true,
        canRetry: false,
        userFriendlyReason: 'Gmail authentication expired or invalid. Please re-authenticate your Google account.',
        originalError: error,
      };
    }

    // 5. Permission Error
    if (code === 403 && (reason === 'insufficientpermissions' || rawMsg.includes('insufficient permissions') || rawMsg.includes('insufficient authentication scopes') || rawMsg.includes('forbidden'))) {
      return {
        category: 'PERMISSION_ERROR',
        isFatalForAccount: true,
        canRetry: false,
        userFriendlyReason: 'Insufficient Gmail API permissions. Ensure Gmail send scope is granted.',
        originalError: error,
      };
    }

    // 6. Invalid Recipient
    if (
      code === 400 &&
      (rawMsg.includes('invalid to header') ||
        rawMsg.includes('recipient') ||
        rawMsg.includes('invalid email') ||
        rawMsg.includes('address not found'))
    ) {
      return {
        category: 'INVALID_RECIPIENT',
        isFatalForAccount: false,
        canRetry: false,
        userFriendlyReason: 'Invalid recipient email address.',
        originalError: error,
      };
    }

    // 7. Network / Connection Error
    const isNetworkError =
      rawMsg.includes('econnreset') ||
      rawMsg.includes('etimedout') ||
      rawMsg.includes('enotfound') ||
      rawMsg.includes('fetch failed') ||
      rawMsg.includes('socket hang up') ||
      rawMsg.includes('network');

    if (isNetworkError) {
      return {
        category: 'NETWORK_ERROR',
        isFatalForAccount: false,
        canRetry: true,
        retryDelayMs: 15000,
        userFriendlyReason: 'Temporary network connection issue to Gmail.',
        originalError: error,
      };
    }

    // Default: Unknown error
    return {
      category: 'UNKNOWN_ERROR',
      isFatalForAccount: false,
      canRetry: false,
      userFriendlyReason: error?.message || 'Unknown Gmail sending error occurred.',
      originalError: error,
    };
  }

  /**
   * Sends an email through the authenticated user's Gmail account
   */
  public async sendEmail(options: SendEmailOptions): Promise<SendEmailResult> {
    try {
      let sender: Awaited<ReturnType<typeof resolveSenderHeaders>>;
      try {
        sender = await resolveSenderHeaders(options.userId);
      } catch (err: any) {
        if (!(err instanceof SenderNotReadyError)) throw err;
        logger.warn(`[GmailProvider] Not sending to ${options.toEmail}: ${err.message}`);
        return {
          success: false,
          error: { category: 'SENDER_NOT_READY', isFatalForAccount: true, canRetry: false, userFriendlyReason: err.message, originalError: err },
        };
      }
      const authClient = await getAuthenticatedClient(options.userId);

      // Build RFC 2822 MIME message with proper header/body delimiter
      const utf8Subject = `=?utf-8?B?${Buffer.from(options.subject || 'Inquiry', 'utf-8').toString('base64')}?=`;
      const headers = [
        // Without a chosen address there is no From header and Gmail uses the
        // account's own name and address. A chosen "Send mail as" address was
        // checked against Gmail just above.
        sender.from ? `From: ${oneLine(sender.from)}` : '',
        `To: ${oneLine(options.toEmail)}`,
        `Subject: ${utf8Subject}`,
        (options.replyTo || sender.replyTo) ? `Reply-To: ${oneLine(options.replyTo || sender.replyTo || '')}` : '',
        options.inReplyTo ? `In-Reply-To: ${oneLine(options.inReplyTo)}` : '',
        options.inReplyTo ? `References: ${oneLine(options.inReplyTo)}` : '',
        `MIME-Version: 1.0`,
        `Content-Type: text/html; charset=utf-8`,
        `Content-Transfer-Encoding: base64`,
      ].filter(Boolean);

      const bodyContent = options.htmlBody || '<p>Hello,</p>';
      // Lines longer than 76 characters break the email standard.
      const encodedBody = Buffer.from(bodyContent, 'utf-8').toString('base64').replace(/(.{76})/g, '$1\r\n');
      const rawEmail = `${headers.join('\r\n')}\r\n\r\n${encodedBody}`;

      // Base64URL encode for Gmail API
      const rawMessage = Buffer.from(rawEmail)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

      // Check for optional n8n webhook routing if configured
      const webhookUrl = process.env.N8N_WEBHOOK_URL;
      if (webhookUrl) {
        try {
          const credentials = await authClient.getAccessToken();
          const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: options.toEmail,
              subject: options.subject,
              body: options.htmlBody,
              leadId: options.leadId,
              userId: options.userId,
              isHtml: true,
              googleAccessToken: credentials.token,
              rawMessage,
            }),
          });
          if (response.ok) {
            const data: any = await response.json().catch(() => ({}));
            void recordSenderUse(options.userId, sender.fromEmail || '');
      void recordCampaignSender(options.userId, options.campaignId, sender.fromEmail || '');
            return {
              success: true,
              messageId: data?.id || `n8n-${Date.now()}`,
              sentTime: new Date().toISOString(),
            };
          }
        } catch (webhookErr: any) {
          logger.warn(`n8n webhook error, falling back to direct Gmail API: ${webhookErr.message}`);
        }
      }

      // Direct Gmail API execution
      const gmail = google.gmail({ version: 'v1', auth: authClient });
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: {
          raw: rawMessage,
          ...(options.threadId ? { threadId: options.threadId } : {}),
        },
      });

      void recordSenderUse(options.userId, sender.fromEmail || '');
      void recordCampaignSender(options.userId, options.campaignId, sender.fromEmail || '');
      return {
        success: true,
        messageId: res.data.id || undefined,
        sentTime: new Date().toISOString(),
      };
    } catch (err: any) {
      const classification = this.classifyError(err);
      logger.error(`[GmailProvider] Error sending to ${options.toEmail}: [${classification.category}] ${classification.userFriendlyReason}`);
      return {
        success: false,
        error: classification,
      };
    }
  }
}
