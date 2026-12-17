import type { TenantProfile } from '../utils/tenantConfig';
import { chooseCompanyName } from './scraperExtraction';

/**
 * The fixed look of every email the app writes. The AI only supplies sentences.
 * Greeting, layout, contact details and opt-out are always added here, so they
 * cannot be forgotten, misspelled or styled differently from one email to the next.
 */

const FONT = `font-family: Arial, Helvetica, sans-serif; color: #222222; line-height: 1.6; font-size: 15px;`;
const LINK = 'color: #1a56db;';

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

const link = (url: string, label: string) => `<a href="${escapeHtml(url)}" style="${LINK}">${escapeHtml(label)}</a>`;
const paragraph = (html: string) => `<p style="margin: 0 0 14px;">${html}</p>`;
const isWebUrl = (url: string | undefined): url is string => /^https?:\/\//i.test(url || '');

/** "Bright Dental Ltd." is greeted as "Bright Dental". Names that are not names are not used. */
export function greetingFor(businessName: string, contactName?: string): string {
  if (contactName?.trim()) return `Hi ${contactName.trim()},`;
  const name = (chooseCompanyName([businessName]) || '').replace(/[\s,]+(ltd|limited|inc|llc|llp|plc|corp|co)\.?$/i, '').trim();
  return name && name.length <= 40 && !/https?:|[|:]/.test(name) && !/^[\w-]+(\.[a-z]+)+$/i.test(name) ? `Hi ${name} team,` : 'Hello,';
}

/** Everything a person needs to get in touch: name, company, website, phone and email. */
export function signatureHtml(tenant: TenantProfile): string {
  const contact = [
    isWebUrl(tenant.portfolioUrl) ? link(tenant.portfolioUrl, tenant.portfolioUrl.replace(/^https?:\/\/(www\.)?|\/$/g, '')) : '',
    tenant.phone ? link(`tel:${tenant.phone.replace(/[^\d+]/g, '')}`, tenant.phone) : '',
    tenant.email ? link(`mailto:${tenant.email}`, tenant.email) : '',
  ].filter(Boolean);
  return [
    `<p style="margin: 22px 0 0;">Best regards,<br/><strong>${escapeHtml(tenant.name)}</strong><br/>`,
    `${escapeHtml([tenant.title, tenant.agencyName].filter(Boolean).join(', '))}`,
    contact.length ? `<br/>${contact.join(' &nbsp;|&nbsp; ')}` : '',
    '</p>',
  ].join('');
}

export function outreachHtml(greeting: string, paragraphs: string[], tenant: TenantProfile): string {
  const booking = isWebUrl(tenant.calendlyFallbackUrl)
    ? paragraph(`You can simply reply to this email, or ${link(tenant.calendlyFallbackUrl, 'choose a time here')}.`)
    : paragraph('You can simply reply to this email.');
  const address = tenant.postalAddress ? `${escapeHtml(tenant.postalAddress)}<br/>` : '';
  return [
    `<div style="${FONT} max-width: 600px;">`,
    paragraph(escapeHtml(greeting)),
    ...paragraphs.map((text) => paragraph(escapeHtml(text))),
    booking,
    signatureHtml(tenant),
    `<p style="margin: 22px 0 0; color: #767676; font-size: 12px;">${address}Not relevant? Reply "no" and I will not write again.</p>`,
    '</div>',
  ].join('\n');
}

export function replyHtml(paragraphsHtml: string[], tenant: TenantProfile): string {
  return `<div style="${FONT} max-width: 600px;">\n${paragraphsHtml.map(paragraph).join('\n')}${signatureHtml(tenant)}\n</div>`;
}

const UNPROFESSIONAL: Array<[RegExp, string]> = [
  [/hope (this|my) (email|message) finds you|hope you('re| are) (doing )?well/i, 'remove the stock greeting'],
  [/\b(dear (sir|madam|business owner|team)|to whom it may concern)\b/i, 'remove the generic salutation'],
  [/\b(leading (company|agency|provider)|best services?|highly experienced|competitive prices?|one-stop|world-class|cutting-edge|state-of-the-art|game.?chang\w*|revolutioni[sz]\w*|skyrocket\w*|supercharge\w*|unlock|elevate|take .{1,30} to the next level|boost your)\b/i, 'remove marketing phrases'],
  [/\b(guarantee\w*|100%|#1|act now|limited time|risk.?free|no obligation)\b/i, 'remove spam-like promises'],
  [/\b(we|i)( have|'ve)? (already )?(mapped out|prepared|put together|created|built) .{0,40}\b(for you|for your)\b/i, 'do not claim work that was not done'],
  [/\[[^\]]*\]|\{\{|\bxx+\b|not available/i, 'remove placeholders'],
  [/!/, 'remove exclamation marks'],
  [/\p{Extended_Pictographic}/u, 'remove emoji'],
];

/** Checks that do not depend on an AI's opinion. Returns what has to be fixed. */
export function emailProblems(subject: string, paragraphs: string[]): string[] {
  const text = paragraphs.join('\n');
  const words = text.split(/\s+/).filter(Boolean).length;
  const problems = UNPROFESSIONAL.filter(([pattern]) => pattern.test(`${subject}\n${text}`)).map(([, fix]) => fix);
  if (!subject || subject.length > 65) problems.push('write a subject of 3 to 8 words');
  if (/\b[A-Z]{5,}\b.*\b[A-Z]{5,}\b/.test(subject) || /^(re|fwd?):/i.test(subject)) problems.push('write an honest subject in normal case');
  if (words < 45) problems.push('write at least 70 words');
  if (words > 150) problems.push('shorten it to 120 words at most');
  if (paragraphs.length < 2 || paragraphs.length > 4) problems.push('use 3 short paragraphs');
  if (!/\?/.test(paragraphs.at(-1) || '')) problems.push('end with one clear question');
  if (/https?:|www\./i.test(text)) problems.push('do not write links');
  return [...new Set(problems)];
}
