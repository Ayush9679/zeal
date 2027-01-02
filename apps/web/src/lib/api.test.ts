// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('API transport', () => {
  it('uses the same-origin API path in production even when an old Render base URL is configured', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_BASE_URL', 'https://zeal-backend-innz.onrender.com');
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const { apiBaseUrl, apiRequest } = await import('./api');
    await apiRequest('/api/events');

    expect(apiBaseUrl).toBe('');
    expect(fetchMock).toHaveBeenCalledWith('/api/events', expect.objectContaining({ credentials: 'include', cache: 'no-store' }));
  });

  it('preserves the configured API base URL for local development', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8012/');
    const { apiBaseUrl } = await import('./api');

    expect(apiBaseUrl).toBe('http://localhost:8012');
  });

  it('sends multipart uploads and private downloads through same-origin API paths without caching', async () => {
    vi.stubEnv('DEV', false);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"artworkKey":"/api/event-banners/test.webp"}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { apiDownload, apiRequest } = await import('./api');
    const form = new FormData();
    form.append('banner', new Blob(['banner'], { type: 'image/webp' }), 'banner.webp');

    await apiRequest('/api/admin/event-banners', { method: 'POST', body: form });
    await apiDownload('/api/payment-proofs/proof-id');

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/admin/event-banners', expect.objectContaining({ method: 'POST', body: form, credentials: 'include', cache: 'no-store' }));
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Content-Type');
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/payment-proofs/proof-id', { credentials: 'include', cache: 'no-store' });
  });

  it('notifies the app when a protected request loses its session', async () => {
    vi.stubEnv('DEV', false);
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"error":"Authentication required"}', { status: 401, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const unauthorized = vi.fn();
    window.addEventListener('zeal:unauthorized', unauthorized);
    const { apiRequest } = await import('./api');

    await expect(apiRequest('/api/admin/overview')).rejects.toThrow('Authentication required');
    expect(unauthorized).toHaveBeenCalledOnce();
    expect((unauthorized.mock.calls[0][0] as CustomEvent).detail).toEqual({ path: '/api/admin/overview' });
    window.removeEventListener('zeal:unauthorized', unauthorized);
  });

  it('keeps login failures in the login form without treating them as an expired session', async () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"Invalid credentials"}', { status: 401, headers: { 'Content-Type': 'application/json' } })));
    const unauthorized = vi.fn();
    window.addEventListener('zeal:unauthorized', unauthorized);
    const { apiRequest } = await import('./api');

    await expect(apiRequest('/api/auth/login', { method: 'POST', body: '{}' })).rejects.toThrow('Invalid credentials');
    expect(unauthorized).not.toHaveBeenCalled();
    window.removeEventListener('zeal:unauthorized', unauthorized);
  });

  it('classifies network, timeout, and validation responses without retrying requests', async () => {
    vi.stubEnv('DEV', false);
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
      .mockResolvedValueOnce(new Response('{"error":"Enter the UTR"}', { status: 400, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { apiRequest } = await import('./api');

    await expect(apiRequest('/api/events')).rejects.toMatchObject({ kind: 'network' });
    const controller = new AbortController();
    controller.abort('zeal-submission-timeout');
    await expect(apiRequest('/api/registrations', { method: 'POST', signal: controller.signal })).rejects.toMatchObject({ kind: 'timeout' });
    await expect(apiRequest('/api/registrations', { method: 'POST' })).rejects.toMatchObject({
      kind: 'http', status: 400, message: 'Enter the UTR',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
