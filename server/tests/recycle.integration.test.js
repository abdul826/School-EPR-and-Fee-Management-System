import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool, studentInput } from './helpers/school.js';

let ctx;
let app;
let A;
let B;
let ravi;
let zara;

beforeAll(async () => {
  ctx = await createTestContext();
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
  ravi = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Ravi', admissionNo: 'R-100' }))).body.data;
  zara = (await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Zara', classId: A.classes['Class 2'].id, sectionId: A.classes['Class 2'].A }))).body.data;
});

afterAll(async () => {
  await ctx?.cleanup();
});

describe('recycle bin', () => {
  it('moves a student to the recycle bin with a reason and hides them everywhere', async () => {
    expect((await A.admin.delete(`/api/v1/students/${ravi.id}`, {})).status).toBe(400);
    expect((await A.admin.delete(`/api/v1/students/${ravi.id}`, { reason: 'Duplicate entry' })).body.data.deleted).toBe(true);
    expect((await A.admin.get('/api/v1/students?status=ALL')).body.data.map((s) => s.firstName)).toEqual(['Zara']);
    expect((await A.admin.get(`/api/v1/students/${ravi.id}`)).status).toBe(404);
    expect((await A.admin.delete(`/api/v1/students/${ravi.id}`, { reason: 'again' })).status).toBe(404);
  });

  it('lets only the School Super Admin see and restore deleted students', async () => {
    expect((await A.admin.get('/api/v1/recycle-bin/students')).status).toBe(403);
    const bin = await A.superAdmin.get('/api/v1/recycle-bin/students');
    expect(bin.body.data).toEqual([expect.objectContaining({ id: ravi.id, admissionNo: 'R-100', deleteReason: 'Duplicate entry', deletedBy: 'Admin', admissionNoInUse: false })]);
  });

  it('asks for a new admission number when the old one was reused meanwhile', async () => {
    await A.admin.post('/api/v1/students', studentInput(A.classes, { firstName: 'Newcomer', admissionNo: 'r-100' }));
    expect((await A.superAdmin.get('/api/v1/recycle-bin/students')).body.data[0].admissionNoInUse).toBe(true);
    const clash = await A.superAdmin.post(`/api/v1/recycle-bin/students/${ravi.id}/restore`, {});
    expect(clash.body.error.code).toBe('ADMISSION_NO_CONFLICT');
    expect((await A.superAdmin.post(`/api/v1/recycle-bin/students/${ravi.id}/restore`, { admissionNo: 'R-100' })).body.error.code).toBe('ADMISSION_NO_CONFLICT');

    const res = await A.superAdmin.post(`/api/v1/recycle-bin/students/${ravi.id}/restore`, { admissionNo: 'R-100A' });
    expect(res.body.data).toEqual({ id: ravi.id, admissionNo: 'R-100A' });
    const back = (await A.admin.get(`/api/v1/students/${ravi.id}`)).body.data;
    expect(back).toMatchObject({ admissionNo: 'R-100A', enrollment: { className: 'Class 1', status: 'ENROLLED' } });
    expect((await A.superAdmin.get('/api/v1/recycle-bin/students')).body.data).toEqual([]);
    const log = await A.tenant.models.AuditLog.findOne({ action: 'STUDENT_RESTORED' }).lean();
    expect(log.metadata).toEqual({ admissionNo: 'R-100A', previousAdmissionNo: 'R-100' });
  });
});

describe('report to office', () => {
  it('lets a class teacher report a student of their own section only', async () => {
    expect((await A.teacher.post(`/api/v1/students/${zara.id}/report`, { reason: 'Not in my class' })).status).toBe(404);
    expect((await A.teacher.post(`/api/v1/students/${ravi.id}/report`, { reason: '' })).status).toBe(400);
    const res = await A.teacher.post(`/api/v1/students/${ravi.id}/report`, { reason: 'Absent for a week without notice' });
    expect(res.body.data).toEqual({ isFlagged: true, reason: 'Absent for a week without notice' });
    expect((await A.teacher.post(`/api/v1/students/${ravi.id}/report`, { reason: 'Again please' })).status).toBe(409);
    expect((await A.admin.get('/api/v1/students?reported=true')).body.data.map((s) => s.firstName)).toEqual(['Ravi']);
    expect((await A.admin.get(`/api/v1/students/${ravi.id}`)).body.data.teacherReport).toMatchObject({ isFlagged: true, reason: 'Absent for a week without notice' });
  });

  it('lets admins resolve the report; teachers cannot', async () => {
    expect((await A.teacher.post(`/api/v1/students/${ravi.id}/report/resolve`, { note: 'Called parents' })).status).toBe(403);
    expect((await A.admin.post(`/api/v1/students/${ravi.id}/report/resolve`, { note: 'Called parents, medical leave' })).body.data.isFlagged).toBe(false);
    expect((await A.admin.post(`/api/v1/students/${ravi.id}/report/resolve`, { note: 'twice' })).status).toBe(409);
    expect((await A.admin.get('/api/v1/students?reported=true')).body.data).toEqual([]);
    const actions = await A.tenant.models.AuditLog.distinct('action');
    expect(actions).toEqual(expect.arrayContaining(['STUDENT_DELETED', 'STUDENT_RESTORED', 'STUDENT_REPORTED', 'STUDENT_REPORT_RESOLVED']));
  });
});

describe('isolation', () => {
  it("cannot delete, restore or report another school's students", async () => {
    expect((await B.admin.delete(`/api/v1/students/${zara.id}`, { reason: 'Cross school' })).status).toBe(404);
    expect((await B.superAdmin.post(`/api/v1/recycle-bin/students/${zara.id}/restore`, {})).status).toBe(404);
    expect((await B.teacher.post(`/api/v1/students/${zara.id}/report`, { reason: 'Cross school' })).status).toBe(404);
    expect((await B.superAdmin.get('/api/v1/recycle-bin/students')).body.data).toEqual([]);
  });
});
