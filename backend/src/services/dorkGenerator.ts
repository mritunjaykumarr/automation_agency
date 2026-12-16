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
  if (/[^aeiou]y$/.test(lower)) {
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

/** Largest business centres per country, used for local business searches. */
const CITIES: Record<string, string[]> = {
  'United States': [
    'New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia', 'San Antonio', 'San Diego',
    'Dallas', 'Austin', 'Jacksonville', 'Columbus', 'Charlotte', 'Indianapolis', 'Seattle', 'Denver', 'Nashville',
    'Boston', 'Las Vegas', 'Portland', 'Atlanta', 'Miami', 'Tampa', 'Minneapolis', 'Kansas City', 'Raleigh',
  ],
  'United Kingdom': [
    'London', 'Birmingham', 'Manchester', 'Leeds', 'Glasgow', 'Liverpool', 'Bristol', 'Sheffield', 'Edinburgh',
    'Leicester', 'Nottingham', 'Cardiff', 'Newcastle', 'Belfast', 'Coventry', 'Reading', 'Southampton', 'Brighton',
    'Derby', 'Plymouth', 'Norwich', 'Oxford', 'Cambridge', 'York',
  ],
  Canada: [
    'Toronto', 'Montreal', 'Vancouver', 'Calgary', 'Edmonton', 'Ottawa', 'Winnipeg', 'Mississauga', 'Hamilton',
    'Halifax', 'London', 'Victoria', 'Saskatoon', 'Regina', 'Kitchener', 'Kelowna', 'Windsor', 'Quebec City',
  ],
};

export interface QueryItem {
  /** 'places' = local business listings, 'search' = normal web results. */
  type?: 'places' | 'search';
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
    // 1. Plain-language business discovery — the broadest nets. These are NOT
    //    coupled to email/contact keywords, so businesses are discovered first
    //    and contact extraction happens later during the crawl.
    `${plural} in ${countryName}`,
    `${plural} ${countryName}`,
    `best ${plural} in ${countryName}`,
    `local ${plural} ${countryName}`,
    `${keyword} company ${suffix}`,

    // 2. TLD-scoped search — limits to country-specific websites
    `site:${tld} "${keyword}"`,
    `site:${tld} ${plural}`,

    // 3. Contact / about page targeting — finds pages with actual contact info
    `"${keyword}" "contact us" ${suffix}`,
    `"${keyword}" "about us" ${suffix}`,

    // 4. Business directory avoidance — target actual company sites
    `${keyword} ${suffix} -site:yelp.com -site:yellowpages.com -site:facebook.com`,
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

/**
 * The order in which a run looks for leads: local business listings first,
 * one city at a time across every keyword and country, then web search.
 * The run stops as soon as the requested number of leads is reached, so the
 * broad and more expensive web searches are only used when they are needed.
 */
export function generateLeadQueries(keywords: string[], countries: string[]): QueryItem[] {
  const places: QueryItem[] = [];
  const mostCities = Math.max(0, ...countries.map((country) => (CITIES[country] || []).length));

  for (let round = 0; round < mostCities; round++) {
    for (const keyword of keywords) {
      // "dentist in Leeds" already names the place: search it once, as written.
      const namesPlace = /\s(in|near)\s+\S/i.test(keyword);
      for (const country of countries) {
        if (namesPlace) {
          if (round === 0) places.push({ type: 'places', query: `${keyword}, ${country}`, keyword, country });
          continue;
        }
        const city = CITIES[country]?.[round];
        if (city) places.push({ type: 'places', query: `${keyword} in ${city}, ${country}`, keyword, country });
      }
    }
  }

  return [...places, ...generateRotatedQueries(keywords, countries).map((item) => ({ ...item, type: 'search' as const }))];
}
