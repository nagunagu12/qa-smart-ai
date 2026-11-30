import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, setCsrfToken } from './api';

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setCsrfToken('');
  });

  it('reads the network body at once, so an ignored no-store response never stays open', async () => {
    const network = new Response('{"detail":"Not signed in."}', { status: 401, headers: { 'Cache-Control': 'no-store' } });
    vi.stubGlobal('fetch', vi.fn(async () => network));
    const response = await apiFetch('/api/v1/auth/me');
    expect(network.bodyUsed).toBe(true); // drained immediately, even if the caller never reads it
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ detail: 'Not signed in.' }); // callers still get the body
  });

  it('keeps empty responses empty and sends the CSRF token on changes', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    setCsrfToken('synthetic-csrf');
    const response = await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    const init = fetchMock.mock.calls[0][1] ?? {};
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
    expect(init.credentials).toBe('include');
  });
});
