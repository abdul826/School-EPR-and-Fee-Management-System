import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';

const objectId = z.string().regex(OBJECT_ID_PATTERN, 'Invalid id');
const keyOf = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const isDuplicate = (err) => err?.code === 11000;

function audit(tenant, actor, meta, action, entityType, entityId, metadata) {
  return auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType, entityId, metadata });
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** Session dates for a start year and start month: 2026 + April → 2026-04-01 … 2027-03-31, "2026-27". */
export function sessionFor(startYear, startMonth) {
  const startDate = `${startYear}-${pad(startMonth)}-01`;
  const next = new Date(Date.UTC(startYear + 1, startMonth - 1, 1));
  next.setUTCDate(0);
  const endDate = next.toISOString().slice(0, 10);
  return { name: `${startYear}-${pad((startYear + 1) % 100)}`, startDate, endDate };
}

// ---------- views ----------

export const yearView = (y) => ({
  id: String(y._id),
  name: y.name,
  startYear: y.startYear,
  startDate: y.startDate,
  endDate: y.endDate,
  isCurrent: Boolean(y.isCurrent),
});

const sectionView = (s) => ({
  id: String(s._id),
  classId: String(s.classId),
  name: s.name,
  classTeacherId: s.classTeacherId ? String(s.classTeacherId) : null,
  isActive: Boolean(s.isActive),
});

const subjectView = (s) => ({ id: String(s._id), name: s.name, code: s.code ?? null, isActive: Boolean(s.isActive) });

// ---------- academic years ----------

const createYearSchema = z.object({
  startYear: z.coerce.number().int().min(2000).max(2100),
  makeCurrent: z.boolean().default(false),
});

async function loadAcademicSettings(tenant) {
  const settings = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
  return settings?.academic ?? { sessionStartMonth: 4 };
}

export async function listAcademicYears(tenant) {
  const years = await tenant.models.AcademicYear.find().sort({ startYear: -1 }).lean();
  return years.map(yearView);
}

export async function createAcademicYear(ctx, tenant, actor, input, meta) {
  const { startYear, makeCurrent } = parseWith(createYearSchema, input);
  const { AcademicYear } = tenant.models;
  const academic = await loadAcademicSettings(tenant);
  const session = sessionFor(startYear, academic.sessionStartMonth ?? 4);

  const overlap = await AcademicYear.findOne({ startDate: { $lte: session.endDate }, endDate: { $gte: session.startDate } }).lean();
  if (overlap) throw Errors.conflict(`Session ${session.name} overlaps the existing session ${overlap.name}`);

  const created = await withTransaction(ctx, async (s) => {
    const first = (await AcademicYear.countDocuments({}, { session: s })) === 0;
    const current = makeCurrent || first;
    if (current) await AcademicYear.updateMany({ isCurrent: true }, { $set: { isCurrent: false } }, { session: s });
    const [year] = await AcademicYear.create([{ ...session, startYear, isCurrent: current, createdBy: actor.userId }], { session: s });
    return year;
  }).catch((err) => {
    if (isDuplicate(err)) throw Errors.conflict(`Session ${session.name} already exists`);
    throw err;
  });

  await audit(tenant, actor, meta, 'ACADEMIC_YEAR_CREATED', 'AcademicYear', created._id, { name: created.name, isCurrent: created.isCurrent });
  return yearView(created.toObject());
}

export async function setCurrentAcademicYear(ctx, tenant, actor, id, meta) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Session not found');
  const { AcademicYear } = tenant.models;
  const target = await AcademicYear.findById(id).lean();
  if (!target) throw Errors.notFound('Session not found');
  if (target.isCurrent) return yearView(target);

  const previous = await AcademicYear.findOne({ isCurrent: true }).lean();
  await withTransaction(ctx, async (s) => {
    await AcademicYear.updateMany({ isCurrent: true }, { $set: { isCurrent: false } }, { session: s });
    await AcademicYear.updateOne({ _id: target._id }, { $set: { isCurrent: true } }, { session: s });
  });
  await audit(tenant, actor, meta, 'ACADEMIC_YEAR_SET_CURRENT', 'AcademicYear', target._id, { name: target.name, previous: previous?.name ?? null });
  return yearView({ ...target, isCurrent: true });
}

