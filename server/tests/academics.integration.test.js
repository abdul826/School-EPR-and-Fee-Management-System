import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { sessionFor } from '../src/modules/academics/academics.service.js';
import { createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

const HOST_A = 'school-a.localhost';
const HOST_B = 'school-b.localhost';
const PASSWORD = 'AcademicPass123';

let ctx;
let app;
let tenantA;
let superA;
let adminA;
let superB;

async function signIn(host, identifier) {
  const client = new BrowserClient(app, host);
  expect((await client.login(identifier, PASSWORD)).status).toBe(200);
  return client;
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  tenantA = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school);
  const tenantB = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school);
  await createSchoolUser(ctx, tenantA, { fullName: 'Super A', email: 'super@a.test', role: 'SCHOOL_SUPER_ADMIN', password: PASSWORD });
  await createSchoolUser(ctx, tenantA, { fullName: 'Admin A', email: 'admin@a.test', role: 'SCHOOL_ADMIN', password: PASSWORD });
  await createSchoolUser(ctx, tenantA, { fullName: 'Teacher A', phone: '+919800000201', role: 'TEACHER', password: PASSWORD });
  await createSchoolUser(ctx, tenantB, { fullName: 'Super B', email: 'super@b.test', role: 'SCHOOL_SUPER_ADMIN', password: PASSWORD });
  superA = await signIn(HOST_A, 'super@a.test');
  adminA = await signIn(HOST_A, 'admin@a.test');
  superB = await signIn(HOST_B, 'super@b.test');
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('session dates', () => {
  it('derives name and inclusive dates from the start year and month', () => {
    expect(sessionFor(2026, 4)).toEqual({ name: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' });
    expect(sessionFor(2027, 6)).toEqual({ name: '2027-28', startDate: '2027-06-01', endDate: '2028-05-31' });
    expect(sessionFor(2099, 1)).toEqual({ name: '2099-00', startDate: '2099-01-01', endDate: '2099-12-31' });
    expect(sessionFor(2027, 3).endDate).toBe('2028-02-29'); // leap year
  });
});

describe('academic years', () => {
  it('makes the first session current and keeps exactly one current session', async () => {
    const first = await adminA.post('/api/v1/academic-years', { startYear: 2026 });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ name: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true });

    const second = await adminA.post('/api/v1/academic-years', { startYear: 2027 });
    expect(second.body.data.isCurrent).toBe(false);

    const switched = await adminA.post(`/api/v1/academic-years/${second.body.data.id}/make-current`);
    expect(switched.body.data.isCurrent).toBe(true);
    const list = await adminA.get('/api/v1/academic-years');
    expect(list.body.data.map((y) => [y.name, y.isCurrent])).toEqual([['2027-28', true], ['2026-27', false]]);
    expect(await tenantA.models.AuditLog.countDocuments({ action: 'ACADEMIC_YEAR_SET_CURRENT' })).toBe(1);
  });

  it('rejects duplicates, overlaps and bad input', async () => {
    expect((await adminA.post('/api/v1/academic-years', { startYear: 2026 })).status).toBe(409);
    expect((await adminA.post('/api/v1/academic-years', { startYear: 1999 })).status).toBe(400);
    expect((await adminA.post('/api/v1/academic-years/not-an-id/make-current')).status).toBe(404);

    // Changing the start month makes the next session overlap the existing one.
    await superA.put('/api/v1/settings/academic', { sessionStartMonth: 1, finalClassId: null });
    const overlap = await adminA.post('/api/v1/academic-years', { startYear: 2027 });
    expect(overlap.status).toBe(409);
    await superA.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: null });
  });
});

describe('classes & sections', () => {
  let classes;

  it('bulk-creates classes in order with the same sections', async () => {
    const res = await adminA.post('/api/v1/classes', {
      classes: [{ name: 'Nursery' }, { name: 'LKG' }, { name: 'Class 1' }, { name: 'Class 2' }],
      sectionNames: ['A', 'B'],
    });
    expect(res.status).toBe(201);
    classes = res.body.data;
    expect(classes.map((c) => [c.name, c.order, c.sections.map((s) => s.name)])).toEqual([
      ['Nursery', 0, ['A', 'B']],
      ['LKG', 1, ['A', 'B']],
      ['Class 1', 2, ['A', 'B']],
      ['Class 2', 3, ['A', 'B']],
    ]);
  });

  it('appends later classes after existing ones and refuses duplicates (case-insensitive)', async () => {
    const res = await adminA.post('/api/v1/classes', { classes: [{ name: 'Class 3' }] });
    expect(res.body.data.at(-1)).toMatchObject({ name: 'Class 3', order: 4, sections: [] });
    expect((await adminA.post('/api/v1/classes', { classes: [{ name: '  class   1 ' }] })).status).toBe(409);
    const twice = await adminA.post('/api/v1/classes', { classes: [{ name: 'Class 9' }, { name: 'class 9' }] });
    expect(twice.status).toBe(400);
    expect(await tenantA.models.SchoolClass.countDocuments({ nameKey: 'class 9' })).toBe(0);
    classes = res.body.data;
  });

  it('adds, renames and deactivates sections with per-class uniqueness', async () => {
    const class1 = classes.find((c) => c.name === 'Class 1');
    const created = await adminA.post(`/api/v1/classes/${class1.id}/sections`, { name: 'C' });
    expect(created.status).toBe(201);
    expect((await adminA.post(`/api/v1/classes/${class1.id}/sections`, { name: 'c' })).status).toBe(409);
    // "A" exists in every class; that is fine.
    expect((await adminA.patch(`/api/v1/sections/${created.body.data.id}`, { name: 'B' })).status).toBe(409);
    const off = await adminA.patch(`/api/v1/sections/${created.body.data.id}`, { isActive: false });
    expect(off.body.data.isActive).toBe(false);
    const active = await adminA.get('/api/v1/classes');
    expect(active.body.data.find((c) => c.id === class1.id).sections.map((s) => s.name)).toEqual(['A', 'B']);
  });

  it('reorders classes only when every class is listed once', async () => {
    const ids = classes.map((c) => c.id);
    expect((await adminA.put('/api/v1/classes/order', { classIds: ids.slice(1) })).status).toBe(400);
    expect((await adminA.put('/api/v1/classes/order', { classIds: [ids[0], ...ids.slice(0, -1)] })).status).toBe(400);
    const reordered = await adminA.put('/api/v1/classes/order', { classIds: [ids[1], ids[0], ...ids.slice(2)] });
    expect(reordered.body.data.slice(0, 2).map((c) => c.name)).toEqual(['LKG', 'Nursery']);
  });

  it('protects the final class from deactivation', async () => {
    const class3 = classes.find((c) => c.name === 'Class 3');
    expect((await superA.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: class3.id })).status).toBe(200);
    expect((await adminA.patch(`/api/v1/classes/${class3.id}`, { isActive: false })).status).toBe(409);
    expect((await adminA.patch(`/api/v1/classes/${class3.id}`, { name: 'Class III' })).body.data.find((c) => c.id === class3.id).name).toBe('Class III');
    expect((await adminA.get('/api/v1/settings/academic')).body.data).toEqual({ sessionStartMonth: 4, finalClassId: class3.id, admissionNoPrefix: null });
  });
});

