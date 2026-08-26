export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export async function searchSerperAPI(
  query: string,
  maxPages: number,
  countryCode: string = 'us',
  onLog?: (msg: string) => void
): Promise<{ url: string; pageNumber: number }[]> {
  const apiKey = process.env.SERPER_API_KEY;

  if (!apiKey) {
    throw new Error('Missing SERPER_API_KEY environment variable. Get one for free at https://serper.dev');
  }

  const searchResults: { url: string; pageNumber: number }[] = [];
  const resultsPerPage = 10;

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const gl = countryCode.toLowerCase() === 'gb' ? 'uk' : countryCode.toLowerCase();

    try {
      const msg = `[Serper] API Request: "${query}" (page=${pageNum})`;
      console.log(msg);
      if (onLog) onLog(msg);
      
      const response = await fetch('https://google.serper.dev/search', {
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

      const data = await response.json();

      if (!response.ok) {
        const status = response.status;
        const message = data.message || response.statusText;
        console.error(`[Serper] API Error on page ${pageNum}: [${status}] ${message}`);

        if (status === 403 || status === 429 || status === 401) {
          throw new QuotaExceededError(`Serper API auth/quota failed: ${message}`);
        }
        break; 
      }

      const results = data.organic || [];

      if (results.length > 0) {
        for (const item of results) {
          if (item.link) {
            searchResults.push({ url: item.link, pageNumber: pageNum });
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
