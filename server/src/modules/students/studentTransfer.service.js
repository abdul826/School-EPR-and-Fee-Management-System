import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { csvToObjects, toCsv } from '../../lib/csv.js';
import { keyOf, objectId, todayIST } from '../../lib/fields.js';
import { createStudentRecord, createStudentSchema, listStudents, resolveYear } from './students.service.js';

export const MAX_IMPORT_ROWS = 1000;
const MAX_EXPORT_ROWS = 5000;

// ---------- export ----------

const rupees = (paise) => (Number.isSafeInteger(paise) ? (paise / 100).toFixed(2).replace(/\.00$/, '') : '');

/** Same headers as the import template, so an export can be edited and imported again. */
export const COLUMNS = [
  { header: 'admissionNo', value: (s) => s.admissionNo },
  { header: 'rollNo', value: (s) => s.enrollment?.rollNo ?? '' },
  { header: 'firstName', value: (s) => s.firstName },
  { header: 'lastName', value: (s) => s.lastName ?? '' },
  { header: 'gender', value: (s) => s.gender },
  { header: 'dob', value: (s) => s.dob ?? '' },
  { header: 'category', value: (s) => s.category ?? '' },
  { header: 'subCategory', value: (s) => s.subCategory ?? '' },
  { header: 'class', value: (s) => s.enrollment?.className ?? '' },
  { header: 'section', value: (s) => s.enrollment?.sectionName ?? '' },
  { header: 'guardianName', value: (s) => s.guardian.name },
  { header: 'fatherName', value: (s) => s.guardian.fatherName ?? '' },
  { header: 'motherName', value: (s) => s.guardian.motherName ?? '' },
  { header: 'guardianPhone', value: (s) => s.guardian.phone },
  { header: 'guardianEmail', value: (s) => s.guardian.email ?? '' },
  { header: 'address', value: (s) => s.address ?? '' },
  { header: 'admissionDate', value: (s) => s.admissionDate },
  { header: 'previousDues', value: (s) => rupees(s.previousDuesPaise) },
  { header: 'status', value: (s) => s.status },
  { header: 'usesTransport', value: (s) => (s.transport.uses ? 'yes' : 'no') },
];

async function collect(tenant, auth, query) {
  const all = [];
  let meta;
  for (let page = 1; ; page += 1) {
    const result = await listStudents(tenant, auth, { ...query, page, limit: 500 });
    meta = result.meta;
    all.push(...result.items);
    if (all.length >= meta.total || result.items.length === 0) break;
    if (all.length >= MAX_EXPORT_ROWS) throw new AppError(413, 'EXPORT_TOO_LARGE', `Narrow the filters: at most ${MAX_EXPORT_ROWS} students per export`);
  }
  return { items: all, meta };
}

function pdfBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, info: { Title: 'Student list' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

const PDF_COLUMNS = [
  { header: '#', width: 28, value: (_s, i) => String(i + 1) },
  { header: 'Adm. No', width: 90, value: (s) => s.admissionNo },
  { header: 'Roll', width: 34, value: (s) => String(s.enrollment?.rollNo ?? '') },
  { header: 'Name', width: 150, value: (s) => s.fullName },
  { header: 'Class', width: 80, value: (s) => `${s.enrollment?.className ?? ''} ${s.enrollment?.sectionName ?? ''}` },
  { header: 'Gender', width: 50, value: (s) => ({ MALE: 'M', FEMALE: 'F', OTHER: 'O' })[s.gender] },
  { header: 'Category', width: 60, value: (s) => s.category ?? '' },
  { header: 'Guardian', width: 140, value: (s) => s.guardian.name },
  { header: 'Mobile', width: 100, value: (s) => s.guardian.phone },
  { header: 'Status', width: 46, value: (s) => ({ ACTIVE: 'Active', LEFT: 'Left', PASSED_OUT: 'Passed' })[s.status] },
];

async function studentsPdf(tenant, items, meta) {
  const settings = await tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }).lean();
  return pdfBuffer((doc) => {
    const left = doc.page.margins.left;
    const header = () => {
      doc.font('Helvetica-Bold').fontSize(14).text(settings?.branding?.name ?? 'School', left, 32);
      doc.font('Helvetica').fontSize(9).fillColor('#555').text(`Student list · Session ${meta.academicYear.name} · Generated ${todayIST()}`).fillColor('#000');
      doc.moveDown(0.6);
      let x = left;
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(8);
      for (const c of PDF_COLUMNS) {
        doc.text(c.header, x, y, { width: c.width - 4 });
        x += c.width;
      }
      doc.moveTo(left, y + 12).lineTo(x, y + 12).strokeColor('#999').stroke();
      doc.y = y + 16;
      doc.font('Helvetica').fontSize(8);
    };
    header();
    items.forEach((s, i) => {
      if (doc.y > doc.page.height - 60) {
        doc.addPage();
        header();
      }
      let x = left;
      const y = doc.y;
      for (const c of PDF_COLUMNS) {
        doc.text(c.value(s, i) ?? '', x, y, { width: c.width - 4, height: 11, ellipsis: true, lineBreak: false });
        x += c.width;
      }
      doc.y = y + 13;
    });
    doc.moveDown(1).font('Helvetica-Bold').fontSize(9).text(`Boys: ${meta.summary.boys}    Girls: ${meta.summary.girls}${meta.summary.other ? `    Other: ${meta.summary.other}` : ''}    Total: ${meta.summary.total}`, left);
  });
}

