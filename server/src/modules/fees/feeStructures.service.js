import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { objectId } from '../../lib/fields.js';
import { paise, splitAnnual, sum } from '../../lib/money.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';

const itemSchema = z.object({
  feeHeadId: objectId,
  amountPaise: paise.default(0),
  spread: z.boolean().optional(),
  newAdmissionConcessionOnly: z.boolean().optional(),
  percentBp: z.number().int().min(1).max(10_000).optional(),
});
const itemsSchema = z.array(itemSchema).min(1, 'Add at least one fee item').max(30);
const saveSchema = z.object({ academicYearId: objectId, classId: objectId, items: itemsSchema });
const bulkSchema = z.object({ academicYearId: objectId, classIds: z.array(objectId).min(1).max(60), items: itemsSchema, overwrite: z.boolean().default(false) });
const previewSchema = z.object({ items: itemsSchema });

const invalid = (index, field, message) => Errors.validation([{ path: `items.${index}.${field}`, message }]);

/**
 * Turns the submitted items into stored items with exact monthly installments.
 * Charges: monthly amount, or an annual amount spread over 12 months (Σ = annual).
 * Concession-only items (new admissions): a flat amount (same spread rule) or a percentage of the month's charges.
 */
export async function buildItems(tenant, rawItems) {
  const ids = rawItems.map((i) => i.feeHeadId);
  if (new Set(ids).size !== ids.length) throw Errors.validation([{ path: 'items', message: 'A fee head can be added only once to a structure' }]);
  const heads = new Map((await tenant.models.FeeHead.find({ _id: { $in: ids }, isActive: true }).lean()).map((h) => [String(h._id), h]));

  return rawItems.map((item, index) => {
    const head = heads.get(item.feeHeadId);
    if (!head) throw invalid(index, 'feeHeadId', 'Choose an active fee head');
    const concession = item.newAdmissionConcessionOnly ?? head.newAdmissionConcessionOnly;
    const spread = item.spread ?? head.spreadAnnually;
    const base = { feeHeadId: head._id, headName: head.name, isTransport: head.isTransport, isOptional: head.isOptional };

    if (head.isTransport) {
      if (item.spread) throw invalid(index, 'spread', 'Transport is charged monthly');
      if (item.newAdmissionConcessionOnly) throw invalid(index, 'newAdmissionConcessionOnly', 'Transport cannot be a concession');
      if (item.percentBp !== undefined) throw invalid(index, 'percentBp', 'Transport is a fixed monthly amount');
      // Students pay their own transport fee; this amount is only the fallback.
      return { ...base, amountPaise: item.amountPaise, spread: false, newAdmissionConcessionOnly: false, installmentsPaise: Array(12).fill(item.amountPaise) };
    }
    if (concession) {
      if (item.percentBp !== undefined) {
        if (item.amountPaise) throw invalid(index, 'amountPaise', 'Give either an amount or a percentage');
        return { ...base, amountPaise: 0, spread: false, newAdmissionConcessionOnly: true, percentBp: item.percentBp, installmentsPaise: [] };
      }
      if (item.amountPaise < 1) throw invalid(index, 'amountPaise', 'Enter the concession amount or a percentage');
      return { ...base, amountPaise: item.amountPaise, spread, newAdmissionConcessionOnly: true, installmentsPaise: spread ? splitAnnual(item.amountPaise) : Array(12).fill(item.amountPaise) };
    }
    if (item.percentBp !== undefined) throw invalid(index, 'percentBp', 'A percentage is only for new-admission concessions');
    if (item.amountPaise < 1) throw invalid(index, 'amountPaise', 'Enter the amount');
    return { ...base, amountPaise: item.amountPaise, spread, newAdmissionConcessionOnly: false, installmentsPaise: spread ? splitAnnual(item.amountPaise) : Array(12).fill(item.amountPaise) };
  });
}

const isCharge = (i) => !i.newAdmissionConcessionOnly;

export function itemView(i) {
  return {
    feeHeadId: String(i.feeHeadId),
    headName: i.headName,
    isTransport: Boolean(i.isTransport),
    isOptional: Boolean(i.isOptional),
    amountPaise: i.amountPaise,
    spread: Boolean(i.spread),
    newAdmissionConcessionOnly: Boolean(i.newAdmissionConcessionOnly),
    percentBp: i.percentBp ?? null,
    installmentsPaise: i.installmentsPaise ?? [],
  };
}

/** Per-month and annual totals of the compulsory charges (optional services and concessions excluded). */
export function totalsOf(items) {
  const compulsory = items.filter((i) => isCharge(i) && !i.isOptional);
  const monthlyPaise = Array.from({ length: 12 }, (_, m) => sum(compulsory.map((i) => i.installmentsPaise[m] ?? 0)));
  return { monthlyPaise, annualPaise: sum(monthlyPaise) };
}

async function lookups(tenant) {
  const [years, classes] = await Promise.all([tenant.models.AcademicYear.find().lean(), tenant.models.SchoolClass.find().lean()]);
  return { years: new Map(years.map((y) => [String(y._id), y.name])), classes: new Map(classes.map((c) => [String(c._id), c.name])) };
}

