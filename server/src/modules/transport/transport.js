import { Router } from 'express';
import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant, requestMeta } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { keyOf, objectId, optionalMobile, optionalPaise, optionalText, requiredText } from '../../lib/fields.js';
import { csrfProtection } from '../../auth/csrf.js';
import { authenticate, requireRole } from '../../middleware/authenticate.js';

const isDuplicate = (err) => err?.code === 11000;

/**
 * Each master is described once: its model, the field holding the display name,
 * the editable fields and how a record is presented.
 */
const MASTERS = {
  buses: {
    model: 'Bus',
    label: 'Bus',
    nameField: 'busNumber',
    fields: {
      busNumber: requiredText(30, 'Enter the bus number'),
      registrationNo: optionalText(20),
      driverName: optionalText(120),
      driverPhone: optionalMobile,
      capacity: z.coerce.number().int().min(1).max(200).nullish(),
      routeNotes: optionalText(300),
    },
    optional: ['registrationNo', 'driverName', 'driverPhone', 'capacity', 'routeNotes'],
    view: (b) => ({
      id: String(b._id),
      busNumber: b.busNumber,
      registrationNo: b.registrationNo ?? null,
      driverName: b.driverName ?? null,
      driverPhone: b.driverPhone ?? null,
      capacity: b.capacity ?? null,
      routeNotes: b.routeNotes ?? null,
      isActive: Boolean(b.isActive),
    }),
  },
  stoppages: {
    model: 'Stoppage',
    label: 'Stoppage',
    nameField: 'name',
    fields: {
      name: requiredText(80, 'Enter the stoppage name'),
      busId: objectId.nullish(),
      defaultMonthlyFeePaise: optionalPaise,
    },
    optional: ['busId', 'defaultMonthlyFeePaise'],
    references: { busId: 'Bus' },
    view: (s) => ({
      id: String(s._id),
      name: s.name,
      busId: s.busId ? String(s.busId) : null,
      defaultMonthlyFeePaise: s.defaultMonthlyFeePaise ?? null,
      isActive: Boolean(s.isActive),
    }),
  },
  modes: {
    model: 'TransportMode',
    label: 'Transport mode',
    nameField: 'name',
    fields: { name: requiredText(40, 'Enter the mode name') },
    optional: [],
    view: (m) => ({ id: String(m._id), name: m.name, isActive: Boolean(m.isActive) }),
  },
};

function masterService(key) {
  const spec = MASTERS[key];
  const createSchema = z.object(spec.fields);
  const updateSchema = z.object({
    ...Object.fromEntries(Object.entries(spec.fields).map(([k, v]) => [k, k === spec.nameField ? v.optional() : v])),
    isActive: z.boolean().optional(),
  });

  async function checkReferences(tenant, data) {
    for (const [field, modelName] of Object.entries(spec.references ?? {})) {
      if (data[field] && !(await tenant.models[modelName].exists({ _id: data[field], isActive: true }))) {
        throw Errors.validation([{ path: field, message: 'Choose an active record' }]);
      }
    }
  }

  const conflict = () => Errors.conflict(`A ${spec.label.toLowerCase()} with this name already exists`);
  const audit = (tenant, actor, meta, action, entityId, metadata) =>
    auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: spec.model, entityId, metadata });

  return {
    async list(tenant, includeInactive) {
      const docs = await tenant.models[spec.model].find(includeInactive ? {} : { isActive: true }).sort({ nameKey: 1 }).lean();
      return docs.map(spec.view);
    },
    async create(tenant, actor, input, meta) {
      const data = parseWith(createSchema, input);
      await checkReferences(tenant, data);
      let doc;
      try {
        doc = await tenant.models[spec.model].create({ ...data, nameKey: keyOf(data[spec.nameField]) });
      } catch (err) {
        throw isDuplicate(err) ? conflict() : err;
      }
      await audit(tenant, actor, meta, `${spec.model.toUpperCase()}_CREATED`, doc._id, { name: data[spec.nameField] });
      return spec.view(doc.toObject());
    },
    async update(tenant, actor, id, input, meta) {
      const raw = input ?? {};
      const data = parseWith(updateSchema, raw);
      if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound(`${spec.label} not found`);
      const Model = tenant.models[spec.model];
      const before = await Model.findById(id).lean();
      if (!before) throw Errors.notFound(`${spec.label} not found`);
      await checkReferences(tenant, data);

      const $set = {};
      const $unset = {};
      for (const k of [...Object.keys(spec.fields), 'isActive']) {
        if (!(k in raw)) continue;
        if (data[k] !== undefined && data[k] !== null) $set[k] = data[k];
        else if (spec.optional.includes(k)) $unset[k] = 1;
      }
      if ($set[spec.nameField]) $set.nameKey = keyOf($set[spec.nameField]);
      if (!Object.keys($set).length && !Object.keys($unset).length) throw Errors.validation([{ path: '', message: 'Nothing to update' }]);

      let updated;
      try {
        updated = await Model.findOneAndUpdate({ _id: before._id }, { $set, $unset }, { returnDocument: 'after' }).lean();
      } catch (err) {
        throw isDuplicate(err) ? conflict() : err;
      }
      await audit(tenant, actor, meta, `${spec.model.toUpperCase()}_UPDATED`, before._id, { before: spec.view(before), after: spec.view(updated) });
      return spec.view(updated);
    },
  };
}

export const transportMasters = Object.fromEntries(Object.keys(MASTERS).map((k) => [k, masterService(k)]));

/** `/transport/{buses|stoppages|modes}` — managed by school admins. */
export function transportRouter(ctx) {
  const router = Router();
  router.use(csrfProtection(), authenticate(ctx), requireRole('SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'));
  for (const [key, service] of Object.entries(transportMasters)) {
    router.get(`/${key}`, async (req, res) => res.json({ success: true, data: await service.list(req.tenant, req.query.includeInactive === 'true') }));
    router.post(`/${key}`, async (req, res) => res.status(201).json({ success: true, data: await service.create(req.tenant, req.auth, req.body, requestMeta(req)) }));
    router.patch(`/${key}/:id`, async (req, res) => res.json({ success: true, data: await service.update(req.tenant, req.auth, req.params.id, req.body, requestMeta(req)) }));
  }
  return router;
}
