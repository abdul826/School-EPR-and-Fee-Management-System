import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

const HOST_A = 'school-a.localhost';
const HOST_B = 'school-b.localhost';
const PASSWORD = 'StaffTestPass123';

let ctx;
let app;
let tenantA;
let adminA;
let superB;

async function signIn(host, identifier, password = PASSWORD) {
  const client = new BrowserClient(app, host);
  const res = await client.login(identifier, password);
  return { client, res };
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  tenantA = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school);
  const tenantB = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school);
  await createSchoolUser(ctx, tenantA, { fullName: 'Admin A', email: 'admin@a.test', role: 'SCHOOL_ADMIN', password: PASSWORD });
  await createSchoolUser(ctx, tenantB, { fullName: 'Super B', email: 'super@b.test', role: 'SCHOOL_SUPER_ADMIN', password: PASSWORD });
  adminA = (await signIn(HOST_A, 'admin@a.test')).client;
  superB = (await signIn(HOST_B, 'super@b.test')).client;
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('staff directory', () => {
  let teacher;

  it('creates teachers and staff with auto employee codes and normalised contacts', async () => {
    const t = await adminA.post('/api/v1/staff', {
      fullName: 'Ritu Sharma',
      staffType: 'TEACHING',
      designation: 'TGT Maths',
      phone: '98100 11111',
      email: 'Ritu@A.test',
      joiningDate: '2024-06-01',
      monthlySalaryPaise: 3500000,
    });
    expect(t.status).toBe(201);
    teacher = t.body.data;
    expect(teacher).toMatchObject({ employeeCode: 'EMP-0001', phone: '+919810011111', email: 'ritu@a.test', access: { hasLogin: false } });

    const driver = await adminA.post('/api/v1/staff', { fullName: 'Mohan Lal', staffType: 'NON_TEACHING', designation: 'Driver', employeeCode: 'DRV-01' });
    expect(driver.body.data.employeeCode).toBe('DRV-01');
    expect((await adminA.post('/api/v1/staff', { fullName: 'Dup', staffType: 'NON_TEACHING', employeeCode: 'drv-01' })).status).toBe(409);

    const bad = await adminA.post('/api/v1/staff', { fullName: '', staffType: 'COOK', phone: '123', monthlySalaryPaise: 10.5, joiningDate: '2024-02-30' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(['fullName', 'staffType', 'phone', 'monthlySalaryPaise', 'joiningDate']));
  });

  it('filters by type and searches; edits and clears optional fields', async () => {
    const teachers = await adminA.get('/api/v1/staff?staffType=TEACHING');
    expect(teachers.body.data.map((s) => s.fullName)).toEqual(['Ritu Sharma']);
    expect((await adminA.get('/api/v1/staff?q=driver')).body.data.map((s) => s.fullName)).toEqual(['Mohan Lal']);
    expect((await adminA.get('/api/v1/staff?q=.*')).body.data).toHaveLength(0);

    const edited = await adminA.patch(`/api/v1/staff/${teacher.id}`, { designation: 'PGT Maths', joiningDate: '' });
    expect(edited.body.data).toMatchObject({ designation: 'PGT Maths', joiningDate: null, phone: '+919810011111' });
    expect((await adminA.patch(`/api/v1/staff/${teacher.id}`, {})).status).toBe(400);
  });

  it('gives a teacher a login that must change its password, and keeps the login in sync', async () => {
    const res = await adminA.post(`/api/v1/staff/${teacher.id}/access`, {});
    expect(res.status).toBe(200);
    const temp = res.body.data.temporaryPassword;
    expect(res.body.data.staff.access).toMatchObject({ hasLogin: true, isActive: true, mustChangePassword: true });

    const { client: teacherClient, res: login } = await signIn(HOST_A, '9810011111', temp);
    expect(login.status).toBe(200);
    expect(login.body.data.user).toMatchObject({ role: 'TEACHER', mustChangePassword: true });
    const user = await tenantA.models.User.findOne({ phone: '+919810011111' }).lean();
    expect(String(user.staffId)).toBe(teacher.id);

    // Changing the mobile number moves the login too.
    await adminA.patch(`/api/v1/staff/${teacher.id}`, { phone: '9810022222' });
    expect((await signIn(HOST_A, '9810022222', temp)).res.status).toBe(200);
    expect((await signIn(HOST_A, '9810011111', temp)).res.status).toBe(401);

    // Re-issuing access ends old sessions.
    const again = await adminA.post(`/api/v1/staff/${teacher.id}/access`, { password: 'ChosenPass123' });
    expect(again.body.data.temporaryPassword).toBeNull();
    expect((await teacherClient.get('/api/v1/auth/me')).status).toBe(401);
    expect(await tenantA.models.User.countDocuments({ role: 'TEACHER' })).toBe(1);
  });

  it('refuses logins for non-teaching staff, inactive teachers or teachers without contact details', async () => {
    const driver = (await adminA.get('/api/v1/staff?q=Mohan')).body.data[0];
    expect((await adminA.post(`/api/v1/staff/${driver.id}/access`, {})).status).toBe(409);
    const noContact = (await adminA.post('/api/v1/staff', { fullName: 'No Phone', staffType: 'TEACHING' })).body.data;
    expect((await adminA.post(`/api/v1/staff/${noContact.id}/access`, {})).status).toBe(400);
    // A mobile number already used by another login is refused.
    await createSchoolUser(ctx, tenantA, { fullName: 'Parent', phone: '+919812345678', role: 'PARENT' });
    await adminA.patch(`/api/v1/staff/${noContact.id}`, { phone: '9812345678' });
    expect((await adminA.post(`/api/v1/staff/${noContact.id}/access`, {})).status).toBe(409);
    // Cannot remove the only contact of a teacher who has a login.
    const ritu = (await adminA.get('/api/v1/staff?q=Ritu')).body.data[0];
    expect((await adminA.patch(`/api/v1/staff/${ritu.id}`, { phone: '', email: '' })).status).toBe(400);
    expect((await adminA.patch(`/api/v1/staff/${ritu.id}`, { staffType: 'NON_TEACHING' })).status).toBe(409);
  });

  it('deactivating a teacher disables the login immediately; revoke works too', async () => {
    const ritu = (await adminA.get('/api/v1/staff?q=Ritu')).body.data[0];
    const { client } = await signIn(HOST_A, '9810022222', 'ChosenPass123');
    const off = await adminA.patch(`/api/v1/staff/${ritu.id}`, { isActive: false });
    expect(off.body.data).toMatchObject({ isActive: false, access: { hasLogin: true, isActive: false } });
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await adminA.get('/api/v1/staff')).body.data.some((s) => s.id === ritu.id)).toBe(false);
    expect((await adminA.get('/api/v1/staff?includeInactive=true')).body.data.some((s) => s.id === ritu.id)).toBe(true);

    await adminA.patch(`/api/v1/staff/${ritu.id}`, { isActive: true });
    await adminA.post(`/api/v1/staff/${ritu.id}/access`, { password: 'ChosenPass456' });
    const revoked = await adminA.delete(`/api/v1/staff/${ritu.id}/access`);
    expect(revoked.body.data.access.isActive).toBe(false);
    expect((await signIn(HOST_A, '9810022222', 'ChosenPass456')).res.status).toBe(401);
  });
});

