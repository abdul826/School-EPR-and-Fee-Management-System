import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { onboardSchool } from '../src/services/onboarding.service.js';
import { createPlatformAdmin } from '../src/modules/platform/platformAuth.service.js';
import { createTestContext, schoolInput } from './helpers/testContext.js';
import { BrowserClient, createSchoolUser } from './helpers/http.js';

/**
 * Authorization matrix (Phases 2-4): every protected endpoint × every caller type.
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
  expect((await callers.SCHOOL_SUPER_ADMIN.post('/api/v1/academic-years', { startYear: 2026 })).status).toBe(201);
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

const NO_ID = '0123456789abcdef01234567';
const STAFF = ['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN'];
/** Unauthenticated → 401, password change pending / foreign school / wrong role → 403, allowed roles → `status`. */
const only = (allowed, status) =>
  Object.fromEntries(ALL.map((r) => [r, r === 'ANONYMOUS' || r === 'PLATFORM_TOKEN' ? 401 : allowed.includes(r) ? (typeof status === 'object' ? status[r] : status) : 403]));

/** Phase 3 (students & masters), roles per 05_ROLES_AND_PERMISSIONS.md. Teachers only read/report students of their own sections. */
const phase3 = [
  ['GET /academic-years', (c) => c.get('/api/v1/academic-years'), only(STAFF, 200)],
  ['POST /classes (invalid body)', (c) => c.post('/api/v1/classes', {}), only(STAFF, 400)],
  ['PUT /settings/academic (invalid body)', (c) => c.put('/api/v1/settings/academic', { finalClassId: 'x' }), only(['SCHOOL_SUPER_ADMIN'], 400)],
  ['GET /staff', (c) => c.get('/api/v1/staff'), only(STAFF, 200)],
  ['POST /staff/:id/access', (c) => c.post(`/api/v1/staff/${NO_ID}/access`, {}), only(STAFF, 404)],
  ['GET /transport/buses', (c) => c.get('/api/v1/transport/buses'), only(STAFF, 200)],
  ['GET /students', (c) => c.get('/api/v1/students'), only([...STAFF, 'TEACHER'], 200)],
  ['GET /students/:id', (c) => c.get(`/api/v1/students/${NO_ID}`), only([...STAFF, 'TEACHER'], 404)],
  ['POST /students (invalid body)', (c) => c.post('/api/v1/students', {}), only(STAFF, 400)],
  ['GET /students/export', (c) => c.get('/api/v1/students/export?format=json'), only(STAFF, 200)],
  ['POST /students/import (invalid body)', (c) => c.post('/api/v1/students/import', {}), only(STAFF, 400)],
  ['PATCH /students/:id/enrollment', (c) => c.patch(`/api/v1/students/${NO_ID}/enrollment`, {}), only(STAFF, 404)],
  ['POST /students/:id/leave', (c) => c.post(`/api/v1/students/${NO_ID}/leave`, {}), only(STAFF, 400)],
  ['DELETE /students/:id', (c) => c.delete(`/api/v1/students/${NO_ID}`, {}), only(STAFF, 400)],
  ['POST /students/:id/report', (c) => c.post(`/api/v1/students/${NO_ID}/report`, {}), only([...STAFF, 'TEACHER'], 400)],
  ['POST /students/:id/report/resolve', (c) => c.post(`/api/v1/students/${NO_ID}/report/resolve`, {}), only(STAFF, 400)],
  ['POST /access/students/bulk (invalid body)', (c) => c.post('/api/v1/access/students/bulk', {}), only(STAFF, 400)],
  ['GET /promotions', (c) => c.get('/api/v1/promotions'), only(STAFF, 200)],
  ['POST /promotions/:id/undo', (c) => c.post(`/api/v1/promotions/${NO_ID}/undo`, {}), only(STAFF, 400)],
  ['GET /certificates/:id', (c) => c.get(`/api/v1/certificates/${NO_ID}`), only(STAFF, 404)],
  ['GET /recycle-bin/students', (c) => c.get('/api/v1/recycle-bin/students'), only(['SCHOOL_SUPER_ADMIN'], 200)],
  ['POST /recycle-bin/students/:id/restore', (c) => c.post(`/api/v1/recycle-bin/students/${NO_ID}/restore`, {}), only(['SCHOOL_SUPER_ADMIN'], 404)],
];

