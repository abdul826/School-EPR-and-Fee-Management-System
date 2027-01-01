import { AppError } from '../../lib/errors.js';

const TIMEOUT_MS = 15_000;

/** Raised when Razorpay answers with an error; `gatewayStatus` is the HTTP status it used. */
export class GatewayError extends AppError {
  constructor(gatewayStatus, message, details) {
    super(502, 'GATEWAY_ERROR', message, details);
    this.gatewayStatus = gatewayStatus;
  }
}

const authHeader = (credentials) =>
  credentials.accessToken ? `Bearer ${credentials.accessToken}` : `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64')}`;

/**
 * Thin Razorpay REST client. `credentials` is either `{ keyId, keySecret }` (test keys) or `{ accessToken }` (OAuth);
 * amounts are always in paise, exactly as Razorpay expects them.
 */
export function createRazorpayClient(config, { fetchImpl } = {}) {
  const { apiBase, authBase } = config.integrations.razorpay;
  const doFetch = fetchImpl ?? globalThis.fetch;

  async function send(url, { method = 'GET', headers = {}, body } = {}) {
    let res;
    try {
      res = await doFetch(url, { method, headers: { Accept: 'application/json', ...headers }, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new AppError(502, 'GATEWAY_UNREACHABLE', 'Razorpay could not be reached. Please try again in a moment.');
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) throw new GatewayError(res.status, json?.error?.description ?? json?.error_description ?? `Razorpay answered with status ${res.status}`);
    return json;
  }

  const api = (credentials, method, path, payload, extraHeaders = {}) =>
    send(`${apiBase}${path}`, {
      method,
      headers: { Authorization: authHeader(credentials), ...(payload ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders },
      body: payload ? JSON.stringify(payload) : undefined,
    });

  const token = (form) =>
    send(`${authBase}/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });

  return {
    /** Cheap authenticated call used to check that a pair of keys is accepted. */
    ping: (credentials) => api(credentials, 'GET', '/v1/payments?count=1'),
    createOrder: (credentials, { amountPaise, receipt, notes }) => api(credentials, 'POST', '/v1/orders', { amount: amountPaise, currency: 'INR', receipt, notes }),
    fetchOrderPayments: (credentials, orderId) => api(credentials, 'GET', `/v1/orders/${encodeURIComponent(orderId)}/payments`),
    fetchPayment: (credentials, paymentId) => api(credentials, 'GET', `/v1/payments/${encodeURIComponent(paymentId)}`),
    capturePayment: (credentials, paymentId, amountPaise) => api(credentials, 'POST', `/v1/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: 'INR' }),
    refundPayment: (credentials, paymentId, { amountPaise, notes, idempotencyKey }) =>
      api(credentials, 'POST', `/v1/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, notes }, idempotencyKey ? { 'X-Refund-Idempotency': idempotencyKey } : {}),
    fetchPaymentRefunds: (credentials, paymentId) => api(credentials, 'GET', `/v1/payments/${encodeURIComponent(paymentId)}/refunds`),
    fetchRefund: (credentials, refundId) => api(credentials, 'GET', `/v1/refunds/${encodeURIComponent(refundId)}`),
    exchangeAuthCode: ({ clientId, clientSecret, redirectUri, code }) =>
      token({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code, mode: 'test' }),
    refreshToken: ({ clientId, clientSecret, refreshToken }) => token({ client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken }),
  };
}