export async function exportStudents(tenant, auth, query) {
  const format = z.enum(['csv', 'json', 'pdf']).parse(query.format ?? 'csv');
  const { format: _ignored, ...filters } = query;
  const { items, meta } = await collect(tenant, auth, filters);
  const base = `students-${meta.academicYear.name}`;
  if (format === 'json') {
    const rows = items.map((s) => Object.fromEntries(COLUMNS.map((c) => [c.header, c.value(s)])));
    return { body: JSON.stringify(rows, null, 2), contentType: 'application/json; charset=utf-8', filename: `${base}.json`, count: items.length };
  }
  if (format === 'pdf') return { body: await studentsPdf(tenant, items, meta), contentType: 'application/pdf', filename: `${base}.pdf`, count: items.length };
  return { body: toCsv(COLUMNS, items), contentType: 'text/csv; charset=utf-8', filename: `${base}.csv`, count: items.length };
}

// ---------- import & bulk add ----------

const HEADER_ALIASES = {
  admissionno: 'admissionNo',
  rollno: 'rollNo',
  firstname: 'firstName',
  lastname: 'lastName',
  gender: 'gender',
  dob: 'dob',
  dateofbirth: 'dob',
  category: 'category',
  subcategory: 'subCategory',
  class: 'class',
  section: 'section',
  guardianname: 'guardianName',
  fathername: 'fatherName',
  mothername: 'motherName',
  guardianphone: 'guardianPhone',
  phone: 'guardianPhone',
  mobile: 'guardianPhone',
  guardianemail: 'guardianEmail',
  email: 'guardianEmail',
  address: 'address',
  admissiondate: 'admissionDate',
  previousdues: 'previousDues',
};

function canonical(row) {
  const out = {};
  for (const [k, v] of Object.entries(row ?? {})) {
    const key = HEADER_ALIASES[String(k).toLowerCase().replace(/[\s_-]/g, '')];
    if (key && v !== null && v !== undefined && String(v).trim() !== '') out[key] = String(v).trim();
  }
  return out;
}

const GENDER_MAP = { m: 'MALE', male: 'MALE', boy: 'MALE', f: 'FEMALE', female: 'FEMALE', girl: 'FEMALE', o: 'OTHER', other: 'OTHER' };
const CATEGORY_MAP = { gen: 'GENERAL', general: 'GENERAL', obc: 'OBC', sc: 'SC', st: 'ST', ews: 'EWS', other: 'OTHER' };

/** Accepts YYYY-MM-DD and DD-MM-YYYY / DD/MM/YYYY (common in Indian registers). */
function normaliseDate(value) {
  if (!value) return undefined;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : value;
}

