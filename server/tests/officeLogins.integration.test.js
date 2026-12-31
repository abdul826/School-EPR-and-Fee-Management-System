import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { ADMIN_PASSWORD, createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

const OWNER_PASSWORD = 'OwnerNewPass123';
const HOST_A = 'school-a.localhost';
const HOST_B = 'school-b.localhost';

let ctx;
let app;
let tenantA;
let tenantB;
let ownerA;
let ownerB;

async function activeOwner(host, email) {
  const client = new BrowserClient(app, host);
  await client.login(email, ADMIN_PASSWORD);
  const res = await client.post('/api/v1/auth/change-password', { currentPassword: ADMIN_PASSWORD, newPassword: OWNER_PASSWORD });
  expect(res.status).toBe(200);
  return client;
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  tenantA = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school);
  tenantB = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school);
  ownerA = await activeOwner(HOST_A, 'owner@school-a.test');
  ownerB = await activeOwner(HOST_B, 'owner@school-b.test');
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('access control', () => {
  it('requires authentication, a changed password and the SCHOOL_SUPER_ADMIN role', async () => {
    expect((await new BrowserClient(app, HOST_A).get('/api/v1/office-logins')).status).toBe(401);

    await createSchoolUser(ctx, tenantA, { fullName: 'Pending Owner', email: 'pending@school-a.test', role: 'SCHOOL_SUPER_ADMIN', password: 'PendingPass123', mustChangePassword: true });
    const pending = new BrowserClient(app, HOST_A);
    await pending.login('pending@school-a.test', 'PendingPass123');
    expect((await pending.get('/api/v1/office-logins')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    for (const role of ['SCHOOL_ADMIN', 'TEACHER', 'PARENT']) {
      const email = `${role.toLowerCase()}@school-a.test`;
      await createSchoolUser(ctx, tenantA, { fullName: role, email, role, password: 'RolePass12345' });
      const client = new BrowserClient(app, HOST_A);
      await client.login(email, 'RolePass12345');
      expect((await client.get('/api/v1/office-logins')).status).toBe(403);
      expect((await client.post('/api/v1/office-logins', { fullName: 'X Y', email: 'x@y.test' })).status).toBe(403);
    }
  });

  it('requires CSRF for changes', async () => {
    const res = await ownerA.post('/api/v1/office-logins', { fullName: 'No Csrf', email: 'nocsrf@school-a.test' }, { 'X-CSRF-Token': 'wrong' });
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });
});

describe('creating office logins', () => {
  it('creates a Principal login with a one-time temporary password that must be changed', async () => {
    const res = await ownerA.post('/api/v1/office-logins', { fullName: 'Principal Sharma', email: 'Principal@School-A.test', phone: '98765 43210' });
    expect(res.status).toBe(201);
    const { login, temporaryPassword } = res.body.data;
    expect(login).toMatchObject({ role: 'SCHOOL_ADMIN', email: 'principal@school-a.test', phone: '+919876543210', mustChangePassword: true, isActive: true });
    expect(temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);

    const principal = new BrowserClient(app, HOST_A);
    const signIn = await principal.login('9876543210', temporaryPassword);
    expect(signIn.status).toBe(200);
    expect(signIn.body.data.user.mustChangePassword).toBe(true);
    expect((await principal.get('/api/v1/office-logins')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const audit = await tenantA.models.AuditLog.findOne({ action: 'OFFICE_LOGIN_CREATED' }).lean();
    expect(String(audit.entityId)).toBe(login.id);
  });

  it('accepts an owner-chosen password and never returns password hashes', async () => {
    const res = await ownerA.post('/api/v1/office-logins', { fullName: 'Director Rao', email: 'director@school-a.test', password: 'DirectorPass123' });
    expect(res.status).toBe(201);
    expect(res.body.data.temporaryPassword).toBeNull();
    const list = await ownerA.get('/api/v1/office-logins');
    expect(list.status).toBe(200);
    expect(list.body.data.map((u) => u.email)).toEqual(expect.arrayContaining(['owner@school-a.test', 'director@school-a.test']));
    expect(JSON.stringify(list.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect(list.body.data.every((u) => ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'].includes(u.role))).toBe(true);
  });

  it('validates input and refuses duplicate email or phone', async () => {
    const invalid = await ownerA.post('/api/v1/office-logins', { fullName: 'A', email: 'not-an-email', phone: '12345', password: 'short' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(['fullName', 'email', 'phone', 'password']));
    expect((await ownerA.post('/api/v1/office-logins', { fullName: 'Dup Email', email: 'director@school-a.test' })).status).toBe(409);
    expect((await ownerA.post('/api/v1/office-logins', { fullName: 'Dup Phone', email: 'other@school-a.test', phone: '+91 9876543210' })).status).toBe(409);
  });

  it('keeps each school’s office logins separate', async () => {
    const listB = await ownerB.get('/api/v1/office-logins');
    expect(listB.body.data.map((u) => u.email)).toEqual(['owner@school-b.test']);
    // The same email can exist independently in another school.
    expect((await ownerB.post('/api/v1/office-logins', { fullName: 'Director Rao', email: 'director@school-a.test' })).status).toBe(201);
  });
});

describe('managing office logins', () => {
  let admin;
  let adminClient;

  beforeAll(async () => {
    const res = await ownerA.post('/api/v1/office-logins', { fullName: 'Vice Principal', email: 'vp@school-a.test', password: 'VicePrinc123' });
    admin = res.body.data.login;
    adminClient = new BrowserClient(app, HOST_A);
    await adminClient.login('vp@school-a.test', 'VicePrinc123');
    await adminClient.post('/api/v1/auth/change-password', { currentPassword: 'VicePrinc123', newPassword: 'VicePrinc456' });
    expect((await adminClient.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('deactivation ends sessions immediately and blocks login; reactivation restores it', async () => {
    const off = await ownerA.patch(`/api/v1/office-logins/${admin.id}`, { isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);
    expect((await adminClient.get('/api/v1/auth/me')).status).toBe(401);
    expect((await adminClient.post('/api/v1/auth/refresh')).status).toBe(401);
    expect((await new BrowserClient(app, HOST_A).login('vp@school-a.test', 'VicePrinc456')).body.error.code).toBe('INVALID_CREDENTIALS');

    expect((await ownerA.patch(`/api/v1/office-logins/${admin.id}`, { isActive: true })).body.data.isActive).toBe(true);
    adminClient = new BrowserClient(app, HOST_A);
    expect((await adminClient.login('vp@school-a.test', 'VicePrinc456')).status).toBe(200);
  });

  it('password reset unlocks the account, ends sessions and forces a change', async () => {
    await tenantA.models.User.updateOne({ _id: admin.id }, { $set: { lockedUntil: new Date(Date.now() + 60_000) } });
    const res = await ownerA.post(`/api/v1/office-logins/${admin.id}/reset-password`, {});
    expect(res.status).toBe(200);
    const { temporaryPassword, login } = res.body.data;
    expect(login).toMatchObject({ mustChangePassword: true, locked: false });

    expect((await adminClient.get('/api/v1/auth/me')).status).toBe(401);
    expect((await new BrowserClient(app, HOST_A).login('vp@school-a.test', 'VicePrinc456')).status).toBe(401);
    const fresh = new BrowserClient(app, HOST_A);
    expect((await fresh.login('vp@school-a.test', temporaryPassword)).body.data.user.mustChangePassword).toBe(true);
    expect(await tenantA.models.AuditLog.countDocuments({ action: 'OFFICE_LOGIN_PASSWORD_RESET', entityId: admin.id })).toBe(1);
  });

  it('cannot change own login, super admin logins, unknown or other-school logins', async () => {
    const self = (await ownerA.get('/api/v1/auth/me')).body.data.user.id;
    expect((await ownerA.patch(`/api/v1/office-logins/${self}`, { isActive: false })).status).toBe(403);

    const otherOwner = await createSchoolUser(ctx, tenantA, { fullName: 'Co Owner', email: 'coowner@school-a.test', role: 'SCHOOL_SUPER_ADMIN' });
    expect((await ownerA.patch(`/api/v1/office-logins/${otherOwner._id}`, { isActive: false })).status).toBe(403);

    const teacher = await createSchoolUser(ctx, tenantA, { fullName: 'Teacher', phone: '+919800000001', role: 'TEACHER' });
    expect((await ownerA.patch(`/api/v1/office-logins/${teacher._id}`, { isActive: false })).status).toBe(404);

    expect((await ownerA.patch('/api/v1/office-logins/65f0c0ffee0000000000000a', { isActive: false })).status).toBe(404);
    expect((await ownerA.post('/api/v1/office-logins/not-an-id/reset-password', {})).status).toBe(404);

    // School B's owner cannot reach School A's admin by id (different database).
    expect((await ownerB.patch(`/api/v1/office-logins/${admin.id}`, { isActive: false })).status).toBe(404);
    expect((await tenantA.models.User.findById(admin.id).lean()).isActive).toBe(true);
  });
});
