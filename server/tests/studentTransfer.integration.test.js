import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseCsv, toCsv } from '../src/lib/csv.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('csv helpers', () => {
  it('parses quoted fields, escaped quotes, CRLF and BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
    expect(() => parseCsv('"open')).toThrow();
  });

  it('neutralises spreadsheet formulas when writing', () => {
    const csv = toCsv([{ header: 'name', value: (r) => r }], ['=HYPERLINK("x")', '+91 98', 'ok']);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain("'+91 98");
  });
});

const CSV_HEADER = 'Admission No,First Name,Last Name,Gender,DOB,Category,Class,Section,Roll No,Guardian Name,Guardian Phone,Previous Dues\n';

describe('import', () => {
  it('reports every problem in a dry run and writes nothing when any row is invalid', async () => {
    const content = `${CSV_HEADER}` +
      'IMP-1,Riya,Shah,F,14/05/2019,EWS,Class 1,A,1,Mehul Shah,98100 00001,1500.50\n' +
      'IMP-1,Kabir,,boy,2019-13-01,,Class 9,A,,Anil,123,\n' +
      ',Neel,,M,,,Class 1,Z,1,Om,9810000003,abc\n';
    const res = await A.admin.post('/api/v1/students/import', { format: 'csv', content, dryRun: false });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ rows: 3, valid: 1, imported: 0 });
    const problems = res.body.data.errors.map((e) => `${e.row}:${e.field}`);
    expect(problems).toEqual(expect.arrayContaining(['3:admissionNo', '3:class', '3:dob', '3:guardian.phone', '4:section', '4:previousDues']));
    expect(await A.tenant.models.Student.countDocuments()).toBe(0);
  });

  it('imports a valid file in one transaction with normalised values', async () => {
    const content = `${CSV_HEADER}` +
      'IMP-1,Riya,Shah,F,14/05/2019,EWS,Class 1,A,1,Mehul Shah,98100 00001,1500.50\n' +
      ',Kabir,Rao,Male,2019-02-01,gen,class 2,b,,Anil Rao,9810000002,\n';
    const dry = await A.admin.post('/api/v1/students/import', { format: 'csv', content, dryRun: true });
    expect(dry.body.data).toMatchObject({ rows: 2, valid: 2, errorCount: 0, imported: 0 });
    expect(await A.tenant.models.Student.countDocuments()).toBe(0);

    const res = await A.admin.post('/api/v1/students/import', { format: 'csv', content, dryRun: false });
    expect(res.body.data).toMatchObject({ imported: 2 });
    const riya = (await A.admin.get('/api/v1/students?q=Riya')).body.data[0];
    expect(riya).toMatchObject({ admissionNo: 'IMP-1', gender: 'FEMALE', dob: '2019-05-14', category: 'EWS', previousDuesPaise: 150050, guardian: { phone: '+919810000001' }, enrollment: { className: 'Class 1', sectionName: 'A', rollNo: 1 } });
    const kabir = (await A.admin.get('/api/v1/students?q=Kabir')).body.data[0];
    expect(kabir).toMatchObject({ category: 'GENERAL', enrollment: { className: 'Class 2', sectionName: 'B' } });
    expect(kabir.admissionNo).toMatch(/^ADM-2026-\d{4}$/);
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'STUDENTS_IMPORTED' })).toBe(1);
  });

  it('refuses duplicates against existing students (admission and roll numbers)', async () => {
    const content = `${CSV_HEADER}IMP-1,Dup,,F,,,Class 1,A,,G,9810000009,\nIMP-9,Roll,,F,,,Class 1,A,1,G,9810000010,\n`;
    const res = await A.admin.post('/api/v1/students/import', { format: 'csv', content, dryRun: false });
    expect(res.body.data.imported).toBe(0);
    expect(res.body.data.errors.map((e) => e.field)).toEqual(['admissionNo', 'rollNo']);
  });

  it('round-trips its own export and accepts JSON', async () => {
    const exported = await A.admin.get('/api/v1/students/export?format=json');
    const rows = JSON.parse(exported.text).map((r) => ({ ...r, admissionNo: `${r.admissionNo}-COPY`, rollNo: '' }));
    const res = await A.admin.post('/api/v1/students/import', { format: 'json', content: JSON.stringify(rows), dryRun: false });
    expect(res.body.data).toMatchObject({ imported: 2 });
    expect((await A.admin.post('/api/v1/students/import', { format: 'json', content: '{"a":1}' })).status).toBe(400);
    expect((await A.admin.post('/api/v1/students/import', { format: 'csv', content: '"broken' })).status).toBe(400);
  });

  it('rejects files with too many rows', async () => {
    const content = CSV_HEADER + Array.from({ length: 1001 }, (_, i) => `,S${i},,M,,,Class 1,A,,G,98100${String(i).padStart(5, '0')},`).join('\n');
    expect((await A.admin.post('/api/v1/students/import', { format: 'csv', content })).status).toBe(400);
  });

  it('skips an admission number given earlier in the same file when generating one', async () => {
    const content = `${CSV_HEADER}ADM-2026-0001,Explicit,,M,,,Class 1,A,,G,9810000101,\n,Generated,,F,,,Class 1,A,,G,9810000102,\n`;
    const res = await B.admin.post('/api/v1/students/import', { format: 'csv', content, dryRun: false });
    expect(res.body.data).toMatchObject({ imported: 2, admissionNos: ['ADM-2026-0001', 'ADM-2026-0002'] });
    await B.tenant.models.StudentEnrollment.deleteMany({});
    await B.tenant.models.Student.deleteMany({});
  });
});