// ---------- classes & sections ----------

const className = z.string().trim().min(1, 'Enter a class name').max(40);
const sectionName = z.string().trim().min(1, 'Enter a section name').max(20);

const createClassesSchema = z.object({
  classes: z.array(z.object({ name: className })).min(1).max(30),
  sectionNames: z.array(sectionName).max(26).default([]),
});

const updateClassSchema = z
  .object({ name: className.optional(), isActive: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.isActive !== undefined, 'Nothing to update');

const reorderSchema = z.object({ classIds: z.array(objectId).min(1).max(100) });
const createSectionSchema = z.object({ name: sectionName });
const updateSectionSchema = z
  .object({ name: sectionName.optional(), isActive: z.boolean().optional(), classTeacherId: objectId.nullable().optional() })
  .refine((v) => v.name !== undefined || v.isActive !== undefined || v.classTeacherId !== undefined, 'Nothing to update');

function uniqueKeys(names, label) {
  const keys = names.map(keyOf);
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) throw Errors.validation([{ path: label, message: `"${dup}" is listed twice` }]);
  return keys;
}

export async function listClasses(tenant, { includeInactive = false } = {}) {
  const { SchoolClass, Section } = tenant.models;
  const filter = includeInactive ? {} : { isActive: true };
  const [classes, sections] = await Promise.all([
    SchoolClass.find(filter).sort({ order: 1, createdAt: 1 }).lean(),
    Section.find(filter).sort({ nameKey: 1 }).lean(),
  ]);
  const byClass = new Map();
  for (const s of sections) {
    const key = String(s.classId);
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key).push(sectionView(s));
  }
  return classes.map((c) => ({
    id: String(c._id),
    name: c.name,
    order: c.order,
    isActive: Boolean(c.isActive),
    sections: byClass.get(String(c._id)) ?? [],
  }));
}

/** Adds one or more classes (in the given order, after existing ones), each with the same section names. */
export async function createClasses(ctx, tenant, actor, input, meta) {
  const data = parseWith(createClassesSchema, input);
  const classKeys = uniqueKeys(data.classes.map((c) => c.name), 'classes');
  const sectionKeys = uniqueKeys(data.sectionNames, 'sectionNames');
  const { SchoolClass, Section } = tenant.models;

  const existing = await SchoolClass.find({ nameKey: { $in: classKeys } }).lean();
  if (existing.length) throw Errors.conflict(`Already exists: ${existing.map((c) => c.name).join(', ')}`);

  const created = await withTransaction(ctx, async (s) => {
    const last = await SchoolClass.findOne({}, { order: 1 }, { session: s }).sort({ order: -1 }).lean();
    let order = (last?.order ?? -1) + 1;
    const classes = await SchoolClass.create(
      data.classes.map((c, i) => ({ name: c.name, nameKey: classKeys[i], order: order++ })),
      { session: s, ordered: true }
    );
    if (sectionKeys.length) {
      await Section.create(
        classes.flatMap((cls) => data.sectionNames.map((name, i) => ({ classId: cls._id, name, nameKey: sectionKeys[i] }))),
        { session: s, ordered: true }
      );
    }
    return classes;
  }).catch((err) => {
    if (isDuplicate(err)) throw Errors.conflict('A class with this name already exists');
    throw err;
  });

  await audit(tenant, actor, meta, 'CLASSES_CREATED', 'SchoolClass', created[0]._id, {
    classes: created.map((c) => c.name),
    sections: data.sectionNames,
  });
  return listClasses(tenant, { includeInactive: true });
}

async function findClass(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Class not found');
  const cls = await tenant.models.SchoolClass.findById(id).lean();
  if (!cls) throw Errors.notFound('Class not found');
  return cls;
}