function duesToPaise(value) {
  if (!value) return undefined;
  const text = value.replace(/[,₹\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'invalid';
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

const importSchema = z.object({
  format: z.enum(['csv', 'json']),
  // The JSON body limit is 1 MB (app.js); ~1000 rows of student data fit comfortably.
  content: z.string().min(1, 'The file is empty').max(900_000, 'The file is too large (max ~900 KB)'),
  academicYearId: objectId.optional(),
  dryRun: z.boolean().default(true),
});

const bulkSchema = z.object({
  academicYearId: objectId.optional(),
  classId: objectId,
  sectionId: objectId,
  students: z.array(z.record(z.string(), z.unknown())).min(1).max(200),
  dryRun: z.boolean().default(false),
});

async function classLookup(tenant) {
  const [classes, sections] = await Promise.all([tenant.models.SchoolClass.find({ isActive: true }).lean(), tenant.models.Section.find({ isActive: true }).lean()]);
  return {
    classes: new Map(classes.map((c) => [c.nameKey, c])),
    sections: new Map(sections.map((s) => [`${String(s.classId)}|${s.nameKey}`, s])),
    byId: new Map(classes.map((c) => [String(c._id), c])),
    sectionById: new Map(sections.map((s) => [String(s._id), s])),
  };
}

/**
 * Validates every row (fields, class/section, duplicates in the file and in the school).
 * Nothing is written when any row has an error.
 */
async function validateRows(tenant, rawRows, { lookup, fixed, firstLine }) {
  const errors = [];
  const valid = [];
  const seenAdm = new Map();
  const seenRoll = new Map();

  rawRows.forEach((raw, index) => {
    const line = index + firstLine;
    const r = canonical(raw);
    const add = (field, message) => errors.push({ row: line, field, message });

    let cls = fixed?.cls;
    let section = fixed?.section;
    if (!fixed) {
      cls = r.class ? lookup.classes.get(keyOf(r.class)) : null;
      if (!cls) add('class', r.class ? `Unknown class "${r.class}"` : 'Class is required');
      section = cls && r.section ? lookup.sections.get(`${String(cls._id)}|${keyOf(r.section)}`) : null;
      if (cls && !section) add('section', r.section ? `Unknown section "${r.section}" in ${cls.name}` : 'Section is required');
    }

    const dues = duesToPaise(r.previousDues);
    if (dues === 'invalid') add('previousDues', 'Enter dues in rupees, e.g. 1500 or 1500.50');
    const input = {
      firstName: r.firstName,
      lastName: r.lastName,
      gender: GENDER_MAP[(r.gender ?? '').toLowerCase()] ?? r.gender,
      dob: normaliseDate(r.dob),
      category: r.category ? CATEGORY_MAP[r.category.toLowerCase()] ?? r.category.toUpperCase() : undefined,
      subCategory: r.subCategory,
      address: r.address,
      guardian: { name: r.guardianName ?? r.fatherName, fatherName: r.fatherName, motherName: r.motherName, phone: r.guardianPhone ?? '', email: r.guardianEmail },
      admissionDate: normaliseDate(r.admissionDate),
      previousDuesPaise: dues === 'invalid' ? undefined : dues,
      admissionNo: r.admissionNo,
      classId: cls ? String(cls._id) : '000000000000000000000000',
      sectionId: section ? String(section._id) : '000000000000000000000000',
      rollNo: r.rollNo,
    };
    const parsed = createStudentSchema.safeParse(input);
    if (!parsed.success) for (const issue of parsed.error.issues) add(issue.path.join('.'), issue.message);

    if (r.admissionNo) {
      const key = keyOf(r.admissionNo);
      if (seenAdm.has(key)) add('admissionNo', `Same admission number as row ${seenAdm.get(key)}`);
      else seenAdm.set(key, line);
    }
    if (parsed.success && parsed.data.rollNo && section) {
      const key = `${String(section._id)}|${parsed.data.rollNo}`;
      if (seenRoll.has(key)) add('rollNo', `Same roll number as row ${seenRoll.get(key)} in this section`);
      else seenRoll.set(key, line);
    }
    if (parsed.success && cls && section) valid.push({ line, data: { ...parsed.data, transport: { uses: false } }, cls, section });
  });

  if (seenAdm.size) {
    const taken = await tenant.models.Student.find({ admissionNoKey: { $in: [...seenAdm.keys()] }, deletedAt: null }, { admissionNo: 1, admissionNoKey: 1 }).lean();
    for (const t of taken) errors.push({ row: seenAdm.get(t.admissionNoKey), field: 'admissionNo', message: `Admission number ${t.admissionNo} already exists` });
  }
  return { errors: errors.sort((a, b) => a.row - b.row), valid };
}

async function checkRollConflicts(tenant, year, valid) {
  const withRoll = valid.filter((v) => v.data.rollNo);
  if (!withRoll.length) return [];
  const taken = await tenant.models.StudentEnrollment.find({
    academicYearId: year._id,
    $or: withRoll.map((v) => ({ sectionId: v.section._id, rollNo: v.data.rollNo })),
  }).lean();
  return withRoll
    .filter((v) => taken.some((t) => String(t.sectionId) === String(v.section._id) && t.rollNo === v.data.rollNo))
    .map((v) => ({ row: v.line, field: 'rollNo', message: `Roll number ${v.data.rollNo} is already used in ${v.cls.name} ${v.section.name}` }));
}

async function processRows(ctx, tenant, actor, rawRows, { year, fixed, firstLine, dryRun, source, meta }) {
  if (rawRows.length === 0) throw Errors.validation([{ path: 'content', message: 'No student rows found' }]);
  if (rawRows.length > MAX_IMPORT_ROWS) throw Errors.validation([{ path: 'content', message: `At most ${MAX_IMPORT_ROWS} students per file` }]);
  const lookup = await classLookup(tenant);
  const { errors, valid } = await validateRows(tenant, rawRows, { lookup, fixed, firstLine });
  errors.push(...(await checkRollConflicts(tenant, year, valid)));
  errors.sort((a, b) => a.row - b.row);

  const summary = { rows: rawRows.length, valid: rawRows.length - new Set(errors.map((e) => e.row)).size, errors: errors.slice(0, 200), errorCount: errors.length, academicYear: year.name };
  if (dryRun || errors.length) return { ...summary, imported: 0 };

  const created = await withTransaction(ctx, async (session) => {
    const out = [];
    for (const v of valid) {
      const { student } = await createStudentRecord(ctx, tenant, actor, v.data, { session, year, classSection: { cls: v.cls, section: v.section } });
      out.push(student);
    }
    return out;
  }).catch((err) => {
    if (err?.code === 11000) throw Errors.conflict('Another change happened while importing (duplicate admission or roll number). Please run the check again.');
    throw err;
  });

  await auditTenant(tenant, meta, {
    action: source === 'BULK_ADD' ? 'STUDENTS_BULK_ADDED' : 'STUDENTS_IMPORTED',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Student',
    metadata: { count: created.length, academicYear: year.name, source },
  });
  return { ...summary, imported: created.length, admissionNos: created.map((s) => s.admissionNo) };
}

export async function importStudents(ctx, tenant, actor, input, meta) {
  const data = parseWith(importSchema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  let rows;
  try {
    rows = data.format === 'csv' ? csvToObjects(data.content) : JSON.parse(data.content);
  } catch {
    throw Errors.validation([{ path: 'content', message: `The ${data.format.toUpperCase()} file could not be read` }]);
  }
  if (!Array.isArray(rows) || rows.some((r) => typeof r !== 'object' || r === null || Array.isArray(r))) {
    throw Errors.validation([{ path: 'content', message: 'JSON must be an array of student objects' }]);
  }
  // CSV line numbers count the header row; JSON rows are numbered from 1.
  return processRows(ctx, tenant, actor, rows, { year, firstLine: data.format === 'csv' ? 2 : 1, dryRun: data.dryRun, source: data.format.toUpperCase(), meta });
}

/** Bulk add: many students typed into one class/section. */
export async function bulkAddStudents(ctx, tenant, actor, input, meta) {
  const data = parseWith(bulkSchema, input);
  const year = await resolveYear(tenant, data.academicYearId);
  const lookup = await classLookup(tenant);
  const cls = lookup.byId.get(data.classId);
  const section = lookup.sectionById.get(data.sectionId);
  if (!cls || !section || String(section.classId) !== String(cls._id)) throw Errors.validation([{ path: 'sectionId', message: 'Choose an active section of this class' }]);
  return processRows(ctx, tenant, actor, data.students, { year, fixed: { cls, section }, firstLine: 1, dryRun: data.dryRun, source: 'BULK_ADD', meta });
}
