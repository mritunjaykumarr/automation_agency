/**
 * Mapping of configured countries to their common search suffixes and top-level domains (TLDs)
 */
export const COUNTRY_MAP: Record<string, { name: string; suffixes: string[]; tlds: string[] }> = {
  'United States': { name: 'United States', suffixes: ['USA', 'US'], tlds: ['.com', '.us'] },
  'United Kingdom': { name: 'United Kingdom', suffixes: ['UK', 'United Kingdom'], tlds: ['.co.uk', '.uk'] },
  Canada: { name: 'Canada', suffixes: ['Canada', 'CA'], tlds: ['.ca'] },
};

/**
 * Helper to pluralize nouns simply and correctly
 */
function getPlural(noun: string): string {
  const clean = noun.trim();
  const lower = clean.toLowerCase();
  if (lower.endsWith('y')) {
    // e.g. Agency -> Agencies
    return clean.slice(0, -1) + 'ies';
  } else if (
    lower.endsWith('s') ||
    lower.endsWith('sh') ||
    lower.endsWith('ch') ||
    lower.endsWith('x') ||
    lower.endsWith('z')
  ) {
    return clean + 'es';
  }
  return clean + 's';
}

export interface QueryItem {
  query: string;
  keyword: string;
  country: string;
}

/**
 * Generates a focused set of high-signal Google search queries for lead discovery.
 * Each query is designed to surface real business homepages with contact information.
 * Noisy patterns (free email providers, product-specific terms) are intentionally
 * excluded to avoid directories, forums, and junk pages.
 */
export function generateDorkQueries(keyword: string, country: string): string[] {
  const info = COUNTRY_MAP[country] || { name: country, suffixes: [country], tlds: ['.com'] };
  const countryName = info.name;
  const suffix = info.suffixes[0] || country;
  const tld = info.tlds[0] || '.com';

  const plural = getPlural(keyword);

  const queries: string[] = [
    // 1. Direct business search — surfaces local businesses
    `${plural} in ${countryName}`,
    `"${keyword}" company ${suffix}`,

    // 2. TLD-scoped search — limits to country-specific websites
    `site:${tld} "${keyword}"`,
    `site:${tld} "${keyword}" contact`,

    // 3. Contact page targeting — finds pages with actual contact info
    `"${keyword}" "contact us" ${suffix}`,
    `"${keyword}" "email" "phone" ${suffix}`,

    // 4. Business directory avoidance — target actual company sites
    `"${keyword}" ${suffix} -site:yelp.com -site:yellowpages.com -site:facebook.com`,

    // 5. About/company page targeting
    `"${keyword}" "about us" ${suffix}`,
  ];

  // Return unique, trimmed queries
  return Array.from(new Set(queries.map((q) => q.trim())));
}

/**
 * Generates hundreds of search variations for target categories and rotating countries.
 * Interleaves queries country-by-country to ensure balanced geographic progress.
 */
export function generateRotatedQueries(keywords: string[], countries: string[]): QueryItem[] {
  const targetCountries = countries.length > 0 ? countries : Object.keys(COUNTRY_MAP);
  const queriesByCountry: Record<string, QueryItem[]> = {};

  // Group queries by country
  for (const country of targetCountries) {
    queriesByCountry[country] = [];
    for (const keyword of keywords) {
      const dorks = generateDorkQueries(keyword, country);
      for (const dork of dorks) {
        queriesByCountry[country]!.push({
          query: dork,
          keyword,
          country,
        });
      }
    }
  }

  const rotatedQueries: QueryItem[] = [];
  let hasMore = true;
  let index = 0;

  // Interleave queries across countries (round-robin)
  while (hasMore) {
    hasMore = false;
    for (const country of targetCountries) {
      const list = queriesByCountry[country];
      if (list && index < list.length) {
        rotatedQueries.push(list[index]!);
        hasMore = true;
      }
    }
    index++;
  }

  return rotatedQueries;
}
