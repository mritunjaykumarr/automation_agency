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
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) throw new QuotaExceededError('SERPER_API_KEY is not set. Get a key at https://serper.dev');

  const response = await fetch(`${SERPER_BASE_URL}/places`, {
    method: 'POST',
    headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, gl: countryCode.toLowerCase() }),
    signal: AbortSignal.timeout(20000),
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.message || response.statusText;
    if (isAccountProblem(response.status, message)) throw new QuotaExceededError(message);
    throw new Error(`Serper places search failed (${response.status}): ${message}`);
  }
  return (data.places || [])
    .filter((place: any) => place?.title)
    .map((place: any) => ({
      name: String(place.title),
      website: place.website || '',
      phone: place.phoneNumber || '',
      address: place.address || '',
    }));
}

/** Bad key or no credits left: there is no point in continuing the run. */
function isAccountProblem(status: number, message: string): boolean {
  return [401, 402, 403, 429].includes(status) || /not enough credits/i.test(message);
}

const SERPER_BASE_URL = process.env.SERPER_BASE_URL || 'https://google.serper.dev';

export async function searchSerperAPI(
  query: string,
  maxPages: number,
  countryCode: string = 'us',
  onLog?: (msg: string) => void,
  resultsPerPageOverride?: number
): Promise<SearchResult[]> {
  const apiKey = process.env.SERPER_API_KEY;

  if (!apiKey) {
    throw new QuotaExceededError('SERPER_API_KEY is not set. Get a key at https://serper.dev');
  }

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
      
      const response = await fetch(`${SERPER_BASE_URL}/search`, {
        signal: AbortSignal.timeout(20000),
        method: 'POST',
        headers: { 
            'X-API-KEY': apiKey,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            q: query,
            gl: gl,
            page: pageNum,
            num: resultsPerPage
        })
      });

      const data: any = await response.json().catch(() => ({}));

      if (!response.ok) {
        const status = response.status;
        const message = data.message || response.statusText;
        console.error(`[Serper] API Error on page ${pageNum}: [${status}] ${message}`);

        if (onLog) onLog(`[Serper] Search failed: ${message}`);
        if (isAccountProblem(status, message)) {
          throw new QuotaExceededError(`Serper API auth/quota failed: ${message}`);
        }
        break; 
      }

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
