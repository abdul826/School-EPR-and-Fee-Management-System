import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok([{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(21), name: 'A', isActive: true }] }]),
  'GET /transport/buses': () => ok([]),
  'GET /transport/stoppages': () => ok([]),
  'GET /transport/modes': () => ok([]),
};
const student = {
  id: id(100),
  admissionNo: 'ADM-2026-0001',
  firstName: 'Ravi',
  fullName: 'Ravi Kumar',
  gender: 'MALE',
  guardian: { name: 'Mohan', phone: '+919812300001' },
  admissionDate: '2025-04-01',
  transport: { uses: false },
  previousDuesPaise: 0,
  status: 'ACTIVE',
  hasAccess: false,
  leftInfo: null,
  teacherReport: { isFlagged: false },
  enrollment: { id: id(200), academicYearId: year.id, classId: id(20), className: 'Class 1', sectionId: id(21), sectionName: 'A', rollNo: 1, status: 'ENROLLED' },
  history: [],
};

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

describe('leaving & certificates', () => {
  it('marks a student as left with a TC from the details drawer', async () => {
    const calls = renderAt('/console/students', {
      'GET /students': () => ok([student], { page: 1, limit: 50, total: 1, academicYear: { id: year.id, name: year.name, isCurrent: true }, summary: { boys: 1, girls: 0, other: 0, total: 1 } }),
      'GET /students/:id': () => ok(student),
      'GET /students/:id/certificates': () => ok([]),
      'POST /students/:id/leave': () => ok({ status: 'LEFT', leftDate: '2026-12-31', certificate: { id: id(900), certNo: 'TC/2026-27/0001' } }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View Ravi Kumar' }));
    await user.click(await screen.findByRole('button', { name: /mark left/i }));
    const dialog = (await screen.findAllByRole('dialog')).at(-1);
    const submit = within(dialog).getByRole('button', { name: 'Mark left' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/^reason/i), 'Family moved');
    await user.click(submit);
    await waitFor(() => expect(calls.find((c) => c.url === `/students/${id(100)}/leave`)?.data).toMatchObject({ reason: 'Family moved', issueTc: true, conduct: 'Good' }));
  });

  it('prints a TC from the frozen snapshot and marks cancelled certificates', async () => {
    renderAt(`/print/certificate/${id(900)}`, {
      'GET /certificates/:id': () =>
        ok({
          id: id(900),
          type: 'TC',
          certNo: 'TC/2026-27/0001',
          status: 'CANCELLED',
          cancelReason: 'Leaving undone',
          issuedAt: '2026-12-31T10:00:00Z',
          snapshot: {
            school: { name: 'Alpha Public School', address: 'Jaipur' },
            student: { name: 'Ravi Kumar', admissionNo: 'ADM-2026-0001', fatherName: 'Mohan Lal', gender: 'MALE', dob: '2018-07-01', admissionDate: '2025-04-01', category: 'OBC' },
            className: 'Class 1',
            sectionName: 'A',
            academicYear: '2026-27',
            leftDate: '2026-12-31',
            leavingReason: 'Family moved',
            conduct: 'Good',
          },
        }),
    });
    expect(await screen.findByRole('heading', { name: 'Transfer Certificate' })).toBeInTheDocument();
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Class 1 – A (session 2026-27)')).toBeInTheDocument();
    expect(screen.getByText(/This certificate was cancelled: Leaving undone/)).toBeInTheDocument();
  });
});
