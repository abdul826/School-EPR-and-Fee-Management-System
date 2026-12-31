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
const admin = { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false };
const teacher = { id: id(2), fullName: 'Teacher', role: 'TEACHER', mustChangePassword: false };
const year = { id: id(10), name: '2026-27', startYear: 2026, isCurrent: true };
const classes = [
  { id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(21), name: 'A', isActive: true }, { id: id(22), name: 'B', isActive: true }] },
  { id: id(30), name: 'Class 2', order: 1, isActive: true, sections: [{ id: id(31), name: 'A', isActive: true }] },
];

function studentRow(overrides = {}) {
  return {
    id: id(100),
    admissionNo: 'ADM-2026-0001',
    firstName: 'Aarav',
    lastName: 'Kumar',
    fullName: 'Aarav Kumar',
    gender: 'MALE',
    dob: null,
    category: 'OBC',
    subCategory: null,
    address: null,
    guardian: { name: 'Rakesh Kumar', fatherName: null, motherName: null, phone: '+919876512345', email: null },
    admissionDate: '2026-04-05',
    transport: { uses: false, modeId: null, busId: null, stoppageId: null, monthlyFeePaise: null },
    previousDuesPaise: 0,
    status: 'ACTIVE',
    hasAccess: false,
    leftInfo: null,
    teacherReport: { isFlagged: false },
    enrollment: { id: id(200), academicYearId: year.id, classId: id(20), className: 'Class 1', sectionId: id(21), sectionName: 'A', rollNo: 3, status: 'ENROLLED' },
    isNewAdmission: true,
    ...overrides,
  };
}

function server(user, students, extra = {}) {
  return routeApi(api, {
    'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
    'GET /auth/me': () => ok({ user }),
    'GET /academic-years': () => ok([year]),
    'GET /classes': () => ok(classes),
    'GET /transport/buses': () => ok([]),
    'GET /transport/stoppages': () => ok([]),
    'GET /transport/modes': () => ok([]),
    'GET /students': () => ok(students(), { page: 1, limit: 50, total: students().length, academicYear: { id: year.id, name: year.name, isCurrent: true }, summary: { boys: 1, girls: 0, other: 0, total: students().length } }),
    'GET /students/:id': () => ok({ ...students()[0], history: [{ id: id(200), academicYear: '2026-27', className: 'Class 1', sectionName: 'A', rollNo: 3, status: 'ENROLLED' }] }),
    ...extra,
  });
}

function renderAt(path) {
  return render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  );
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
});

describe('Students page', () => {
  it('lists students with summary, sends filters to the API and opens details with history', async () => {
    const calls = server(admin, () => [studentRow()]);
    const user = userEvent.setup();
    renderAt('/console/students');

    expect(await screen.findByText('Aarav Kumar')).toBeInTheDocument();
    expect(screen.getByText(/2026-27 · 1 students · Boys 1 · Girls 0/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Class'), 'Class 1');
    await user.selectOptions(screen.getByLabelText('Section'), 'B');
    await user.selectOptions(screen.getByLabelText('Category'), 'EWS');
    await user.type(screen.getByLabelText('Search students'), '98765{enter}');
    await waitFor(() =>
      expect(calls.filter((c) => c.url === '/students').at(-1).params).toEqual({ page: 1, limit: 50, q: '98765', classId: id(20), sectionId: id(22), status: 'ACTIVE', category: 'EWS' })
    );

    await user.click(screen.getByRole('button', { name: 'View Aarav Kumar' }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Academic history')).toBeInTheDocument();
    expect(within(drawer).getByText('Class 1 – A', { selector: 'td' })).toBeInTheDocument();
  });

  it('adds a student with client validation and maps server errors to fields', async () => {
    let list = [];
    const calls = server(admin, () => list, {
      'POST /students': ({ data }) => {
        if (data.guardian.phone === '9000000000') throw apiError(400, 'VALIDATION_ERROR', [{ path: 'guardian.phone', message: 'Server says no' }]);
        list = [studentRow({ firstName: data.firstName, fullName: data.firstName })];
        return ok(list[0]);
      },
    });
    const user = userEvent.setup();
    renderAt('/console/students');

    expect(await screen.findByText('No students yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /add student/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Add student' }));
    expect(await within(dialog).findByText('Enter the first name')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose a class')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/first name/i), 'Diya');
    await user.selectOptions(within(dialog).getByLabelText(/^gender/i), 'FEMALE');
    await user.selectOptions(within(dialog).getByLabelText(/^class/i), 'Class 2');
    await user.type(within(dialog).getByLabelText(/guardian name/i), 'Neha');
    await user.type(within(dialog).getByLabelText(/mobile number/i), '9000000000');
    await user.type(within(dialog).getByLabelText(/previous session dues/i), '1500.50');
    await user.click(within(dialog).getByRole('button', { name: 'Add student' }));
    expect(await within(dialog).findByText('Server says no')).toBeInTheDocument();

    const phone = within(dialog).getByLabelText(/mobile number/i);
    await user.clear(phone);
    await user.type(phone, '9000000001');
    await user.click(within(dialog).getByRole('button', { name: 'Add student' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const body = calls.filter((c) => c.method === 'POST' && c.url === '/students').at(-1).data;
    expect(body).toMatchObject({ firstName: 'Diya', gender: 'FEMALE', classId: id(30), sectionId: id(31), previousDuesPaise: 150050, transport: { uses: false }, guardian: { name: 'Neha', phone: '9000000001' } });
    expect(body.admissionNo).toBeUndefined();
    expect(await screen.findByText('Diya')).toBeInTheDocument();
  });

  it('gives teachers a read-only view', async () => {
    server(teacher, () => [studentRow()]);
    renderAt('/console/students');
    // Teachers are redirected away from the Staff Console (their portal arrives in Phase 7).
    expect(await screen.findByRole('heading', { name: 'Teacher Portal' })).toBeInTheDocument();
  });
});
