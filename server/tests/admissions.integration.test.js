import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { ADMIN_PASSWORD, createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

const HOST_A = 'school-a.localhost';
const HOST_B = 'school-b.localhost';

let ctx;
let app;
let tenantA;
let tenantB;
let ownerA;
let ownerB;

const application = (overrides = {}) => ({
  studentName: 'Aarav Kumar',
  dateOfBirth: '2019-05-14',
  gender: 'MALE',
  classApplied: 'Class 1',
  parentName: 'Rakesh Kumar',
  phone: '98765 12345',
  email: 'Rakesh@Example.test',
  address: '12 MG Road',
  message: 'Interested in transport too',
  ...overrides,
});

const brandingPayload = (overrides = {}) => ({
  branding: {
    name: 'Alpha Public School',
    shortCode: 'aps',
    tagline: 'Learning with care',
    primaryColor: '#0F766E',
    phone: '9800011111',
    email: 'Office@Alpha.test',
    address: 'Sector 5, Jaipur',
    admissionsOpen: true,
    highlights: ['Nursery – Class 10', 'English Medium'],
    leadership: [{ role: 'Principal', name: 'Mrs. Mehta', bio: '20 years in education' }],
    ...overrides.branding,
  },
  publicSite: {
    aboutTitle: 'A place to learn, grow and belong',
    aboutText: 'Founded in 1998.',
    whyUsTitle: 'Everything a child needs to thrive',
    whyUs: [{ title: 'Smart classrooms', text: 'Projectors in every room' }],
    feesNote: 'Fee details are available at the school office.',
    ...overrides.publicSite,
  },
});

async function activeOwner(host, email) {
  const client = new BrowserClient(app, host);
  await client.login(email, ADMIN_PASSWORD);
  await client.post('/api/v1/auth/change-password', { currentPassword: ADMIN_PASSWORD, newPassword: 'OwnerNewPass123' });
  return client;
}

async function clearAdmissionLimits() {
  const keys = await ctx.redis.keys(`${ctx.config.redis.keyPrefix}:t:*:rl:admission:*`);
  if (keys.length) await ctx.redis.del(...keys);
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  tenantA = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school);
  tenantB = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school);
  ownerA = await activeOwner(HOST_A, 'owner@school-a.test');
  ownerB = await activeOwner(HOST_B, 'owner@school-b.test');
});

beforeEach(clearAdmissionLimits);

afterAll(async () => {
  await ctx?.cleanup();
});

describe('branding & public-site settings', () => {
  it('lets the School Super Admin update branding and audits the changed fields', async () => {
    const res = await ownerA.put('/api/v1/settings/branding', brandingPayload());
    expect(res.status).toBe(200);
    expect(res.body.data.branding).toMatchObject({ shortCode: 'APS', phone: '+919800011111', email: 'office@alpha.test', admissionsOpen: true });

    const audit = await tenantA.models.AuditLog.findOne({ action: 'SETTINGS_BRANDING_UPDATED' }).lean();
    expect(audit.metadata.changed).toEqual(expect.arrayContaining(['branding.shortCode', 'branding.admissionsOpen', 'publicSite.aboutText']));
    expect(audit.metadata.changed).not.toContain('branding.name');

    const context = await new BrowserClient(app, HOST_A).get('/api/v1/tenant/context');
    expect(context.body.data.branding.primaryColor).toBe('#0F766E');
  });

  it('validates settings input', async () => {
    const bad = await ownerA.put(
      '/api/v1/settings/branding',
      brandingPayload({ branding: { primaryColor: 'red', logoUrl: 'http://insecure.test/logo.png', highlights: Array(9).fill('x'), phone: '123' } })
    );
    expect(bad.status).toBe(400);
    const paths = bad.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['branding.primaryColor', 'branding.logoUrl', 'branding.highlights', 'branding.phone']));
  });

  it('lets a School Admin read but not change settings; other roles get 403', async () => {
    await createSchoolUser(ctx, tenantA, { fullName: 'Principal', email: 'principal@school-a.test', role: 'SCHOOL_ADMIN', password: 'Principal123' });
    const principal = new BrowserClient(app, HOST_A);
    await principal.login('principal@school-a.test', 'Principal123');
    expect((await principal.get('/api/v1/settings/branding')).status).toBe(200);
    expect((await principal.put('/api/v1/settings/branding', brandingPayload())).status).toBe(403);

    await createSchoolUser(ctx, tenantA, { fullName: 'Teacher', phone: '+919800022222', role: 'TEACHER' });
    const teacher = new BrowserClient(app, HOST_A);
    await teacher.login('9800022222', 'Teacher12345');
    expect((await teacher.get('/api/v1/settings/branding')).status).toBe(403);
  });
});

