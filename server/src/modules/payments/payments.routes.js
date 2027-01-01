import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as payments from './payments.service.js';

const STAFF = ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'];

/** Fee collection (FR-022…026): School Super Admin and School Admin (roles matrix). */
export function paymentRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...STAFF));

  router.post('/collect', async (req, res) => {
    const result = await payments.collectPayment(ctx, req.tenant, req.auth, req.body, req.get('idempotency-key'), requestMeta(req));
    res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
  });
  router.get('/settings', async (req, res) => {
    res.json({ success: true, data: await payments.getPaymentSettings(req.tenant) });
  });
  router.put('/settings', async (req, res) => {
    res.json({ success: true, data: await payments.updatePaymentSettings(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.get('/student/:studentId', async (req, res) => {
    res.json({ success: true, data: await payments.listStudentPayments(req.tenant, req.params.studentId) });
  });
  router.get('/student/:studentId/credit-ledger', async (req, res) => {
    res.json({ success: true, data: await payments.getCreditLedger(req.tenant, req.params.studentId) });
  });
  router.post('/:id/void', async (req, res) => {
    res.json({ success: true, data: await payments.voidPayment(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.post('/:id/cheque/clear', async (req, res) => {
    res.json({ success: true, data: await payments.clearCheque(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.post('/:id/cheque/bounce', async (req, res) => {
    res.json({ success: true, data: await payments.bounceCheque(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.get('/:id', async (req, res) => {
    res.json({ success: true, data: await payments.getPayment(req.tenant, req.params.id) });
  });

  return router;
}

/** Printable receipts (staff only here; the public QR check comes with the PDF). */
export function receiptRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...STAFF));
  router.get('/:id', async (req, res) => {
    res.json({ success: true, data: await payments.getReceipt(req.tenant, req.params.id) });
  });
  return router;
}