describe('class teachers', () => {
  it('assigns only active teachers as class teacher', async () => {
    const classes = (await adminA.post('/api/v1/classes', { classes: [{ name: 'Class 1' }], sectionNames: ['A'] })).body.data;
    const sectionId = classes[0].sections[0].id;
    const ritu = (await adminA.get('/api/v1/staff?q=Ritu')).body.data[0];
    const driver = (await adminA.get('/api/v1/staff?q=Mohan')).body.data[0];
    expect((await adminA.patch(`/api/v1/sections/${sectionId}`, { classTeacherId: driver.id })).status).toBe(400);
    const set = await adminA.patch(`/api/v1/sections/${sectionId}`, { classTeacherId: ritu.id });
    expect(set.body.data.classTeacherId).toBe(ritu.id);
    expect((await adminA.patch(`/api/v1/sections/${sectionId}`, { classTeacherId: null })).body.data.classTeacherId).toBeNull();
  });
});

describe('access control & isolation', () => {
  it('is limited to school admins and to the own school', async () => {
    const ritu = (await adminA.get('/api/v1/staff?q=Ritu')).body.data[0];
    const parent = (await signIn(HOST_A, '9812345678', 'Teacher12345')).client;
    expect((await parent.get('/api/v1/staff')).status).toBe(403);
    expect((await new BrowserClient(app, HOST_A).get('/api/v1/staff')).status).toBe(401);
    expect((await superB.get('/api/v1/staff')).body.data).toEqual([]);
    expect((await superB.get(`/api/v1/staff/${ritu.id}`)).status).toBe(404);
    expect((await superB.post(`/api/v1/staff/${ritu.id}/access`, {})).status).toBe(404);
    expect(await tenantA.models.AuditLog.countDocuments({ action: { $in: ['STAFF_CREATED', 'TEACHER_ACCESS_GRANTED', 'TEACHER_ACCESS_RESET', 'TEACHER_ACCESS_REVOKED', 'STAFF_UPDATED'] } })).toBeGreaterThan(5);
  });
});