function structureView(s, names) {
  const items = s.items.map(itemView);
  return {
    id: String(s._id),
    academicYearId: String(s.academicYearId),
    academicYear: names.years.get(String(s.academicYearId)) ?? null,
    classId: String(s.classId),
    className: names.classes.get(String(s.classId)) ?? null,
    items,
    totals: totalsOf(items),
    updatedAt: s.updatedAt,
  };
}

const audit = (tenant, actor, meta, action, entityId, metadata) =>
  auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: 'FeeStructure', entityId, metadata });

async function resolveScope(tenant, academicYearId, classIds) {
  const year = await tenant.models.AcademicYear.findById(academicYearId).lean();
  if (!year) throw Errors.validation([{ path: 'academicYearId', message: 'Choose a session' }]);
  const classes = await tenant.models.SchoolClass.find({ _id: { $in: classIds }, isActive: true }).lean();
  if (classes.length !== new Set(classIds).size) throw Errors.validation([{ path: 'classId', message: 'Choose active classes' }]);
  return { year, classes };
}

export async function listStructures(tenant, query = {}) {
  let yearId = query.academicYearId;
  if (yearId !== undefined && !OBJECT_ID_PATTERN.test(String(yearId))) throw Errors.validation([{ path: 'academicYearId', message: 'Invalid id' }]);
  if (!yearId) yearId = (await tenant.models.AcademicYear.findOne({ isCurrent: true }).lean())?._id;
  if (!yearId) return [];
  const [structures, classes, names] = await Promise.all([
    tenant.models.FeeStructure.find({ academicYearId: yearId }).lean(),
    tenant.models.SchoolClass.find().sort({ order: 1 }).lean(),
    lookups(tenant),
  ]);
  const byClass = new Map(structures.map((s) => [String(s.classId), s]));
  return classes.filter((c) => byClass.has(String(c._id))).map((c) => structureView(byClass.get(String(c._id)), names));
}

export async function previewStructure(tenant, input) {
  const { items } = parseWith(previewSchema, input);
  const built = await buildItems(tenant, items);
  return { items: built.map(itemView), totals: totalsOf(built) };
}

async function upsert(tenant, actor, year, cls, items, meta) {
  const before = await tenant.models.FeeStructure.findOne({ academicYearId: year._id, classId: cls._id }).lean();
  const saved = await tenant.models.FeeStructure.findOneAndUpdate(
    { academicYearId: year._id, classId: cls._id },
    { $set: { items, updatedBy: actor.userId }, $setOnInsert: { createdBy: actor.userId } },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();
  await audit(tenant, actor, meta, 'FEE_STRUCTURE_SAVED', saved._id, {
    class: cls.name,
    academicYear: year.name,
    created: !before,
    before: before ? totalsOf(before.items).annualPaise : null,
    after: totalsOf(items).annualPaise,
    items: items.map((i) => ({ head: i.headName, amountPaise: i.amountPaise, spread: i.spread, concession: i.newAdmissionConcessionOnly, percentBp: i.percentBp ?? null })),
  });
  return { saved, created: !before };
}

/** Creates or replaces the structure of one class. Existing invoices keep their own amounts. */
export async function saveStructure(tenant, actor, input, meta) {
  const data = parseWith(saveSchema, input);
  const { year, classes } = await resolveScope(tenant, data.academicYearId, [data.classId]);
  const items = await buildItems(tenant, data.items);
  const { saved, created } = await upsert(tenant, actor, year, classes[0], items, meta);
  return { created, structure: structureView(saved, await lookups(tenant)) };
}

/** Bulk setup: the same items for many classes. Classes that already have a structure are skipped unless `overwrite`. */
export async function bulkSetup(tenant, actor, input, meta) {
  const data = parseWith(bulkSchema, input);
  const { year, classes } = await resolveScope(tenant, data.academicYearId, data.classIds);
  const items = await buildItems(tenant, data.items);
  const existing = new Set((await tenant.models.FeeStructure.find({ academicYearId: year._id }, { classId: 1 }).lean()).map((s) => String(s.classId)));
  const result = { created: [], updated: [], skipped: [] };
  for (const cls of classes) {
    if (existing.has(String(cls._id)) && !data.overwrite) {
      result.skipped.push(cls.name);
      continue;
    }
    const { created } = await upsert(tenant, actor, year, cls, items, meta);
    result[created ? 'created' : 'updated'].push(cls.name);
  }
  return result;
}

export async function deleteStructure(tenant, actor, id, meta) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Fee structure not found');
  const structure = await tenant.models.FeeStructure.findOneAndDelete({ _id: id }).lean();
  if (!structure) throw Errors.notFound('Fee structure not found');
  const names = await lookups(tenant);
  await audit(tenant, actor, meta, 'FEE_STRUCTURE_DELETED', structure._id, {
    class: names.classes.get(String(structure.classId)),
    academicYear: names.years.get(String(structure.academicYearId)),
    annualPaise: totalsOf(structure.items).annualPaise,
  });
  return { deleted: true };
}
