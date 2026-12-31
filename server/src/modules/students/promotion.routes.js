import { Router } from 'express';
import { requestMeta } from '../../lib/audit.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';
import { listPromotions, previewPromotion, runPromotion, undoPromotion } from './promotion.service.js';

/** Promote Class / Retain / Pass-out and Undo Services (FR-009, ADR-027). School admins only. */
export function promotionRoutes(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));
  router.get('/', async (req, res) => res.json({ success: true, data: await listPromotions(req.tenant, req.query) }));
  router.get('/preview', async (req, res) => res.json({ success: true, data: await previewPromotion(req.tenant, req.query) }));
  router.post('/', async (req, res) => res.status(201).json({ success: true, data: await runPromotion(ctx, req.tenant, req.auth, req.body, requestMeta(req)) }));
  router.post('/:id/undo', async (req, res) =>
    res.json({ success: true, data: await undoPromotion(ctx, req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) })
  );
  return router;
}
