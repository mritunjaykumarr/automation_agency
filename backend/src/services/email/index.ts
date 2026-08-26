import { EmailProvider } from './EmailProvider';
import { GmailProvider } from './GmailProvider';

export * from './EmailProvider';
export * from './GmailProvider';

const providers: Record<string, EmailProvider> = {
  gmail: new GmailProvider(),
};

/**
 * Returns an email provider by name (default: 'gmail')
 */
export function getEmailProvider(name = 'gmail'): EmailProvider {
  const provider = providers[name.toLowerCase()];
  if (!provider) {
    throw new Error(`Email provider "${name}" is not supported.`);
  }
  return provider;
}
