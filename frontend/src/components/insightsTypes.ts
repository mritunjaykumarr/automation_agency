export type EmailFilterKey = 'all' | 'valid' | 'invalid' | 'duplicate' | 'without_email';
export interface InsightsScraper {
  status: string; currentKeyword: string; currentCountry: string;
  currentWebsite: string; websitesCrawled: number;
  searchResultsFound?: number;
  businessesDiscovered?: number; pagesCrawled?: number;
  businessesWithEmail?: number; businessesWithoutEmail?: number;
  rawEmailsFound?: number; emailsFound?: number; validEmailsCount?: number;
  invalidEmailsCount?: number; duplicateEmailsCount?: number;
  finalBusinessLeads?: number; failedWebsites?: number;
}
export interface EmailStatsShape { raw: number; valid: number; invalid: number; duplicate: number; withoutEmail: number; }