export async function updateClass(tenant, actor, id, input, meta) {
  const data = parseWith(updateClassSchema, input);
  const cls = await findClass(tenant, id);
  if (data.isActive === false) {
    const academic = await loadAcademicSettings(tenant);
    if (academic.finalClassId && String(academic.finalClassId) === String(cls._id)) {
      throw Errors.conflict('This class is set as the final class. Choose another final class first.');
    }
  }
  const update = {};
  if (data.name !== undefined) Object.assign(update, { name: data.name, nameKey: keyOf(data.name) });
  if (data.isActive !== undefined) update.isActive = data.isActive;

  try {
    await tenant.models.SchoolClass.updateOne({ _id: cls._id }, { $set: update });
  } catch (err) {
    if (isDuplicate(err)) throw Errors.conflict('A class with this name already exists');
    throw err;
  }
  await audit(tenant, actor, meta, 'CLASS_UPDATED', 'SchoolClass', cls._id, { before: { name: cls.name, isActive: cls.isActive }, after: update });
  return listClasses(tenant, { includeInactive: true });
}

/** Saves the class order used for promotion (Nursery → LKG → … → Class 10). Must list every class exactly once. */
export async function reorderClasses(ctx, tenant, actor, input, meta) {
  const { classIds } = parseWith(reorderSchema, input);
  const { SchoolClass } = tenant.models;
  const all = await SchoolClass.find({}, { _id: 1 }).lean();
  const known = new Set(all.map((c) => String(c._id)));
  if (new Set(classIds).size !== classIds.length || classIds.length !== known.size || classIds.some((id) => !known.has(id))) {
    throw Errors.validation([{ path: 'classIds', message: 'Send every class exactly once' }]);
  }
  await withTransaction(ctx, async (s) => {
    await SchoolClass.bulkWrite(
      classIds.map((id, order) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $set: { order } } } })),
      { session: s }
    );
  });
  await audit(tenant, actor, meta, 'CLASSES_REORDERED', 'SchoolClass', undefined, { classIds });
  return listClasses(tenant, { includeInactive: true });
}

export async function createSection(tenant, actor, classId, input, meta) {
  const { name } = parseWith(createSectionSchema, input);
  const cls = await findClass(tenant, classId);
  let section;
  try {
    section = await tenant.models.Section.create({ classId: cls._id, name, nameKey: keyOf(name) });
  } catch (err) {
    if (isDuplicate(err)) throw Errors.conflict(`Section ${name} already exists in ${cls.name}`);
    throw err;
  }
  await audit(tenant, actor, meta, 'SECTION_CREATED', 'Section', section._id, { class: cls.name, name });
  return sectionView(section.toObject());
}

export async function updateSection(tenant, actor, id, input, meta) {
  const data = parseWith(updateSectionSchema, input);
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Section not found');
  const { Section } = tenant.models;
  const section = await Section.findById(id).lean();
  if (!section) throw Errors.notFound('Section not found');
  const update = {};
  if (data.name !== undefined) Object.assign(update, { name: data.name, nameKey: keyOf(data.name) });
  if (data.isActive !== undefined) update.isActive = data.isActive;
  if (data.classTeacherId !== undefined) {
    if (data.classTeacherId) {
      const teacher = await tenant.models.Staff.findOne({ _id: data.classTeacherId, staffType: 'TEACHING', isActive: true }).lean();
      if (!teacher) throw Errors.validation([{ path: 'classTeacherId', message: 'Choose an active teacher' }]);
    }
    update.classTeacherId = data.classTeacherId;
  }
  let updated;
  try {
    updated = await Section.findOneAndUpdate({ _id: section._id }, { $set: update }, { returnDocument: 'after' }).lean();
  } catch (err) {
    if (isDuplicate(err)) throw Errors.conflict('A section with this name already exists in the class');
    throw err;
  }
  await audit(tenant, actor, meta, 'SECTION_UPDATED', 'Section', section._id, {
    before: { name: section.name, isActive: section.isActive, classTeacherId: section.classTeacherId ? String(section.classTeacherId) : null },
    after: update,
  });
  return sectionView(updated);
}

// ---------- subjects ----------

const subjectCode = z
  .string()
  .trim()
  .max(10)
  .nullish()
  .transform((v) => (v ? v.toUpperCase() : undefined))
  .refine((v) => v === undefined || /^[A-Z0-9-]{1,10}$/.test(v), 'Code: up to 10 letters, digits or hyphens');

