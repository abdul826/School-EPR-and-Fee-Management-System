import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as payments from './payments.service.js';
import { refundOnlinePayment } from './refunds.service.js';
import { buildReceiptPdf } from './receiptPdf.js';

const STAFF = ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'];

/** Fee collection (FR-022…026): School Super Admin and School Admin (roles matrix). */
export function paymentRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...STAFF));

  router.post('/collect', async (req, res) => {
    const result = await payments.collectPayment(ctx, req.tenant, req.auth, req.body, req.get('idempotency-key'), requestMeta(req));
    res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
  });
  router.get('/upi-qr', async (req, res) => {
    res.json({ success: true, data: await payments.upiLink(req.tenant, { studentId: req.query.studentId, amountPaise: req.query.amountPaise }) });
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
  // Returning money through the gateway is a financial decision: School Super Admin only.
  router.post('/:id/refund', requireRole('SCHOOL_SUPER_ADMIN'), async (req, res) => {
    res.json({ success: true, data: await refundOnlinePayment(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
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

const verifyUrlOf = (req, token) => `${req.protocol}://${req.get('host')}/verify/${token}`;

/** Receipts for staff: data for the print page, and the Half-A4 PDF. */
export function receiptRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole(...STAFF));
  router.get('/:id', async (req, res) => {
    res.json({ success: true, data: await payments.getReceipt(req.tenant, req.params.id, ctx.config.auth.schoolSecret) });
  });
  router.get('/:id/pdf', async (req, res) => {
    const receipt = await payments.loadReceipt(req.tenant, req.params.id);
    const pdf = await buildReceiptPdf({ receipt, verifyUrl: verifyUrlOf(req, (await payments.getReceipt(req.tenant, req.params.id, ctx.config.auth.schoolSecret)).verifyToken) });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${receipt.receiptNo}.pdf"`, 'Cache-Control': 'private, no-store' }).send(pdf);
  });
  return router;
}

/** Anonymous check of a receipt from its QR code. */
export function publicReceiptRoutes(ctx) {
  const router = Router();
  router.get('/verify/:token', async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ success: true, data: await payments.verifyReceipt(req.tenant, ctx.config.auth.schoolSecret, req.params.token) });
  });
  return router;
}