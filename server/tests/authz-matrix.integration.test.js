import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { createPlatformAdmin } from '../src/modules/platform/platformAuth.service.js';
import { createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

/**
 * Phase 2 authorization matrix: every protected endpoint × every caller type.
 * Expected values come from docs/implementation/05_ROLES_AND_PERMISSIONS.md.
 */
const HOST_A = 'school-a.localhost';
const HOST_B = 'school-b.localhost';
const PASSWORD = 'MatrixPass123';

let ctx;
let app;
let tenantA;
const callers = {};
let applicationId;
let schoolAdminId;

async function signedIn(host, identifier) {
  const client = new BrowserClient(app, host);
  const res = await client.login(identifier, PASSWORD);
  expect(res.status).toBe(200);
  return client;
}

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  tenantA = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-a', 'Alpha Public School'))).school);
  const tenantB = ctx.connections.getContext((await onboardSchool(ctx, schoolInput('school-b', 'Beta Convent School'))).school);

  const people = [
    ['SCHOOL_SUPER_ADMIN', { email: 'super@a.test' }],
    ['SCHOOL_ADMIN', { email: 'admin@a.test' }],
    ['TEACHER', { phone: '+919800000101' }],
    ['PARENT', { phone: '+919800000102' }],
    ['STUDENT', { phone: '+919800000103' }],
  ];
  for (const [role, fields] of people) {
    const user = await createSchoolUser(ctx, tenantA, { fullName: role, role, password: PASSWORD, ...fields });
    if (role === 'SCHOOL_ADMIN') schoolAdminId = String(user._id);
    callers[role] = await signedIn(HOST_A, fields.email ?? fields.phone.slice(3));
  }
  callers.PENDING_PASSWORD = await (async () => {
    await createSchoolUser(ctx, tenantA, { fullName: 'Pending', role: 'SCHOOL_SUPER_ADMIN', email: 'pending@a.test', password: PASSWORD, mustChangePassword: true });
    return signedIn(HOST_A, 'pending@a.test');
  })();

  // A School B super admin presenting their cookies on School A's host.
  await createSchoolUser(ctx, tenantB, { fullName: 'B Super', role: 'SCHOOL_SUPER_ADMIN', email: 'super@b.test', password: PASSWORD });
  const otherSchool = await signedIn(HOST_B, 'super@b.test');
  callers.OTHER_SCHOOL = new BrowserClient(app, HOST_A);
  callers.OTHER_SCHOOL.jar = new Map(otherSchool.jar);

  // A platform admin presenting the platform access token as a school cookie.
  await createPlatformAdmin(ctx, { fullName: 'Ops', email: 'ops@platform.test', password: PASSWORD });
  const platform = new BrowserClient(app, 'platform.localhost');
  await platform.get('/api/v1/platform/auth/csrf');
  await platform.post('/api/v1/platform/auth/login', { email: 'ops@platform.test', password: PASSWORD });
  callers.PLATFORM_TOKEN = new BrowserClient(app, HOST_A);
  callers.PLATFORM_TOKEN.setCookie('erp_at', platform.jar.get('erp_pat'));
  callers.PLATFORM_TOKEN.setCookie('erp_csrf', platform.jar.get('erp_csrf'));
  callers.PLATFORM = platform;

  callers.ANONYMOUS = new BrowserClient(app, HOST_A);
  await callers.ANONYMOUS.get('/api/v1/auth/csrf');

  // GET output (with nulls) must be accepted back by PUT unchanged apart from the edited field.
  const settings = await callers.SCHOOL_SUPER_ADMIN.get('/api/v1/settings/branding');
  const saved = await callers.SCHOOL_SUPER_ADMIN.put('/api/v1/settings/branding', {
    branding: { ...settings.body.data.branding, admissionsOpen: true },
    publicSite: settings.body.data.publicSite,
  });
  expect(saved.status).toBe(200);
  const submitted = await new BrowserClient(app, HOST_A).post('/api/v1/public/admissions', { studentName: 'Matrix Kid', classApplied: 'Class 1', parentName: 'Parent', phone: '9811100000' });
  expect(submitted.status).toBe(201);
  applicationId = String((await tenantA.models.AdmissionApplication.findOne().lean())._id);
});

afterAll(async () => {
  await ctx?.cleanup();
});

const ALL = ['ANONYMOUS', 'PENDING_PASSWORD', 'SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN', 'TEACHER', 'PARENT', 'STUDENT', 'OTHER_SCHOOL', 'PLATFORM_TOKEN'];

/** [label, request(caller) → response, expected status per caller] */
const matrix = [
  ['GET /auth/me', (c) => c.get('/api/v1/auth/me'), { ANONYMOUS: 401, PENDING_PASSWORD: 200, SCHOOL_SUPER_ADMIN: 200, SCHOOL_ADMIN: 200, TEACHER: 200, PARENT: 200, STUDENT: 200, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['GET /office-logins', (c) => c.get('/api/v1/office-logins'), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 200, SCHOOL_ADMIN: 403, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['POST /office-logins (invalid body)', (c) => c.post('/api/v1/office-logins', {}), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 400, SCHOOL_ADMIN: 403, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['PATCH /office-logins/:id (invalid body)', (c) => c.patch(`/api/v1/office-logins/${schoolAdminId}`, {}), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 400, SCHOOL_ADMIN: 403, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['GET /admissions', (c) => c.get('/api/v1/admissions'), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 200, SCHOOL_ADMIN: 200, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['GET /admissions/:id', (c) => c.get(`/api/v1/admissions/${applicationId}`), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 200, SCHOOL_ADMIN: 200, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['PATCH /admissions/:id (invalid body)', (c) => c.patch(`/api/v1/admissions/${applicationId}`, {}), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 400, SCHOOL_ADMIN: 400, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['GET /settings/branding', (c) => c.get('/api/v1/settings/branding'), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 200, SCHOOL_ADMIN: 200, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['PUT /settings/branding (invalid body)', (c) => c.put('/api/v1/settings/branding', {}), { ANONYMOUS: 401, PENDING_PASSWORD: 403, SCHOOL_SUPER_ADMIN: 400, SCHOOL_ADMIN: 403, TEACHER: 403, PARENT: 403, STUDENT: 403, OTHER_SCHOOL: 403, PLATFORM_TOKEN: 401 }],
  ['GET /public/school-info', (c) => c.get('/api/v1/public/school-info'), Object.fromEntries(ALL.map((r) => [r, 200]))],
];

describe('Phase 2 authorization matrix (School A host)', () => {
  for (const [label, call, expected] of matrix) {
    it(label, async () => {
      const actual = {};
      for (const caller of ALL) actual[caller] = (await call(callers[caller])).status;
      expect(actual).toEqual(expected);
    });
  }
});

describe('platform routes', () => {
  it('accept only platform sessions on the platform host', async () => {
    expect((await callers.PLATFORM.get('/api/v1/platform/schools')).status).toBe(200);
    for (const caller of ['SCHOOL_SUPER_ADMIN', 'ANONYMOUS']) {
      // Same cookies, platform host: school cookies are not platform credentials.
      const onPlatform = new BrowserClient(app, 'platform.localhost');
      onPlatform.jar = new Map(callers[caller].jar);
      expect((await onPlatform.get('/api/v1/platform/schools')).status).toBe(401);
      // School host: the platform API does not exist there.
      expect((await callers[caller].get('/api/v1/platform/schools')).status).toBe(404);
    }
  });
});