describe('bulk add', () => {
  it('adds several students to one section', async () => {
    const res = await A.admin.post('/api/v1/students/bulk', {
      classId: A.classes['Class 3'].id,
      sectionId: A.classes['Class 3'].A,
      students: [
        { firstName: 'One', gender: 'MALE', guardianName: 'P1', guardianPhone: '9811000001', rollNo: 1 },
        { firstName: 'Two', gender: 'FEMALE', guardianName: 'P2', guardianPhone: '9811000002', rollNo: 2 },
      ],
    });
    expect(res.body.data).toMatchObject({ imported: 2 });
    expect((await A.admin.get(`/api/v1/students?sectionId=${A.classes['Class 3'].A}`)).body.data.map((s) => s.firstName)).toEqual(['One', 'Two']);
    const wrong = await A.admin.post('/api/v1/students/bulk', { classId: A.classes['Class 3'].id, sectionId: A.classes['Class 1'].A, students: [{ firstName: 'X' }] });
    expect(wrong.status).toBe(400);
  });
});

describe('export', () => {
  it('exports CSV with the import headers and filters applied', async () => {
    const res = await A.admin.get(`/api/v1/students/export?format=csv&classId=${A.classes['Class 1'].id}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/students-2026-27\.csv/);
    const rows = parseCsv(res.text);
    expect(rows[0].slice(0, 4)).toEqual(['admissionNo', 'rollNo', 'firstName', 'lastName']);
    expect(rows.slice(1).every((r) => r[8] === 'Class 1')).toBe(true);
  });

  it('exports a PDF with a Boys/Girls/Total summary', async () => {
    const res = await A.admin.getBinary('/api/v1/students/export?format=pdf');
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'STUDENTS_EXPORTED' })).toBeGreaterThanOrEqual(2);
  });

  it('is admin-only and school-scoped', async () => {
    expect((await A.teacher.get('/api/v1/students/export')).status).toBe(403);
    expect((await A.teacher.post('/api/v1/students/import', { format: 'csv', content: 'a' })).status).toBe(403);
    const fromB = await B.admin.get('/api/v1/students/export?format=json');
    expect(JSON.parse(fromB.text)).toEqual([]);
    expect((await B.admin.get('/api/v1/students/export?format=xls')).status).toBeGreaterThanOrEqual(400);
    await B.admin.post('/api/v1/students', studentInput(B.classes));
    expect((await B.admin.post('/api/v1/students/import', { format: 'csv', content: `${CSV_HEADER},X,,M,,,Class 1,A,,G,9800012345,` })).body.data.valid).toBe(1);
  });
});
