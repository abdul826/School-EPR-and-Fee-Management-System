import axios from 'axios';

/**
 * Same-origin API client. The school is resolved by the server from the
 * page's host (<slug>.<domain>), so the client never sends a school id.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  withCredentials: true,
  timeout: 20_000,
  headers: { Accept: 'application/json' },
});

/** Normalises any axios failure into `{ code, message, status, requestId }`. */
export function toApiError(error) {
  const status = error?.response?.status ?? 0;
  const body = error?.response?.data?.error;
  if (body?.code) {
    return { code: body.code, message: body.message, status, requestId: body.requestId ?? null };
  }
  if (!error?.response) {
    return { code: 'NETWORK_ERROR', message: 'Unable to reach the server. Check your connection.', status: 0, requestId: null };
  }
  return { code: 'UNEXPECTED_ERROR', message: 'Unexpected server response.', status, requestId: null };
}
