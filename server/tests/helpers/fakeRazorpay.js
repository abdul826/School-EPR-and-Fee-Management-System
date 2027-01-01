import { createServer } from 'node:http';

/** A small stand-in for the Razorpay REST API, so the real HTTP client code is exercised in tests. */
export async function startFakeRazorpay({ port = 0 } = {}) {
  const state = { keys: new Map(), tokens: new Set(), orders: new Map(), payments: new Map(), refunds: new Map(), refundByKey: new Map(), requests: [], seq: 0, oauthAccountId: 'acc_OauthTest01', oauthLive: false, failRefunds: false, failFetchPayment: false, refundThenError: false };
  const id = (prefix) => `${prefix}${String((state.seq += 1)).padStart(6, '0')}${Math.random().toString(36).slice(2, 6)}`;

  const authorized = (header = '') => {
    if (header.startsWith('Bearer ')) return state.tokens.has(header.slice(7));
    if (!header.startsWith('Basic ')) return false;
    const [keyId, secret] = Buffer.from(header.slice(6), 'base64').toString().split(':');
    return state.keys.get(keyId) === secret;
  };

  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://fake');
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      const send = (status, json) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      state.requests.push({ method: req.method, path: url.pathname, auth: req.headers.authorization, body, headers: req.headers });

      if (url.pathname === '/token' && req.method === 'POST') {
        const accessToken = id('tok_');
        state.tokens.add(accessToken);
        return send(200, {
          access_token: accessToken,
          refresh_token: id('ref_'),
          public_token: state.oauthLive ? 'rzp_live_oauthpub1' : 'rzp_test_oauthpub1',
          razorpay_account_id: state.oauthAccountId,
          expires_in: 3600,
          token_type: 'Bearer',
        });
      }
      if (!authorized(req.headers.authorization)) return send(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } });

      const parts = url.pathname.split('/').filter(Boolean); // v1, <resource>, <id>, <action>
      const [, resource, rid, action] = parts;
      if (resource === 'payments' && !rid) return send(200, { entity: 'collection', count: 0, items: [] });
      if (resource === 'orders' && req.method === 'POST') {
        const order = { id: id('order_'), entity: 'order', amount: body.amount, currency: body.currency, receipt: body.receipt, notes: body.notes ?? {}, status: 'created' };
        state.orders.set(order.id, order);
        return send(200, order);
      }
      if (resource === 'orders' && rid && action === 'payments') return send(200, { entity: 'collection', items: [...state.payments.values()].filter((p) => p.order_id === rid) });
      if (resource === 'payments' && rid && !action && state.failFetchPayment) return send(500, { error: { description: 'Gateway is having a problem' } });
      if (resource === 'payments' && rid && !action) return state.payments.has(rid) ? send(200, state.payments.get(rid)) : send(404, { error: { description: 'The id provided does not exist' } });
      if (resource === 'payments' && rid && action === 'capture') {
        const p = state.payments.get(rid);
        if (!p) return send(404, { error: { description: 'The id provided does not exist' } });
        p.status = 'captured';
        return send(200, p);
      }
      if (resource === 'payments' && rid && action === 'refund') {
        const p = state.payments.get(rid);
        if (!p) return send(404, { error: { description: 'The id provided does not exist' } });
        if (state.failRefunds) return send(400, { error: { description: 'Refund could not be processed' } });
        const key = req.headers['x-refund-idempotency'];
        if (key && state.refundByKey.has(key)) return send(200, state.refundByKey.get(key));
        if (body.amount > p.amount - p.amount_refunded) return send(400, { error: { description: 'The refund amount provided is greater than the amount captured' } });
        const refund = { id: id('rfnd_'), entity: 'refund', payment_id: rid, amount: body.amount, status: 'processed', notes: body.notes ?? {} };
        state.refunds.set(refund.id, refund);
        if (key) state.refundByKey.set(key, refund);
        p.amount_refunded += body.amount;
        p.status = p.amount_refunded >= p.amount ? 'refunded' : p.status;
        // The refund really happened at Razorpay, but the answer never reaches the caller.
        if (state.refundThenError) return send(500, { error: { description: 'Gateway timeout' } });
        return send(200, refund);
      }
      if (resource === 'payments' && rid && action === 'refunds') return send(200, { entity: 'collection', items: [...state.refunds.values()].filter((r) => r.payment_id === rid) });
      if (resource === 'refunds' && rid) return state.refunds.has(rid) ? send(200, state.refunds.get(rid)) : send(404, { error: { description: 'The id provided does not exist' } });
      return send(404, { error: { description: 'Not found' } });
    });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  return {
    url: base,
    state,
    addKeys(keyId, secret) {
      state.keys.set(keyId, secret);
    },
    /** What a parent's successful Checkout leaves behind at Razorpay. */
    payOrder(orderId, { status = 'captured', amount } = {}) {
      const order = state.orders.get(orderId);
      const payment = { id: id('pay_'), entity: 'payment', order_id: orderId, amount: amount ?? order.amount, currency: 'INR', status, method: 'upi', amount_refunded: 0, notes: order.notes, captured: status === 'captured' };
      state.payments.set(payment.id, payment);
      return payment;
    },
    /** A refund made in the Razorpay dashboard. */
    refund(paymentId, amount) {
      const p = state.payments.get(paymentId);
      const refund = { id: id('rfnd_'), entity: 'refund', payment_id: paymentId, amount, status: 'processed', notes: {} };
      state.refunds.set(refund.id, refund);
      p.amount_refunded += amount;
      p.status = p.amount_refunded >= p.amount ? 'refunded' : p.status;
      return refund;
    },
    requestsTo(pathPart) {
      return state.requests.filter((r) => r.path.includes(pathPart));
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