describe('Phase 3 authorization matrix (School A host)', () => {
  for (const [label, call, expected] of phase3) {
    it(label, async () => {
      const actual = {};
      for (const caller of ALL) actual[caller] = (await call(callers[caller])).status;
      expect(actual).toEqual(expected);
    });
  }
});

/** Phase 4 (fee engine): School Super Admin and School Admin only; everything else is refused before any money logic runs. */
const phase4 = [
  ['GET /fees/heads', (c) => c.get('/api/v1/fees/heads'), only(STAFF, 200)],
  ['POST /fees/heads (invalid body)', (c) => c.post('/api/v1/fees/heads', {}), only(STAFF, 400)],
  ['PATCH /fees/heads/:id', (c) => c.patch(`/api/v1/fees/heads/${NO_ID}`, { name: 'X' }), only(STAFF, 404)],
  ['GET /fees/policies', (c) => c.get('/api/v1/fees/policies'), only(STAFF, 200)],
  ['PUT /fees/policies (invalid body)', (c) => c.put('/api/v1/fees/policies', {}), only(STAFF, 400)],
  ['GET /fees/structures', (c) => c.get('/api/v1/fees/structures'), only(STAFF, 200)],
  ['PUT /fees/structures (invalid body)', (c) => c.put('/api/v1/fees/structures', {}), only(STAFF, 400)],
  ['POST /fees/structures/bulk (invalid body)', (c) => c.post('/api/v1/fees/structures/bulk', {}), only(STAFF, 400)],
  ['DELETE /fees/structures/:id', (c) => c.delete(`/api/v1/fees/structures/${NO_ID}`), only(STAFF, 404)],
  ['POST /fees/transport/bulk-update (invalid body)', (c) => c.post('/api/v1/fees/transport/bulk-update', {}), only(STAFF, 400)],
  ['POST /fees/generate (invalid body)', (c) => c.post('/api/v1/fees/generate', {}), only(STAFF, 400)],
  ['POST /fees/generate/student (invalid body)', (c) => c.post('/api/v1/fees/generate/student', {}), only(STAFF, 400)],
  ['POST /fees/generate/:id/undo', (c) => c.post(`/api/v1/fees/generate/${NO_ID}/undo`, {}), only(STAFF, 400)],
  ['GET /fees/batches', (c) => c.get('/api/v1/fees/batches'), only(STAFF, 200)],
  ['GET /fees/invoices', (c) => c.get('/api/v1/fees/invoices'), only(STAFF, 200)],
  ['GET /fees/invoices/:id', (c) => c.get(`/api/v1/fees/invoices/${NO_ID}`), only(STAFF, 404)],
  ['POST /fees/invoices/:id/concessions (invalid body)', (c) => c.post(`/api/v1/fees/invoices/${NO_ID}/concessions`, {}), only(STAFF, 400)],
  ['POST /fees/invoices/:id/cancel (invalid body)', (c) => c.post(`/api/v1/fees/invoices/${NO_ID}/cancel`, {}), only(STAFF, 400)],
  ['POST /fees/concessions/:id/revoke (invalid body)', (c) => c.post(`/api/v1/fees/concessions/${NO_ID}/revoke`, {}), only(STAFF, 400)],
  ['POST /fees/extra-charges (invalid body)', (c) => c.post('/api/v1/fees/extra-charges', {}), only(STAFF, 400)],
  ['GET /fees/students/:id/ledger', (c) => c.get(`/api/v1/fees/students/${NO_ID}/ledger`), only(STAFF, 404)],
];

describe('Phase 4 authorization matrix (School A host)', () => {
  for (const [label, call, expected] of phase4) {
    it(label, async () => {
      const actual = {};
      for (const caller of ALL) actual[caller] = (await call(callers[caller])).status;
      expect(actual).toEqual(expected);
    });
  }
});

