import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { api } from '@/api/client';
import { apiError, ok, routeApi } from '@/test/apiMock';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const id = (n) => String(n).padStart(24, '0');
const years = [
  { id: id(10), name: '2026-27', startYear: 2026, isCurrent: true },
  { id: id(11), name: '2027-28', startYear: 2027, isCurrent: false },
];
const classes = [
  { id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(21), name: 'A', isActive: true }] },
  { id: id(30), name: 'Class 2', order: 1, isActive: true, sections: [{ id: id(31), name: 'A', isActive: true }] },
];

function renderStudents(extra) {
  const calls = routeApi(api, {
    'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
    'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
    'GET /academic-years': () => ok(years),
    'GET /classes': () => ok(classes),
    'GET /transport/buses': () => ok([]),
    'GET /transport/stoppages': () => ok([]),
    'GET /transport/modes': () => ok([]),
    'GET /settings/academic': () => ok({ sessionStartMonth: 4, finalClassId: id(30), admissionNoPrefix: null }),
    'GET /students': () => ok([], { page: 1, limit: 50, total: 0, academicYear: { id: years[0].id, name: '2026-27', isCurrent: true }, summary: { boys: 0, girls: 0, other: 0, total: 0 } }),
    ...extra,
  });
  render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={['/console/students']}>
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

describe('Promote Class & Undo Services', () => {
  it('previews a section, retains one student and promotes the rest', async () => {
    const calls = renderStudents({
      'GET /promotions/preview': () =>
        ok({
          fromAcademicYear: '2026-27',
          toAcademicYear: '2027-28',
          className: 'Class 1',
          sectionName: 'A',
          outcome: 'PROMOTE',
          nextClass: { id: id(30), name: 'Class 2' },
          targetSections: [{ id: id(31), name: 'A' }],
          defaultTargetSectionId: id(31),
          students: [
            { id: id(101), name: 'Nikhil Verma', admissionNo: 'RK1011', rollNo: 1, alreadyInTargetSession: false },
            { id: id(102), name: 'Sneha Sharma', admissionNo: 'RK1010', rollNo: 2, alreadyInTargetSession: false },
          ],
        }),
      'POST /promotions': () => ok({ id: id(500), source: 'Class 1 – A', target: 'Class 2 – A', counts: { promoted: 1, retained: 1, passedOut: 0 } }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /promote class/i }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Class 2', { selector: 'strong' })).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText(/^class\b/i), 'Class 1');
    expect(await within(dialog).findByText(/Students advance to/)).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Retain Nikhil Verma'));
    expect(within(dialog).getByText('2 student(s) · 1 retained')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Promote 1 student(s)' }));
    expect(await within(dialog).findByText(/1 promoted, 1 retained/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.url === '/promotions').data).toEqual({
      toAcademicYearId: id(11),
      classId: id(20),
      sectionId: id(21),
      retainedStudentIds: [id(101)],
      targetSectionId: id(31),
    });
  });

  it('undoes a promotion with a reason and shows why an undo is blocked', async () => {
    let attempt = 0;
    const calls = renderStudents({
      'GET /promotions': () => ok([{ id: id(500), source: 'Class 1 – A', target: 'Class 2 – A', fromAcademicYear: '2026-27', toAcademicYear: '2027-28', counts: { promoted: 2, retained: 0, passedOut: 0 }, createdAt: '2026-12-31T10:00:00Z', isUndone: false }]),
      'POST /promotions/:id/undo': () => {
        attempt += 1;
        if (attempt === 1) throw apiError(409, 'UNDO_BLOCKED', ['New-session records exist: 3 student attendance']);
        return ok({ id: id(500), isUndone: true });
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /undo services/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Undo Class 1 – A to Class 2 – A' }));
    const confirm = within(dialog).getByRole('button', { name: 'Undo promotion' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/reason/i), 'Promoted by mistake');
    await user.click(confirm);
    expect(await within(dialog).findByText('New-session records exist: 3 student attendance')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Undo promotion' }));
    await waitFor(() => expect(calls.filter((c) => c.url === `/promotions/${id(500)}/undo`)).toHaveLength(2));
    expect(calls.filter((c) => c.url === `/promotions/${id(500)}/undo`).map((c) => c.data)).toEqual([{ reason: 'Promoted by mistake' }, { reason: 'Promoted by mistake' }]);
  });
});
