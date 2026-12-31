import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
const SHARED = 'Class1Pass2026';

async function add(school, overrides) {
  return (await school.admin.post('/api/v1/students', studentInput(school.classes, overrides))).body.data;
}

async function login(school, phone, password) {
  const client = new BrowserClient(app, school.host);
  const res = await client.login(phone, password);
  return { client, res };
}

let siblingA1;
let siblingA2;
let other;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  // Two siblings (same guardian mobile) in different sections, plus another family.
  siblingA1 = await add(A, { firstName: 'Anya', guardian: { name: 'Vikram Mehta', phone: '9811100001' } });
  siblingA2 = await add(A, { firstName: 'Arjun', guardian: { name: 'Vikram Mehta', phone: '9811100001' }, classId: A.classes['Class 2'].id, sectionId: A.classes['Class 2'].A });
  other = await add(A, { firstName: 'Ira', guardian: { name: 'Neha Jain', phone: '9811100002' }, sectionId: A.classes['Class 1'].B });
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('class access with a shared password', () => {
  it('creates one parent login per guardian mobile, which must change the password first', async () => {
    const weak = await A.admin.post('/api/v1/access/students/bulk', { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A, mode: 'SHARED', password: '@class1' });
    expect(weak.status).toBe(400);

    const res = await A.admin.post('/api/v1/access/students/bulk', { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A, mode: 'SHARED', password: SHARED });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ students: 1, alreadyHadAccess: 0, parentsCreated: 1, studentsLinked: 1, credentials: [] });

    const { client, res: signIn } = await login(A, '98111 00001', SHARED);
    expect(signIn.body.data.user).toMatchObject({ role: 'PARENT', mustChangePassword: true, fullName: 'Vikram Mehta' });
    expect((await client.get('/api/v1/students')).status).toBe(403);

    const list = await A.admin.get(`/api/v1/students?sectionId=${A.classes['Class 1'].A}`);
    expect(list.body.data.every((s) => s.hasAccess)).toBe(true);
    expect((await A.admin.get('/api/v1/students?hasAccess=false')).body.data.map((s) => s.firstName)).toEqual(['Ira', 'Arjun']);
  });

  it("links a sibling in another class to the same parent without changing that parent's password", async () => {
    const res = await A.admin.post('/api/v1/access/students/bulk', { classId: A.classes['Class 2'].id, sectionId: A.classes['Class 2'].A, mode: 'INDIVIDUAL' });
    expect(res.body.data).toMatchObject({ parentsCreated: 0, studentsLinked: 1, credentials: [] });
    const parent = await A.tenant.models.User.findOne({ phone: '+919811100001' }).lean();
    expect(parent.linkedStudentIds.map(String).sort()).toEqual([siblingA1.id, siblingA2.id].sort());
    expect((await login(A, '9811100001', SHARED)).res.status).toBe(200);
    expect(await A.tenant.models.User.countDocuments({ role: 'PARENT' })).toBe(1);
  });

  it('is idempotent for students who already have access', async () => {
    const again = await A.admin.post('/api/v1/access/students/bulk', { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A, mode: 'SHARED', password: SHARED });
    expect(again.body.data).toMatchObject({ students: 1, alreadyHadAccess: 1, parentsCreated: 0, studentsLinked: 0 });
  });
});