/** Phase 5 (payments, receipts, reports): School Super Admin and School Admin only, except the public receipt check behind the QR code. */
const phase5 = [
  ['POST /payments/collect (no Idempotency-Key)', (c) => c.post('/api/v1/payments/collect', {}), only(STAFF, 400)],
  ['POST /payments/collect (invalid body)', (c) => c.post('/api/v1/payments/collect', {}, { 'Idempotency-Key': 'matrix-key-0001' }), only(STAFF, 400)],
  ['GET /payments/upi-qr (invalid query)', (c) => c.get('/api/v1/payments/upi-qr'), only(STAFF, 400)],
  ['GET /payments/settings', (c) => c.get('/api/v1/payments/settings'), only(STAFF, 200)],
  ['PUT /payments/settings (invalid body)', (c) => c.put('/api/v1/payments/settings', { upiVpa: 'not a upi id' }), only(STAFF, 400)],
  ['GET /payments/student/:id', (c) => c.get(`/api/v1/payments/student/${NO_ID}`), only(STAFF, 404)],
  ['GET /payments/student/:id/credit-ledger', (c) => c.get(`/api/v1/payments/student/${NO_ID}/credit-ledger`), only(STAFF, 404)],
  ['GET /payments/:id', (c) => c.get(`/api/v1/payments/${NO_ID}`), only(STAFF, 404)],
  ['POST /payments/:id/void (no reason)', (c) => c.post(`/api/v1/payments/${NO_ID}/void`, {}), only(STAFF, 400)],
  ['POST /payments/:id/cheque/clear', (c) => c.post(`/api/v1/payments/${NO_ID}/cheque/clear`, {}), only(STAFF, 404)],
  ['POST /payments/:id/cheque/bounce (no reason)', (c) => c.post(`/api/v1/payments/${NO_ID}/cheque/bounce`, {}), only(STAFF, 400)],
  ['GET /receipts/:id', (c) => c.get(`/api/v1/receipts/${NO_ID}`), only(STAFF, 404)],
  ['GET /receipts/:id/pdf', (c) => c.get(`/api/v1/receipts/${NO_ID}/pdf`), only(STAFF, 404)],
  ['GET /reports/payments', (c) => c.get('/api/v1/reports/payments'), only(STAFF, 200)],
  ['GET /reports/payments/pdf', (c) => c.get('/api/v1/reports/payments/pdf'), only(STAFF, 200)],
  ['GET /reports/defaulters', (c) => c.get('/api/v1/reports/defaulters'), only(STAFF, 200)],
  ['GET /reports/defaulters/pdf', (c) => c.get('/api/v1/reports/defaulters/pdf'), only(STAFF, 200)],
  ['GET /reports/items-sold', (c) => c.get('/api/v1/reports/items-sold'), only(STAFF, 200)],
  ['GET /reports/concessions', (c) => c.get('/api/v1/reports/concessions'), only(STAFF, 200)],
  // Public on purpose: a forged or unknown code is always "not found", whoever asks.
  ['GET /public/receipts/verify/:token (forged)', (c) => c.get('/api/v1/public/receipts/verify/forged.token'), Object.fromEntries(ALL.map((r) => [r, 404]))],
];

describe('Phase 5 authorization matrix (School A host)', () => {
  for (const [label, call, expected] of phase5) {
    it(label, async () => {
      const actual = {};
      for (const caller of ALL) actual[caller] = (await call(callers[caller])).status;
      expect(actual).toEqual(expected);
    });
  }
});

/**
 * Phase 6 (Razorpay test mode): the gateway connection and refunds are School Super Admin only, paying online and the
 * fee screens are for parents only, and the two callbacks from Razorpay are public but prove themselves.
 */
