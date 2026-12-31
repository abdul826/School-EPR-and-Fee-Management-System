import axios from 'axios';

/**
 * Same-origin API client. The school is resolved by the server from the
 * page's host (<slug>.<domain>), so the client never sends a school id.
 * Session tokens live in HttpOnly cookies; JavaScript only reads the CSRF cookie.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  withCredentials: true,
  timeout: 20_000,
  headers: { Accept: 'application/json' },
});

const CSRF_COOKIE = 'erp_csrf';
const UNSAFE_METHODS = new Set(['post', 'put', 'patch', 'delete']);
const NO_REFRESH = /\/auth\/(login|refresh|logout|csrf)$/;

export function readCookie(name) {
  const entry = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

/** School endpoints use `/auth`; the platform console uses `/platform/auth`. */
export function authPrefixFor(url = '') {
  return url.startsWith('/platform') ? '/platform/auth' : '/auth';
}

/** Makes sure the double-submit CSRF cookie exists before the first state-changing request. */
export async function ensureCsrf(prefix = '/auth') {
  if (!readCookie(CSRF_COOKIE)) await api.get(`${prefix}/csrf`);
}

api.interceptors.request.use((config) => {
  if (UNSAFE_METHODS.has(String(config.method ?? 'get').toLowerCase())) {
    const token = readCookie(CSRF_COOKIE);
    if (token) config.headers.set('X-CSRF-Token', token);
  }
  return config;
});

const expiredListeners = new Set();
/** Called with the auth prefix when a session could not be refreshed. Returns an unsubscribe function. */
export function onSessionExpired(listener) {
  expiredListeners.add(listener);
  return () => expiredListeners.delete(listener);
}

// One refresh per realm at a time; concurrent 401s wait for the same refresh.
const inFlight = new Map();

api.interceptors.response.use(undefined, async (error) => {
  const { config, response } = error;
  if (!config || response?.status !== 401 || config._retried || NO_REFRESH.test(config.url ?? '')) throw error;

  const prefix = authPrefixFor(config.url);
  // Login always sets the CSRF cookie, so without it this browser has no session to refresh.
  if (!readCookie(CSRF_COOKIE)) {
    expiredListeners.forEach((listener) => listener(prefix));
    throw error;
  }
  if (!inFlight.has(prefix)) {
    inFlight.set(
      prefix,
      api.post(`${prefix}/refresh`).finally(() => inFlight.delete(prefix))
    );
  }
  try {
    await inFlight.get(prefix);
  } catch {
    expiredListeners.forEach((listener) => listener(prefix));
    throw error;
  }
  config._retried = true;
  return api(config);
});

/** Normalises any axios failure into `{ code, message, status, requestId, details }`. */
export function toApiError(error) {
  const status = error?.response?.status ?? 0;
  const body = error?.response?.data?.error;
  if (body?.code) {
    return { code: body.code, message: body.message, status, requestId: body.requestId ?? null, details: body.details ?? null };
  }
  if (!error?.response) {
    return { code: 'NETWORK_ERROR', message: 'Unable to reach the server. Check your connection.', status: 0, requestId: null, details: null };
  }
  return { code: 'UNEXPECTED_ERROR', message: 'Unexpected server response.', status, requestId: null, details: null };
}
