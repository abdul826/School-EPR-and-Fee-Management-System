import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as gateway from './gateway.service.js';
import { handleRazorpayWebhook } from './webhooks.service.js';
import { reconcileSchool } from '../payments/reconcile.service.js';

/** Payment gateway connection: only the School Super Admin (roles matrix). Secrets are never returned. */
export function integrationRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN'));

  router.get('/razorpay', async (req, res) => {
    res.json({ success: true, data: await gateway.getGatewayStatus(ctx, req.tenant) });
  });
  router.put('/razorpay', async (req, res) => {
    res.json({ success: true, data: await gateway.connectWithTestKeys(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.delete('/razorpay', async (req, res) => {
    res.json({ success: true, data: await gateway.disconnectGateway(ctx, req.tenant, req.auth, requestMeta(req)) });
  });
  router.put('/razorpay/online', async (req, res) => {
    res.json({ success: true, data: await gateway.setOnlinePayments(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  // Support button: check this school's pending online payments with Razorpay right now.
  router.post('/razorpay/reconcile', async (req, res) => {
    res.json({ success: true, data: await reconcileSchool(ctx, req.tenant) });
  });
  router.get('/razorpay/connect', (req, res) => {
    // The host was already matched to this school by the tenant resolver, so it is safe to send the owner back to it.
    res.json({ success: true, data: gateway.startOAuth(ctx, req.tenant, req.auth, `${req.protocol}://${req.get('host')}`) });
  });
  return router;
}

/** OAuth return URL: turns Razorpay's `code` into a stored connection, then sends the owner back to Settings. */
export function razorpayOAuthCallbackRoutes(ctx) {
  const router = Router();
  router.get('/', async (req, res, next) => {
    const back = (origin, query) => res.redirect(`${origin}/console/settings?tab=gateway&${query}`);
    try {
      const { origin } = await gateway.finishOAuth(ctx, { code: req.query.code, state: req.query.state });
      back(origin, 'connected=1');
    } catch (err) {
      const origin = gateway.oauthStateOrigin(ctx, req.query.state);
      if (origin) return back(origin, `error=${encodeURIComponent(err.code ?? 'GATEWAY_ERROR')}`);
      next(err);
    }
  });
  return router;
}

/** Razorpay webhooks (FR-047): signature over the raw body, school found from the account id, each event processed once. */
export function webhookRoutes(ctx) {
  const router = Router();
  router.post('/razorpay', async (req, res) => {
    const result = await handleRazorpayWebhook(ctx, { rawBody: req.rawBody, payload: req.body, signature: req.get('x-razorpay-signature'), eventId: req.get('x-razorpay-event-id'), meta: requestMeta(req) });
    res.json({ success: true, data: result });
  });
  return router;
}