const SUPER = ['SCHOOL_SUPER_ADMIN'];
const PARENT = ['PARENT'];
const everyone = (status) => Object.fromEntries(ALL.map((r) => [r, status]));
const phase6 = [
  ['GET /integrations/razorpay', (c) => c.get('/api/v1/integrations/razorpay'), only(SUPER, 200)],
  ['PUT /integrations/razorpay (invalid body)', (c) => c.put('/api/v1/integrations/razorpay', {}), only(SUPER, 400)],
  ['DELETE /integrations/razorpay (nothing connected)', (c) => c.delete('/api/v1/integrations/razorpay'), only(SUPER, 404)],
  ['PUT /integrations/razorpay/online (invalid body)', (c) => c.put('/api/v1/integrations/razorpay/online', {}), only(SUPER, 400)],
  ['GET /integrations/razorpay/connect (OAuth not configured)', (c) => c.get('/api/v1/integrations/razorpay/connect'), only(SUPER, 409)],
  ['POST /integrations/razorpay/reconcile', (c) => c.post('/api/v1/integrations/razorpay/reconcile', {}), only(SUPER, 200)],
  ['POST /payments/:id/refund (no reason)', (c) => c.post(`/api/v1/payments/${NO_ID}/refund`, {}), only(SUPER, 400)],
  ['POST /payments/online/orders (invalid body)', (c) => c.post('/api/v1/payments/online/orders', {}), only(PARENT, 400)],
  ['POST /payments/online/verify (invalid body)', (c) => c.post('/api/v1/payments/online/verify', {}), only(PARENT, 400)],
  ['GET /payments/online/intents/:id', (c) => c.get(`/api/v1/payments/online/intents/${NO_ID}`), only(PARENT, 404)],
  ['GET /portal/online', (c) => c.get('/api/v1/portal/online'), only(PARENT, 200)],
  ['GET /portal/children', (c) => c.get('/api/v1/portal/children'), only(PARENT, 200)],
  ['GET /portal/children/:id/fees', (c) => c.get(`/api/v1/portal/children/${NO_ID}/fees`), only(PARENT, 404)],
  ['GET /portal/children/:id/payments', (c) => c.get(`/api/v1/portal/children/${NO_ID}/payments`), only(PARENT, 404)],
  ['GET /portal/receipts/:id/pdf', (c) => c.get(`/api/v1/portal/receipts/${NO_ID}/pdf`), only(PARENT, 404)],
  ['GET /reports/online-payments', (c) => c.get('/api/v1/reports/online-payments'), only(STAFF, 200)],
  // Public on purpose: nothing is trusted until the signature / state proves itself.
  ['POST /webhooks/razorpay (not a webhook)', (c) => c.post('/api/v1/webhooks/razorpay', { hello: 'world' }), everyone(400)],
  ['POST /webhooks/razorpay (unknown account)', (c) => c.post('/api/v1/webhooks/razorpay', { account_id: 'acc_Nobody00001', event: 'payment.captured' }), everyone(400)],
  ['GET /integrations/razorpay/callback (bad state)', (c) => c.get('/api/v1/integrations/razorpay/callback?code=abc&state=forged'), everyone(400)],
];

describe('Phase 6 authorization matrix (School A host)', () => {
  for (const [label, call, expected] of phase6) {
    it(label, async () => {
      const actual = {};
      for (const caller of ALL) actual[caller] = (await call(callers[caller])).status;
      expect(actual).toEqual(expected);
    });
  }
});

/**
 * Phase 7 (academics): the office and teachers where the teacher scope is then enforced by the service, the office only
 * for set-up and publishing, parents and students only for the read-only portal, and only the teacher for the overview.
 */
