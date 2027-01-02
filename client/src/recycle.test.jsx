import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { api } from '@/api/client';
import { ok, routeApi } from '@/test/apiMock';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const id = (n) => String(n).padStart(24, '0');
const year = { id: id(10), name: '2026-27', startYear: 2026, isCurrent: true };
const me = (role) => () => ok({ user: { id: id(1), fullName: 'Signed In', role, mustChangePassword: false } });
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok([{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(21), name: 'A', isActive: true }] }]),
  'GET /transport/buses': () => ok([]),
  'GET /transport/stoppages': () => ok([]),
  'GET /transport/modes': () => ok([]),
};
const student = (n, name, extra = {}) => ({
  id: id(n),
  admissionNo: `ADM-2026-000${n % 10}`,
  firstName: name.split(' ')[0],
  fullName: name,
  gender: 'MALE',
  guardian: { name: 'Mohan', phone: '+919812300001' },
  admissionDate: '2025-04-01',
  transport: { uses: false },
  previousDuesPaise: 0,
  status: 'ACTIVE',
  hasAccess: false,
  leftInfo: null,
  teacherReport: { isFlagged: false },
  enrollment: { id: id(n + 100), academicYearId: year.id, classId: id(20), className: 'Class 1', sectionId: id(21), sectionName: 'A', rollNo: n % 10, status: 'ENROLLED' },
  history: [],
  ...extra,
});
const page = (items) => ok(items, { page: 1, limit: 50, total: items.length, academicYear: { id: year.id, name: year.name, isCurrent: true }, summary: { boys: items.length, girls: 0, other: 0, total: items.length } });

function renderAt(path, extra) {
  const calls = routeApi(api, { ...base, ...extra });
  render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  );
  return calls;
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
});

describe('recycle bin & report to office', () => {
  it('deletes a student with a reason from the drawer and closes it', async () => {
    const calls = renderAt('/console/students', {
      'GET /auth/me': me('SCHOOL_ADMIN'),
      'GET /students': () => page([student(101, 'Ravi Kumar')]),
      'GET /students/:id': () => ok(student(101, 'Ravi Kumar')),
      'GET /students/:id/certificates': () => ok([]),
      'DELETE /students/:id': () => ok({ deleted: true }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View Ravi Kumar' }));
    await user.click(await screen.findByRole('button', { name: /^delete$/i }));
    const submit = screen.getByRole('button', { name: 'Move to Recycle Bin' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/why delete/i), 'Duplicate entry');
    await user.click(submit);
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')).toMatchObject({ url: `/students/${id(101)}`, data: { reason: 'Duplicate entry' } }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Move to Recycle Bin' })).not.toBeInTheDocument());
  });

  it('restores from the recycle bin and asks for a new admission number when the old one was reused', async () => {
    const calls = renderAt('/console/recycle-bin', {
      'GET /auth/me': me('SCHOOL_SUPER_ADMIN'),
      'GET /recycle-bin/students': () =>
        ok([{ id: id(102), fullName: 'Sita Devi', admissionNo: 'ADM-2026-0002', deletedAt: '2026-06-01T10:00:00Z', deletedBy: 'Admin', deleteReason: 'Duplicate', admissionNoInUse: true }]),
      'POST /recycle-bin/students/:id/restore': () => ok({ restored: true }),
    });
    const user = userEvent.setup();
    const restore = await screen.findByRole('button', { name: 'Restore Sita Devi' });
    expect(restore).toBeDisabled();
    await user.type(screen.getByLabelText('New admission number for Sita Devi'), 'ADM-2026-0099');
    await user.click(restore);
    await waitFor(() => expect(calls.find((c) => c.url === `/recycle-bin/students/${id(102)}/restore`)?.data).toEqual({ admissionNo: 'ADM-2026-0099' }));
  });

  it('lets a class teacher report a student to the office from My class', async () => {
    const calls = renderAt('/teacher', {
      'GET /auth/me': me('TEACHER'),
      'GET /portal/teacher/overview': () => ok({ staffId: id(900), name: 'Class Teacher', sections: [] }),
      'GET /students': () => page([student(103, 'Aman Singh'), student(104, 'Kiran Rao', { teacherReport: { isFlagged: true, reason: 'x' } })]),
      'POST /students/:id/report': () => ok({ isFlagged: true, reason: 'Absent for a week' }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Students' }));
    expect(await screen.findByRole('heading', { name: /my class · class 1 – a/i })).toBeInTheDocument();
    expect(screen.getByText('Reported')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Report Aman Singh to office' }));
    await user.type(screen.getByLabelText(/why report aman singh/i), 'Absent for a week');
    await user.click(screen.getByRole('button', { name: 'Send to office' }));
    await waitFor(() => expect(calls.find((c) => c.url === `/students/${id(103)}/report`)?.data).toEqual({ reason: 'Absent for a week' }));
  });
});
