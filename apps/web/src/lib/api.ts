const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
// Keep production API requests on the frontend origin so session cookies are
// first-party. Local development can still target its separate API server.
const baseUrl = (import.meta.env.DEV ? configuredBaseUrl || 'http://localhost:8001' : '').replace(/\/$/, '');
let csrfToken = '';
export function setCsrfToken(token: string) { csrfToken = token; }
export function hasSession() { return Boolean(csrfToken); }
export const apiBaseUrl = baseUrl;

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly kind: 'http' | 'network' | 'timeout' | 'response',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function notifyUnauthorized(path: string, status: number) {
  if (status !== 401 || path === '/api/auth/login' || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('zeal:unauthorized', { detail: { path } }));
}

export async function apiDownload(path: string): Promise<Blob> {
  const response = await fetch(`${baseUrl}${path}`, { credentials: 'include', cache: 'no-store' });
  if (!response.ok) {
    notifyUnauthorized(path, response.status);
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Download failed: ${response.status}`);
  }
  return response.blob();
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const isFormData = options.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...options,
      credentials: 'include',
      cache: 'no-store',
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
        ...options.headers,
      },
    });
  } catch {
    const timedOut = options.signal?.aborted && options.signal.reason === 'zeal-submission-timeout';
    throw new ApiRequestError(
      timedOut
        ? 'The request timed out before the server confirmed the result.'
        : 'The network connection failed before the server confirmed the result.',
      timedOut ? 'timeout' : 'network',
    );
  }
  if (!response.ok) {
    notifyUnauthorized(path, response.status);
    const body = await response.json().catch(() => ({}));
    throw new ApiRequestError(body.error || `API request failed with status ${response.status}.`, 'http', response.status);
  }
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiRequestError('The server response could not be read.', 'response', response.status);
  }
}