const TEACHING = [...STAFF, 'TEACHER'];
const LEARNER = ['PARENT', 'STUDENT'];
const phase7 = [
  ['GET /holidays', (c) => c.get('/api/v1/holidays'), only(TEACHING, 200)],
  ['POST /holidays (invalid body)', (c) => c.post('/api/v1/holidays', {}), only(STAFF, 400)],
  ['DELETE /holidays/:id', (c) => c.delete(`/api/v1/holidays/${NO_ID}`), only(STAFF, 404)],
  ['GET /attendance/students (no section)', (c) => c.get('/api/v1/attendance/students'), only(TEACHING, 400)],
  ['PUT /attendance/students (invalid body)', (c) => c.put('/api/v1/attendance/students', {}), only(TEACHING, 400)],
  ['GET /attendance/register (no section)', (c) => c.get('/api/v1/attendance/register'), only(TEACHING, 400)],
  ['GET /attendance/register/pdf (no section)', (c) => c.get('/api/v1/attendance/register/pdf'), only(TEACHING, 400)],
  ['GET /attendance/staff', (c) => c.get('/api/v1/attendance/staff'), only(STAFF, 200)],
  ['PUT /attendance/staff (invalid body)', (c) => c.put('/api/v1/attendance/staff', {}), only(STAFF, 400)],
  ['GET /settings/grading', (c) => c.get('/api/v1/settings/grading'), only(STAFF, 200)],
  ['PUT /settings/grading (invalid body)', (c) => c.put('/api/v1/settings/grading', {}), only(SUPER, 400)],
  ['GET /exams', (c) => c.get('/api/v1/exams'), only(TEACHING, 200)],
  ['POST /exams (invalid body)', (c) => c.post('/api/v1/exams', {}), only(STAFF, 400)],
  ['GET /exams/:id', (c) => c.get(`/api/v1/exams/${NO_ID}`), only(TEACHING, 404)],
  ['PATCH /exams/:id', (c) => c.patch(`/api/v1/exams/${NO_ID}`, {}), only(STAFF, 404)],
  ['DELETE /exams/:id', (c) => c.delete(`/api/v1/exams/${NO_ID}`), only(STAFF, 404)],
  ['GET /exams/:id/marks (no section)', (c) => c.get(`/api/v1/exams/${NO_ID}/marks`), only(TEACHING, 400)],
  ['PUT /exams/:id/marks (invalid body)', (c) => c.put(`/api/v1/exams/${NO_ID}/marks`, {}), only(TEACHING, 400)],
  ['GET /exams/:id/results', (c) => c.get(`/api/v1/exams/${NO_ID}/results`), only(TEACHING, 404)],
  ['POST /exams/:id/publish', (c) => c.post(`/api/v1/exams/${NO_ID}/publish`, {}), only(STAFF, 404)],
  ['POST /exams/:id/unpublish (no reason)', (c) => c.post(`/api/v1/exams/${NO_ID}/unpublish`, {}), only(STAFF, 400)],
  ['GET /exams/:id/print-list', (c) => c.get(`/api/v1/exams/${NO_ID}/print-list`), only(STAFF, 404)],
  ['GET /exams/:id/report-cards/pdf', (c) => c.get(`/api/v1/exams/${NO_ID}/report-cards/pdf`), only(STAFF, 404)],
  ['GET /exams/:id/admit-cards/pdf', (c) => c.get(`/api/v1/exams/${NO_ID}/admit-cards/pdf`), only(STAFF, 404)],
  ['GET /timetable/section/:id', (c) => c.get(`/api/v1/timetable/section/${NO_ID}`), only(TEACHING, 404)],
  ['GET /timetable/teacher/:id', (c) => c.get(`/api/v1/timetable/teacher/${NO_ID}`), only(TEACHING, 404)],
  ['PUT /timetable/slots (invalid body)', (c) => c.put('/api/v1/timetable/slots', {}), only(STAFF, 400)],
  ['DELETE /timetable/slots (no query)', (c) => c.delete('/api/v1/timetable/slots'), only(STAFF, 400)],
  ['GET /substitutions (no date)', (c) => c.get('/api/v1/substitutions'), only(STAFF, 400)],
  ['POST /substitutions (invalid body)', (c) => c.post('/api/v1/substitutions', {}), only(STAFF, 400)],
  ['DELETE /substitutions/:id', (c) => c.delete(`/api/v1/substitutions/${NO_ID}`), only(STAFF, 404)],
  ['GET /homework (no section)', (c) => c.get('/api/v1/homework'), only(TEACHING, 400)],
  ['POST /homework (invalid body)', (c) => c.post('/api/v1/homework', {}), only(TEACHING, 400)],
  ['DELETE /homework/:id', (c) => c.delete(`/api/v1/homework/${NO_ID}`), only(TEACHING, 404)],
  ['GET /conduct (no section)', (c) => c.get('/api/v1/conduct'), only(TEACHING, 400)],
  ['PUT /conduct (invalid body)', (c) => c.put('/api/v1/conduct', {}), only(TEACHING, 400)],
  ['GET /portal/academics/children', (c) => c.get('/api/v1/portal/academics/children'), only(LEARNER, 200)],
  ...['attendance', 'homework', 'conduct', 'results', 'exam-schedule', 'timetable', 'report-cards/pdf'].map((k) => [`GET /portal/academics/children/:id/${k}`, (c) => c.get(`/api/v1/portal/academics/children/${NO_ID}/${k}`), only(LEARNER, 404)]),
  ['GET /portal/teacher/overview', (c) => c.get('/api/v1/portal/teacher/overview'), only(['TEACHER'], 404)],
];

describe('Phase 7 authorization matrix (School A host)', () => {
  for (const [label, call, expected] of phase7) {
    it(label, async () => {
      const actual = {};
      for (const caller of ALL) actual[caller] = (await call(callers[caller])).status;
      expect(actual).toEqual(expected);
    });
  }
});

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
