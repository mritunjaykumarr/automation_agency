/** Address of the backend server. Set NEXT_PUBLIC_BACKEND_URL when deploying. */
export const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:5000').replace(/\/+$/, '');

/** Calls the backend as the signed-in user. Throws an error with a message fit to show. */
export async function api<T>(path: string, token: string | undefined, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}${path}`, {
      signal: AbortSignal.timeout(90_000),
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    throw new Error((err as Error).name === 'TimeoutError'
      ? 'The server took too long to answer. Please try again.'
      : `The backend at ${BACKEND_URL} cannot be reached.`);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 404) throw new Error('The backend is an older version than this dashboard. Deploy the latest backend.');
  if (!res.ok || data === null) throw new Error(data?.error || `The server answered with an error (${res.status}).`);
  return data as T;
}
