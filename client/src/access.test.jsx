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
const classes = [{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(21), name: 'A', isActive: true }] }];
const student = {
  id: id(100),
  admissionNo: 'ADM-2026-0001',
  firstName: 'Anya',
  lastName: null,
  fullName: 'Anya',
  gender: 'FEMALE',
  guardian: { name: 'Vikram', phone: '+919811100001', fatherName: null, motherName: null, email: null },
  admissionDate: '2026-04-01',
  transport: { uses: false },
  previousDuesPaise: 0,
  status: 'ACTIVE',
  hasAccess: false,
  teacherReport: { isFlagged: false },
  enrollment: { id: id(200), academicYearId: year.id, classId: id(20), className: 'Class 1', sectionId: id(21), sectionName: 'A', rollNo: 1, status: 'ENROLLED' },
  history: [],
};

function renderStudents(extra) {
  const calls = routeApi(api, {
    'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
    'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
    'GET /academic-years': () => ok([year]),
    'GET /classes': () => ok(classes),
    'GET /transport/buses': () => ok([]),
    'GET /transport/stoppages': () => ok([]),
    'GET /transport/modes': () => ok([]),
    'GET /students': () => ok([student], { page: 1, limit: 50, total: 1, academicYear: { id: year.id, name: year.name, isCurrent: true }, summary: { boys: 0, girls: 1, other: 0, total: 1 } }),
    'GET /students/:id': () => ok(student),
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

describe('Give access', () => {
  it('rejects a weak common password locally, then shows per-family passwords for individual mode', async () => {
    const calls = renderStudents({
      'POST /access/students/bulk': ({ data }) =>
        ok({
          students: 1,
          alreadyHadAccess: 0,
          parentsCreated: 1,
          studentsLinked: 1,
          skipped: [],
          credentials: data.mode === 'INDIVIDUAL' ? [{ phone: '+919811100001', guardianName: 'Vikram', students: ['Anya'], temporaryPassword: 'Fam7Temp2Pass9' }] : [],
        }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /give class access/i }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^class/i), 'Class 1');
    await user.type(within(dialog).getByLabelText(/common password/i), '@class1');
    await user.click(within(dialog).getByRole('button', { name: /create logins/i }));
    expect(await within(dialog).findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/access/students/bulk')).toBe(false);

    await user.selectOptions(within(dialog).getByLabelText(/^password$/i), 'INDIVIDUAL');
    await user.click(within(dialog).getByRole('button', { name: /create logins/i }));
    expect(await within(dialog).findByTestId('parent-credentials')).toHaveTextContent('Fam7Temp2Pass9');
    expect(calls.find((c) => c.url === '/access/students/bulk').data).toEqual({ classId: id(20), sectionId: id(21), mode: 'INDIVIDUAL' });
  });

  it('gives access to one student from the details drawer', async () => {
    const calls = renderStudents({ 'POST /access/students/:id': () => ok({ login: '+919811100001', linkedToExistingParent: false, temporaryPassword: 'One7Time2Pass9' }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View Anya' }));
    const drawer = await screen.findByRole('dialog');
    await user.click(await within(drawer).findByRole('button', { name: /give access/i }));
    expect(await within(drawer).findByTestId('access-message')).toHaveTextContent('One7Time2Pass9');
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === `/access/students/${id(100)}`)).toBe(true));
  });
});
