import { NoSearchKeyError, withSerperKey } from './serperKeys';

export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export interface SearchResult {
  url: string;
  pageNumber: number;
  title?: string;
  snippet?: string;
}

export interface PlaceResult {
  name: string;
  website: string;
  phone: string;
  address: string;
}

/**
 * Finds real local businesses (Google Maps listings) instead of web pages.
 * Listings come with the business name and usually a phone number and website.
 */
export async function searchSerperPlaces(query: string, countryCode: string): Promise<PlaceResult[]> {
  const data: any = await serperPost('/places', { q: query, gl: countryCode.toLowerCase() });
  return (data.places || [])
    .filter((place: any) => place?.title)
    .map((place: any) => ({
      name: String(place.title),
      website: place.website || '',
      phone: place.phoneNumber || '',
      address: place.address || '',
    }));
}

/**
 * One Serper request. A key that is out of credits or refused is set aside and the
 * next saved key is used; only when every key is used up does the run stop.
 */
async function serperPost(path: string, body: Record<string, unknown>): Promise<any> {
  try {
    return await withSerperKey(async (key) => {
      const response = await fetch(`${SERPER_BASE_URL}${path}`, {
        method: 'POST',
        headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      const data: any = await response.json().catch(() => ({}));
      return { status: response.status, message: data.message || response.statusText, value: data };
    });
  } catch (err) {
    if (err instanceof NoSearchKeyError) throw new QuotaExceededError(err.message);
    throw err;
  }
}

const SERPER_BASE_URL = process.env.SERPER_BASE_URL || 'https://google.serper.dev';

export async function searchSerperAPI(
  query: string,
  maxPages: number,
  countryCode: string = 'us',
  onLog?: (msg: string) => void,
  resultsPerPageOverride?: number
): Promise<SearchResult[]> {
  const searchResults: SearchResult[] = [];
  // Serper accepts num up to 100. Requesting more per page means far more candidate
  // domains per query. Note: Serper bills num>10 at ~2 credits/request (not 1), so
  // 20 results ≈ the cost of two paged requests but with lower latency.
  const resultsPerPage = Math.min(
    100,
    Math.max(10, resultsPerPageOverride || Number(process.env.SERPER_RESULTS_PER_PAGE) || 20)
  );

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    // Use the ISO 3166-1 alpha-2 code Google expects ('gb' for the UK, not 'uk').
    const gl = countryCode.toLowerCase();

    try {
      const msg = `[Serper] API Request: "${query}" (page=${pageNum})`;
      console.log(msg);
      if (onLog) onLog(msg);
      
      const data: any = await serperPost('/search', { q: query, gl, page: pageNum, num: resultsPerPage });

      const results = data.organic || [];

      if (results.length > 0) {
        for (const item of results) {
          if (item.link) {
            searchResults.push({ url: item.link, pageNumber: pageNum, title: item.title, snippet: item.snippet });
          }
        }
        const msg = `[Serper] Page ${pageNum}: Found ${results.length} links.`;
        console.log(msg);
        if (onLog) onLog(msg);
      } else {
        const msg = `[Serper] Zero results on page ${pageNum}.`;
        console.warn(msg);
        if (onLog) onLog(msg);
        break;
      }

    } catch (error: any) {
      if (error instanceof QuotaExceededError) {
        throw error;
      }
      console.error(`[Serper] Exception on page ${pageNum}: ${error.message}`);
      break;
    }
  }

  return searchResults;
}