const createSubjectSchema = z.object({ name: z.string().trim().min(1, 'Enter a subject name').max(60), code: subjectCode });
const updateSubjectSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  code: subjectCode,
  isActive: z.boolean().optional(),
});

function subjectConflict(err) {
  if (!isDuplicate(err)) return err;
  return Errors.conflict(err.keyPattern?.code ? 'Another subject already uses this code' : 'A subject with this name already exists');
}

export async function listSubjects(tenant, { includeInactive = false } = {}) {
  const subjects = await tenant.models.Subject.find(includeInactive ? {} : { isActive: true }).sort({ nameKey: 1 }).lean();
  return subjects.map(subjectView);
}

export async function createSubject(tenant, actor, input, meta) {
  const { name, code } = parseWith(createSubjectSchema, input);
  let subject;
  try {
    subject = await tenant.models.Subject.create({ name, nameKey: keyOf(name), code });
  } catch (err) {
    throw subjectConflict(err);
  }
  await audit(tenant, actor, meta, 'SUBJECT_CREATED', 'Subject', subject._id, { name, code: code ?? null });
  return subjectView(subject.toObject());
}

export async function updateSubject(tenant, actor, id, input, meta) {
  const raw = input ?? {};
  const data = parseWith(updateSubjectSchema, raw);
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Subject not found');
  const { Subject } = tenant.models;
  const subject = await Subject.findById(id).lean();
  if (!subject) throw Errors.notFound('Subject not found');

  const $set = {};
  const $unset = {};
  if (data.name !== undefined) Object.assign($set, { name: data.name, nameKey: keyOf(data.name) });
  if (data.isActive !== undefined) $set.isActive = data.isActive;
  if ('code' in raw) {
    if (data.code) $set.code = data.code;
    else $unset.code = 1;
  }
  if (!Object.keys($set).length && !Object.keys($unset).length) throw Errors.validation([{ path: '', message: 'Nothing to update' }]);

  let updated;
  try {
    updated = await Subject.findOneAndUpdate({ _id: subject._id }, { $set, $unset }, { returnDocument: 'after' }).lean();
  } catch (err) {
    throw subjectConflict(err);
  }
  await audit(tenant, actor, meta, 'SUBJECT_UPDATED', 'Subject', subject._id, { before: subjectView(subject), after: subjectView(updated) });
  return subjectView(updated);
}

// ---------- academic settings ----------

const academicSettingsSchema = z.object({
  sessionStartMonth: z.coerce.number().int().min(1).max(12),
  finalClassId: objectId.nullable(),
  admissionNoPrefix: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v.toUpperCase() : null))
    .refine((v) => v === null || /^[A-Z0-9]{1,8}$/.test(v), 'Prefix: up to 8 letters or digits'),
});

export async function getAcademicSettings(tenant) {
  const academic = await loadAcademicSettings(tenant);
  return {
    sessionStartMonth: academic.sessionStartMonth ?? 4,
    finalClassId: academic.finalClassId ? String(academic.finalClassId) : null,
    admissionNoPrefix: academic.admissionNoPrefix ?? null,
  };
}

export async function updateAcademicSettings(tenant, actor, input, meta) {
  const data = parseWith(academicSettingsSchema, input);
  if (data.finalClassId) {
    const cls = await tenant.models.SchoolClass.findOne({ _id: data.finalClassId, isActive: true }).lean();
    if (!cls) throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [{ path: 'finalClassId', message: 'Choose an active class' }]);
  }
  const before = await getAcademicSettings(tenant);
  await tenant.models.SchoolSettings.updateOne(
    { singletonKey: 'settings' },
    { $set: { 'academic.sessionStartMonth': data.sessionStartMonth, 'academic.finalClassId': data.finalClassId, 'academic.admissionNoPrefix': data.admissionNoPrefix } }
  );
  const after = await getAcademicSettings(tenant);
  await audit(tenant, actor, meta, 'SETTINGS_ACADEMIC_UPDATED', 'SchoolSettings', undefined, { before, after });
  return after;
}
