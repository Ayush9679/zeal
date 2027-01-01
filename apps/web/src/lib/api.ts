const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
// Local development remains runnable without a checked-in secret/config file;
// production still requires VITE_API_BASE_URL explicitly.
const baseUrl = (configuredBaseUrl ?? (import.meta.env.DEV ? 'http://localhost:8001' : '')).replace(/\/$/, '');
let csrfToken = '';
export function setCsrfToken(token: string) { csrfToken = token; }
export function hasSession() { return Boolean(csrfToken); }
export const apiBaseUrl = baseUrl;
export async function apiDownload(path: string): Promise<Blob> {
  if (!baseUrl) throw new Error('API URL is not configured');
  const response = await fetch(`${baseUrl}${path}`, { credentials: 'include' });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Download failed: ${response.status}`);
  }
  return response.blob();
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (!baseUrl) throw new Error('VITE_API_BASE_URL is required for the production web build.');
  const isFormData = options.body instanceof FormData;
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || `API request failed: ${response.status}`); }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
