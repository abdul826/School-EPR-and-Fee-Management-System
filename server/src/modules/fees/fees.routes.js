import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import * as heads from './feeHeads.service.js';
import * as policies from './feePolicies.service.js';
import * as structures from './feeStructures.service.js';
import * as generation from './generation.service.js';
import * as invoices from './invoices.service.js';
import * as adjustments from './adjustments.service.js';
import { regenerateStudent } from './regeneration.service.js';
import { settleCredit } from '../payments/payments.service.js';
import { bulkUpdateTransportFees } from './transportFees.service.js';

/** Fee setup, generation and adjustments: School Super Admin and School Admin (roles matrix). */
export function feeRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));

  router.get('/heads', async (req, res) => {
    res.json({ success: true, data: await heads.listFeeHeads(req.tenant, { includeInactive: req.query.includeInactive === 'true' }) });
  });
  router.post('/heads', async (req, res) => {
    res.status(201).json({ success: true, data: await heads.createFeeHead(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.patch('/heads/:id', async (req, res) => {
    res.json({ success: true, data: await heads.updateFeeHead(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });

  router.get('/policies', async (req, res) => {
    res.json({ success: true, data: await policies.getFeePolicies(req.tenant) });
  });
  router.put('/policies', async (req, res) => {
    res.json({ success: true, data: await policies.updateFeePolicies(req.tenant, req.auth, req.body, requestMeta(req)) });
  });

  router.get('/structures', async (req, res) => {
    res.json({ success: true, data: await structures.listStructures(req.tenant, req.query) });
  });
  router.post('/structures/preview', async (req, res) => {
    res.json({ success: true, data: await structures.previewStructure(req.tenant, req.body) });
  });
  router.post('/structures/bulk', async (req, res) => {
    res.json({ success: true, data: await structures.bulkSetup(req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.put('/structures', async (req, res) => {
    const { created, structure } = await structures.saveStructure(req.tenant, req.auth, req.body, requestMeta(req));
    res.status(created ? 201 : 200).json({ success: true, data: structure });
  });
  router.delete('/structures/:id', async (req, res) => {
    res.json({ success: true, data: await structures.deleteStructure(req.tenant, req.auth, req.params.id, requestMeta(req)) });
  });

  router.post('/transport/bulk-update', async (req, res) => {
    res.json({ success: true, data: await bulkUpdateTransportFees(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });

  router.post('/generate', async (req, res) => {
    const result = await generation.generateFees(ctx, req.tenant, req.auth, req.body, requestMeta(req));
    // New bills are settled from advance credit right away; a failure here must not undo the generation.
    const credit = result.dryRun ? null : await settleCredit(ctx, req.tenant, req.auth, {}, requestMeta(req)).catch(() => ({ settled: 0 }));
    res.status(result.dryRun ? 200 : 201).json({ success: true, data: credit ? { ...result, creditSettled: credit.settled } : result });
  });
  router.get('/batches', async (req, res) => {
    res.json({ success: true, data: await generation.listBatches(req.tenant) });
  });
  router.post('/generate/:id/undo', async (req, res) => {
    res.json({ success: true, data: await generation.undoGeneration(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });

  router.get('/invoices', async (req, res) => {
    const { items, meta } = await invoices.listInvoices(req.tenant, req.query);
    res.json({ success: true, data: items, meta });
  });
  router.get('/invoices/:id', async (req, res) => {
    res.json({ success: true, data: await invoices.getInvoice(req.tenant, req.params.id) });
  });
  router.post('/invoices/:id/concessions', async (req, res) => {
    res.status(201).json({ success: true, data: await adjustments.addConcession(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.post('/invoices/:id/cancel', async (req, res) => {
    res.json({ success: true, data: await adjustments.cancelInvoice(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.post('/concessions/:id/revoke', async (req, res) => {
    res.json({ success: true, data: await adjustments.revokeConcession(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) });
  });
  router.post('/extra-charges', async (req, res) => {
    res.status(201).json({ success: true, data: await adjustments.addExtraCharge(ctx, req.tenant, req.auth, req.body, requestMeta(req)) });
  });
  router.post('/generate/student', async (req, res) => {
    const result = await regenerateStudent(ctx, req.tenant, req.auth, req.body, requestMeta(req));
    const credit = result.dryRun ? null : await settleCredit(ctx, req.tenant, req.auth, { studentId: result.studentId }, requestMeta(req)).catch(() => ({ settled: 0 }));
    res.status(result.dryRun ? 200 : 201).json({ success: true, data: credit ? { ...result, creditSettled: credit.settled } : result });
  });
  router.get('/students/:studentId/ledger', async (req, res) => {
    res.json({ success: true, data: await invoices.getStudentLedger(req.tenant, req.params.studentId, req.query) });
  });

  return router;
}