describe('individual access', () => {
  it('generates one-time passwords per family and skips mobiles used by staff logins', async () => {
    const s1 = await add(A, { firstName: 'Kiran', guardian: { name: 'Raj', phone: '9811100005' }, classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A });
    await add(A, { firstName: 'Clash', guardian: { name: 'Teacher Dad', phone: '9800000999' }, classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A });
    const res = await A.admin.post('/api/v1/access/students/bulk', { classId: A.classes['Class 3'].id, sectionId: A.classes['Class 3'].A, mode: 'INDIVIDUAL' });
    expect(res.body.data.parentsCreated).toBe(1);
    expect(res.body.data.credentials).toEqual([expect.objectContaining({ phone: '+919811100005', students: ['Kiran Kumar'], temporaryPassword: expect.stringMatching(/^[A-Za-z0-9]{14}$/) })]);
    expect(res.body.data.skipped).toEqual([expect.objectContaining({ name: 'Clash Kumar', reason: expect.stringMatching(/staff or teacher/) })]);
    expect((await login(A, '9811100005', res.body.data.credentials[0].temporaryPassword)).res.status).toBe(200);
    expect((await A.admin.get(`/api/v1/students/${s1.id}`)).body.data.hasAccess).toBe(true);
  });

  it('gives access to one student and refuses a second grant', async () => {
    const res = await A.admin.post(`/api/v1/access/students/${other.id}`, {});
    expect(res.body.data).toMatchObject({ login: '+919811100002', linkedToExistingParent: false });
    expect(res.body.data.temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);
    expect((await A.admin.post(`/api/v1/access/students/${other.id}`, {})).status).toBe(409);
  });

  it('resets the parent password for all siblings and ends sessions', async () => {
    const { client } = await login(A, '9811100001', SHARED);
    const res = await A.admin.post(`/api/v1/access/students/${siblingA2.id}/reset-password`);
    expect(res.body.data.temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await login(A, '9811100001', res.body.data.temporaryPassword)).res.status).toBe(200);
  });
});

describe('revoking and guardian changes', () => {
  it('removes one child, and disables the login when no children remain', async () => {
    expect((await A.admin.delete(`/api/v1/access/students/${siblingA1.id}`)).body.data.parentDisabled).toBe(false);
    const parent = await A.tenant.models.User.findOne({ phone: '+919811100001' }).lean();
    expect(parent.linkedStudentIds.map(String)).toEqual([siblingA2.id]);

    const { client } = await login(A, '9811100002', (await A.admin.post(`/api/v1/access/students/${other.id}/reset-password`)).body.data.temporaryPassword);
    expect((await A.admin.delete(`/api/v1/access/students/${other.id}`)).body.data.parentDisabled).toBe(true);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await A.admin.delete(`/api/v1/access/students/${other.id}`)).status).toBe(409);
  });

  it('re-activates a disabled parent login with a new password when access is given again', async () => {
    const res = await A.admin.post(`/api/v1/access/students/${other.id}`, {});
    expect(res.body.data.temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);
    expect((await login(A, '9811100002', res.body.data.temporaryPassword)).res.status).toBe(200);
    expect(await A.tenant.models.User.countDocuments({ phone: '+919811100002' })).toBe(1);
  });

  it('unlinks the parent login when the guardian mobile changes', async () => {
    await A.admin.patch(`/api/v1/students/${other.id}`, { guardian: { phone: '9811100099' } });
    expect((await A.admin.get(`/api/v1/students/${other.id}`)).body.data.hasAccess).toBe(false);
    const parent = await A.tenant.models.User.findOne({ phone: '+919811100002' }).lean();
    expect(parent).toMatchObject({ isActive: false, linkedStudentIds: [] });
  });
});

describe('permissions and isolation', () => {
  it('is admin-only and cannot touch another school', async () => {
    expect((await A.teacher.post(`/api/v1/access/students/${other.id}`, {})).status).toBe(403);
    expect((await B.admin.post(`/api/v1/access/students/${other.id}`, {})).status).toBe(404);
    expect((await B.admin.post('/api/v1/access/students/bulk', { classId: A.classes['Class 1'].id, sectionId: A.classes['Class 1'].A, mode: 'INDIVIDUAL' })).status).toBe(400);
    // The same mobile can be a parent in two schools independently.
    await createSchoolUser(ctx, B.tenant, { fullName: 'Other School Parent', phone: '+919811100001', role: 'PARENT' });
    expect((await login(A, '9811100001', SHARED)).res.status).toBe(401);
    const actions = await A.tenant.models.AuditLog.distinct('action');
    expect(actions).toEqual(expect.arrayContaining(['CLASS_ACCESS_GRANTED', 'STUDENT_ACCESS_GRANTED', 'STUDENT_ACCESS_REVOKED', 'PARENT_PASSWORD_RESET']));
  });
});
