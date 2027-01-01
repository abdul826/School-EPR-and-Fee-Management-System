import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import { todayIST } from '../../lib/fields.js';
import { resolveYear } from '../fees/generation.service.js';
import { onlinePaymentsEnabled } from '../integrations/gateway.service.js';
import { getStudentLedger } from '../fees/invoices.service.js';
import { assertLinked, createOnlineOrder, duesFor, getOnlineIntent, verifyOnlinePayment } from './online.service.js';
import { getReceipt, listStudentPayments, loadContext, loadReceipt } from './payments.service.js';
import { buildReceiptPdf } from './receiptPdf.js';

/** Children of the signed-in parent with what each one owes today (one parent login per guardian mobile, Q-14). */
async function listChildren(tenant, actor) {
  const year = await resolveYear(tenant);
  const ids = (actor.user.linkedStudentIds ?? []).map(String);
  const children = [];
  for (const id of ids) {
    let context;
    try {
      context = await loadContext(tenant, id, year);
    } catch {
      continue; // a child removed from the school simply disappears from the list
    }
    const { student, className, sectionName } = context;
    // Only what is due up to this month: the same amount an online order would ask for, before the advance credit.
    const { duePaise, cashNeededPaise } = await duesFor(tenant, student, todayIST().slice(0, 7));
    children.push({
      id: String(student._id),
      name: [student.firstName, student.lastName].filter(Boolean).join(' '),
      admissionNo: student.admissionNo,
      status: student.status,
      className,
      sectionName,
      outstandingPaise: duePaise,
      payNowPaise: cashNeededPaise,
      creditBalancePaise: student.creditBalancePaise ?? 0,
      currentPeriod: todayIST().slice(0, 7),
    });
  }
  return children;
}

/** Parent portal fee screens: read their own children's fees and receipts, and pay online. PARENT only. */
export function portalRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('PARENT'));

  router.get('/online', async (req, res) => {
    res.json({ success: true, data: { enabled: await onlinePaymentsEnabled(ctx, req.tenant) } });
  });
  router.get('/children', async (req, res) => {
    res.json({ success: true, data: await listChildren(req.tenant, req.auth) });
  });
  router.get('/children/:id/fees', async (req, res) => {
    assertLinked(req.auth, req.params.id);
    res.json({ success: true, data: await getStudentLedger(req.tenant, req.params.id, req.query) });
  });
  router.get('/children/:id/payments', async (req, res) => {
    assertLinked(req.auth, req.params.id);
    res.json({ success: true, data: await listStudentPayments(req.tenant, req.params.id) });
  });
  router.get('/receipts/:id/pdf', async (req, res) => {
    const receipt = await loadReceipt(req.tenant, req.params.id);
    assertLinked(req.auth, receipt.studentId);
    const { verifyToken } = await getReceipt(req.tenant, req.params.id, ctx.config.auth.schoolSecret);
    const pdf = await buildReceiptPdf({ receipt, verifyUrl: `${req.protocol}://${req.get('host')}/verify/${verifyToken}` });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${receipt.receiptNo}.pdf"`, 'Cache-Control': 'private, no-store' }).send(pdf);
  });
  return router;
}

/** Paying fees online (FR-025): parents only, never staff. */
export function onlinePaymentRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('PARENT'));

  router.post('/orders', async (req, res) => {
    res.status(201).json({ success: true, data: await createOnlineOrder(ctx, req.tenant, req.auth, req.body) });
  });
  router.post('/verify', async (req, res) => {
    const result = await verifyOnlinePayment(ctx, req.tenant, req.auth, req.body, requestMeta(req));
    res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
  });
  router.get('/intents/:id', async (req, res) => {
    res.json({ success: true, data: await getOnlineIntent(req.tenant, req.auth, req.params.id) });
  });
  return router;
}