describe('subjects', () => {
  it('creates, edits, clears codes and enforces unique names/codes', async () => {
    const maths = await adminA.post('/api/v1/subjects', { name: 'Mathematics', code: 'math' });
    expect(maths.body.data).toMatchObject({ name: 'Mathematics', code: 'MATH', isActive: true });
    expect((await adminA.post('/api/v1/subjects', { name: 'mathematics' })).status).toBe(409);
    expect((await adminA.post('/api/v1/subjects', { name: 'Maths II', code: 'MATH' })).body.error.message).toMatch(/code/);
    expect((await adminA.post('/api/v1/subjects', { name: 'Hindi', code: 'bad code!' })).status).toBe(400);

    const cleared = await adminA.patch(`/api/v1/subjects/${maths.body.data.id}`, { code: '' });
    expect(cleared.body.data.code).toBeNull();
    expect((await adminA.post('/api/v1/subjects', { name: 'English', code: 'MATH' })).status).toBe(201);
    const off = await adminA.patch(`/api/v1/subjects/${maths.body.data.id}`, { isActive: false });
    expect(off.body.data.isActive).toBe(false);
    expect((await adminA.get('/api/v1/subjects')).body.data.map((s) => s.name)).toEqual(['English']);
    expect((await adminA.get('/api/v1/subjects?includeInactive=true')).body.data).toHaveLength(2);
    expect((await adminA.patch(`/api/v1/subjects/${maths.body.data.id}`, {})).status).toBe(400);
  });
});

describe('access control and isolation', () => {
  it('lets only school admins use masters, and only the super admin change academic settings', async () => {
    const teacher = await signIn(HOST_A, '9800000201');
    for (const path of ['/api/v1/academic-years', '/api/v1/classes', '/api/v1/subjects', '/api/v1/settings/academic']) {
      expect((await teacher.get(path)).status).toBe(403);
      expect((await new BrowserClient(app, HOST_A).get(path)).status).toBe(401);
    }
    expect((await adminA.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: null })).status).toBe(403);
    expect((await superA.put('/api/v1/settings/academic', { sessionStartMonth: 13, finalClassId: null })).status).toBe(400);
    expect((await superA.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: '65f0c0ffee0000000000000a' })).status).toBe(400);
  });

  it("keeps School A's masters invisible and untouchable from School B", async () => {
    expect((await superB.get('/api/v1/classes')).body.data).toEqual([]);
    expect((await superB.get('/api/v1/academic-years')).body.data).toEqual([]);
    const classA = (await adminA.get('/api/v1/classes')).body.data[0];
    expect((await superB.patch(`/api/v1/classes/${classA.id}`, { name: 'Hacked' })).status).toBe(404);
    expect((await superB.post(`/api/v1/classes/${classA.id}/sections`, { name: 'Z' })).status).toBe(404);
    expect((await superB.patch(`/api/v1/sections/${classA.sections[0].id}`, { isActive: false })).status).toBe(404);
    expect((await superB.put('/api/v1/settings/academic', { sessionStartMonth: 4, finalClassId: classA.id })).status).toBe(400);
  });

  it('still answers 404 for unknown school routes', async () => {
    expect((await new BrowserClient(app, HOST_A).get('/api/v1/no-such-route')).status).toBe(404);
  });

  it('audits every master change', async () => {
    const actions = await tenantA.models.AuditLog.distinct('action');
    expect(actions).toEqual(
      expect.arrayContaining(['ACADEMIC_YEAR_CREATED', 'CLASSES_CREATED', 'CLASS_UPDATED', 'CLASSES_REORDERED', 'SECTION_CREATED', 'SECTION_UPDATED', 'SUBJECT_CREATED', 'SUBJECT_UPDATED', 'SETTINGS_ACADEMIC_UPDATED'])
    );
  });
});
