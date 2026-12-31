import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ensureCsrf, onSessionExpired } from '@/api/client';

/** Fake transport: records requests and answers from a handler. */
function useAdapter(handler) {
  const calls = [];
  api.defaults.adapter = async (config) => {
    calls.push({ method: config.method, url: config.url, headers: config.headers });
    const { status = 200, data = { success: true, data: null } } = (await handler(config, calls)) ?? {};
    if (status >= 400) {
      const error = new Error(`HTTP ${status}`);
      error.config = config;
      error.response = { status, data, headers: {}, config };
      throw error;
    }
    return { status, data, headers: {}, config, statusText: 'OK' };
  };
  return calls;
}

const originalAdapter = api.defaults.adapter;

beforeEach(() => {
  document.cookie = 'erp_csrf=csrf-token-123456789012345678901234567890; path=/';
});

afterEach(() => {
  api.defaults.adapter = originalAdapter;
  document.cookie = 'erp_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('CSRF header', () => {
  it('echoes the CSRF cookie on state-changing requests only', async () => {
    const calls = useAdapter(() => ({}));
    await api.get('/auth/me');
    await api.post('/auth/login', {});
    expect(calls[0].headers['X-CSRF-Token']).toBeUndefined();
    expect(calls[1].headers['X-CSRF-Token']).toBe('csrf-token-123456789012345678901234567890');
  });

  it('fetches a CSRF cookie only when missing', async () => {
    const calls = useAdapter(() => ({}));
    await ensureCsrf('/auth');
    expect(calls).toHaveLength(0);
    document.cookie = 'erp_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    await ensureCsrf('/platform/auth');
    expect(calls.map((c) => c.url)).toEqual(['/platform/auth/csrf']);
  });
});

describe('automatic session refresh', () => {
  it('refreshes once for concurrent 401s and retries the original requests', async () => {
    let refreshed = false;
    const calls = useAdapter((config) => {
      if (config.url === '/auth/refresh') {
        refreshed = true;
        return {};
      }
      return refreshed ? { data: { success: true, data: config.url } } : { status: 401, data: { success: false, error: { code: 'UNAUTHENTICATED' } } };
    });

    const [a, b] = await Promise.all([api.get('/admissions'), api.get('/settings/branding')]);
    expect([a.data.data, b.data.data]).toEqual(['/admissions', '/settings/branding']);
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1);
  });

  it('uses the platform refresh endpoint for platform requests', async () => {
    let refreshed = false;
    const calls = useAdapter((config) => {
      if (config.url === '/platform/auth/refresh') {
        refreshed = true;
        return {};
      }
      return refreshed ? {} : { status: 401, data: {} };
    });
    await api.get('/platform/schools');
    expect(calls.map((c) => c.url)).toEqual(['/platform/schools', '/platform/auth/refresh', '/platform/schools']);
  });

  it('notifies listeners and rejects when the refresh fails, without looping', async () => {
    const listener = vi.fn();
    const off = onSessionExpired(listener);
    const calls = useAdapter(() => ({ status: 401, data: { success: false, error: { code: 'UNAUTHENTICATED' } } }));
    await expect(api.get('/auth/me')).rejects.toMatchObject({ response: { status: 401 } });
    expect(listener).toHaveBeenCalledWith('/auth');
    expect(calls.map((c) => c.url)).toEqual(['/auth/me', '/auth/refresh']);
    off();
  });

  it('never tries to refresh for login failures', async () => {
    const calls = useAdapter(() => ({ status: 401, data: { success: false, error: { code: 'INVALID_CREDENTIALS' } } }));
    await expect(api.post('/auth/login', {})).rejects.toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it('skips the refresh when the browser never had a session (no CSRF cookie)', async () => {
    document.cookie = 'erp_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    const listener = vi.fn();
    const off = onSessionExpired(listener);
    const calls = useAdapter(() => ({ status: 401, data: {} }));
    await expect(api.get('/auth/me')).rejects.toBeTruthy();
    expect(calls.map((c) => c.url)).toEqual(['/auth/me']);
    expect(listener).toHaveBeenCalledWith('/auth');
    off();
  });
});
