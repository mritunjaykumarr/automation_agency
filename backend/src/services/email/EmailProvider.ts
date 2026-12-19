export type EmailErrorCategory =
  | 'ACCOUNT_SEND_LIMIT'
  | 'TEMPORARY_RATE_LIMIT'
  | 'API_QUOTA_LIMIT'
  | 'AUTHENTICATION_ERROR'
  | 'PERMISSION_ERROR'
  | 'INVALID_RECIPIENT'
  | 'BOUNCE'
  | 'NETWORK_ERROR'
  | 'SENDER_NOT_READY'
  | 'UNKNOWN_ERROR';

export interface EmailErrorClassification {
  category: EmailErrorCategory;
  isFatalForAccount: boolean;
  canRetry: boolean;
  retryDelayMs?: number | undefined;
  userFriendlyReason: string;
  originalError: any;
}

export interface SendEmailOptions {
  userId: string;
  campaignId: string;
  leadId: string;
  rowIndex: number;
  toEmail: string;
  subject: string;
  htmlBody: string;
  fromName?: string | undefined;
  replyTo?: string | undefined;
  /** Set both to answer inside an existing conversation. */
  threadId?: string | undefined;
  inReplyTo?: string | undefined;
}

export interface SendEmailResult {
  success: boolean;
  messageId?: string | undefined;
  sentTime?: string | undefined;
  error?: EmailErrorClassification | undefined;
}

export interface EmailProvider {
  name: string;
  sendEmail(options: SendEmailOptions): Promise<SendEmailResult>;
  classifyError(error: any): EmailErrorClassification;
}