describe('public website', () => {
  it('serves school info anonymously without internal fields', async () => {
    const res = await new BrowserClient(app, HOST_A).get('/api/v1/public/school-info');
    expect(res.status).toBe(200);
    expect(res.body.data.branding.name).toBe('Alpha Public School');
    expect(res.body.data.publicSite.whyUs).toEqual([{ title: 'Smart classrooms', text: 'Projectors in every room' }]);
    expect(JSON.stringify(res.body)).not.toMatch(/dbName|erp_t_|_id|singletonKey/);
  });

  it('refuses applications while admissions are closed', async () => {
    const res = await new BrowserClient(app, HOST_B).post('/api/v1/public/admissions', application());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ADMISSIONS_CLOSED');
  });

  it('accepts an application without login or CSRF and numbers it per school', async () => {
    const first = await new BrowserClient(app, HOST_A).post('/api/v1/public/admissions', application());
    expect(first.status).toBe(201);
    const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date());
    expect(first.body.data.applicationNo).toBe(`APP-${year}-00001`);
    const second = await new BrowserClient(app, HOST_A).post('/api/v1/public/admissions', application({ studentName: 'Diya Sharma', phone: '9000000001' }));
    expect(second.body.data.applicationNo).toBe(`APP-${year}-00002`);

    const stored = await tenantA.models.AdmissionApplication.findOne({ applicationNo: `APP-${year}-00001` }).lean();
    expect(stored).toMatchObject({ phone: '+919876512345', email: 'rakesh@example.test', status: 'NEW' });
    expect(stored.ipHash).toMatch(/^[a-f0-9]{32}$/);

    await ownerB.put('/api/v1/settings/branding', brandingPayload({ branding: { name: 'Beta Convent School' } }));
    const other = await new BrowserClient(app, HOST_B).post('/api/v1/public/admissions', application());
    expect(other.body.data.applicationNo).toBe(`APP-${year}-00001`);
  });

  it('validates applications', async () => {
    const res = await new BrowserClient(app, HOST_A).post(
      '/api/v1/public/admissions',
      application({ studentName: '', phone: '12345', dateOfBirth: '2999-01-01', email: 'nope', gender: 'X' })
    );
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(['studentName', 'phone', 'dateOfBirth', 'email', 'gender']));
  });

  it('silently drops honeypot submissions', async () => {
    const before = await tenantA.models.AdmissionApplication.countDocuments();
    const res = await new BrowserClient(app, HOST_A).post('/api/v1/public/admissions', application({ website: 'http://spam.test' }));
    expect(res.status).toBe(201);
    expect(res.body.data.applicationNo).toBeNull();
    expect(await tenantA.models.AdmissionApplication.countDocuments()).toBe(before);
  });

  it('rate-limits submissions per IP per school', async () => {
    const client = new BrowserClient(app, HOST_A);
    for (let i = 0; i < 5; i += 1) {
      expect((await client.post('/api/v1/public/admissions', application({ phone: `90000000${10 + i}` }))).status).toBe(201);
    }
    const blocked = await client.post('/api/v1/public/admissions', application());
    expect(blocked.status).toBe(429);
    // School B has its own limit.
    expect((await new BrowserClient(app, HOST_B).post('/api/v1/public/admissions', application())).status).toBe(201);
  });
});

describe('admissions queue', () => {
  let appId;

  beforeAll(async () => {
    await clearAdmissionLimits();
    const res = await new BrowserClient(app, HOST_A).post('/api/v1/public/admissions', application({ studentName: 'Queue Kid', phone: '9123456780' }));
    const list = await ownerA.get(`/api/v1/admissions?q=${encodeURIComponent('Queue Kid')}`);
    appId = list.body.data[0].id;
    expect(list.body.data[0].applicationNo).toBe(res.body.data.applicationNo);
  });

  it('requires staff roles', async () => {
    expect((await new BrowserClient(app, HOST_A).get('/api/v1/admissions')).status).toBe(401);
    const teacher = new BrowserClient(app, HOST_A);
    await teacher.login('9800022222', 'Teacher12345');
    expect((await teacher.get('/api/v1/admissions')).status).toBe(403);
    const principal = new BrowserClient(app, HOST_A);
    await principal.login('principal@school-a.test', 'Principal123');
    expect((await principal.get('/api/v1/admissions')).status).toBe(200);
  });

  it('lists with search, status filter and per-status counts', async () => {
    const all = await ownerA.get('/api/v1/admissions?limit=2');
    expect(all.body.data).toHaveLength(2);
    expect(all.body.meta.byStatus.NEW).toBe(all.body.meta.total);
    const byPhone = await ownerA.get('/api/v1/admissions?q=91234');
    expect(byPhone.body.data.map((a) => a.studentName)).toEqual(['Queue Kid']);
    const none = await ownerA.get('/api/v1/admissions?status=APPROVED');
    expect(none.body.data).toHaveLength(0);
    expect((await ownerA.get('/api/v1/admissions?q=.*')).body.meta.total).toBe(0);
  });

  it('follows the status workflow with history and audit', async () => {
    const contacted = await ownerA.patch(`/api/v1/admissions/${appId}`, { status: 'CONTACTED', note: 'Called parent' });
    expect(contacted.status).toBe(200);
    expect(contacted.body.data.history.map((h) => h.status)).toEqual(['NEW', 'CONTACTED']);

    expect((await ownerA.patch(`/api/v1/admissions/${appId}`, { status: 'NEW' })).status).toBe(409);
    const noReason = await ownerA.patch(`/api/v1/admissions/${appId}`, { status: 'REJECTED' });
    expect(noReason.status).toBe(400);

    expect((await ownerA.patch(`/api/v1/admissions/${appId}`, { status: 'APPROVED' })).body.data.status).toBe('APPROVED');
    expect((await ownerA.patch(`/api/v1/admissions/${appId}`, { status: 'REJECTED', note: 'Too late' })).status).toBe(409);

    const audits = await tenantA.models.AuditLog.find({ action: 'ADMISSION_STATUS_CHANGED', entityId: appId }).lean();
    expect(audits.map((a) => a.metadata.to)).toEqual(['CONTACTED', 'APPROVED']);
  });

  it("never exposes one school's applications to another", async () => {
    expect((await ownerB.get(`/api/v1/admissions/${appId}`)).status).toBe(404);
    expect((await ownerB.patch(`/api/v1/admissions/${appId}`, { status: 'CONTACTED' })).status).toBe(404);
    const listB = await ownerB.get('/api/v1/admissions?limit=100');
    expect(listB.body.data.some((a) => a.id === appId || a.studentName === 'Queue Kid')).toBe(false);
    expect((await ownerA.get('/api/v1/admissions/not-an-id')).status).toBe(404);
  });
});
