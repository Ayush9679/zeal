const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
// Keep production API requests on the frontend origin so session cookies are
// first-party. Local development can still target its separate API server.
const baseUrl = (import.meta.env.DEV ? configuredBaseUrl || 'http://localhost:8001' : '').replace(/\/$/, '');
let csrfToken = '';
export function setCsrfToken(token: string) { csrfToken = token; }
export function hasSession() { return Boolean(csrfToken); }
export const apiBaseUrl = baseUrl;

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
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) { notifyUnauthorized(path, response.status); const body = await response.json().catch(() => ({})); throw new Error(body.error || `API request failed: ${response.status}`); }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
