/**
 * Country display helpers.
 *
 * Leads store either an ISO 3166-1 alpha-2 code ("CA", "in") or a full country
 * name ("Canada", "United Kingdom"). This normalizes both to a flag emoji +
 * display name without hardcoding a fixed country list.
 *
 * The flag emoji is derived from the alpha-2 code by mapping each letter to its
 * Regional Indicator Symbol, so every valid ISO code renders a flag — not just
 * a curated subset.
 */

// Minimal name -> alpha-2 map for the names we actually store. Unknown names
// fall through to "no flag" rather than breaking.
const NAME_TO_CODE: Record<string, string> = {
  'united states': 'US',
  'united states of america': 'US',
  usa: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  'great britain': 'GB',
  canada: 'CA',
  india: 'IN',
  australia: 'AU',
  germany: 'DE',
  france: 'FR',
  'united arab emirates': 'AE',
  uae: 'AE',
  ireland: 'IE',
  'new zealand': 'NZ',
  singapore: 'SG',
  netherlands: 'NL',
  spain: 'ES',
  italy: 'IT',
};

const CODE_TO_NAME: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  IN: 'India',
  AU: 'Australia',
  DE: 'Germany',
  FR: 'France',
  AE: 'United Arab Emirates',
  IE: 'Ireland',
  NZ: 'New Zealand',
  SG: 'Singapore',
  NL: 'Netherlands',
  ES: 'Spain',
  IT: 'Italy',
};

/** Resolves a raw country value to an uppercase ISO alpha-2 code, or null. */
export function toAlpha2(raw?: string | null): string | null {
  if (!raw) return null;
  const v = raw.trim();
  if (!v) return null;
  // Already a 2-letter code
  if (/^[A-Za-z]{2}$/.test(v)) return v.toUpperCase();
  const code = NAME_TO_CODE[v.toLowerCase()];
  return code || null;
}

/**
 * Returns a flag IMAGE url (flagcdn.com) for a country value, or '' when
 * unknown. We use images rather than emoji because Windows/Chrome does not
 * render regional-indicator flag emoji — it shows the two letters instead.
 */
export function flagUrl(raw?: string | null, width: 20 | 24 | 40 | 80 = 24): string {
  const code = toAlpha2(raw);
  if (!code) return '';
  return `https://flagcdn.com/w${width}/${code.toLowerCase()}.png`;
}

/** Returns a human-friendly country name for display. */
export function countryName(raw?: string | null): string {
  if (!raw) return '';
  const v = raw.trim();
  const code = toAlpha2(v);
  if (code && CODE_TO_NAME[code]) return CODE_TO_NAME[code];
  // If it wasn't a code we know, assume it's already a display name.
  return /^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : v;
}

/** Returns the display name only (use <CountryFlag /> for the icon). */
export function countryLabel(raw?: string | null): string {
  return countryName(raw);
}
