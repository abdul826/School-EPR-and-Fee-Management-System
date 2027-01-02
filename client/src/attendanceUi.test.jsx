import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const year = { id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true };
const classes = [
  { id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(30), name: 'A', isActive: true }, { id: id(31), name: 'B', isActive: true }] },
  { id: id(21), name: 'Class 2', order: 1, isActive: true, sections: [{ id: id(32), name: 'A', isActive: true }] },
];
const subjects = [
  { id: id(50), name: 'English', isActive: true },
  { id: id(51), name: 'Maths', isActive: true },
];
const base = (role = 'SCHOOL_ADMIN') => ({
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Asha', role, mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok(classes),
  'GET /subjects': () => ok(subjects),
});
const sent = (calls, method, url) => calls.filter((c) => c.method === method && c.url === url).at(-1)?.data;
const lastParams = (calls, url) => calls.filter((c) => c.url === url).at(-1)?.params;

function renderApp(path, extra, role) {
  const calls = routeApi(api, { ...base(role), ...extra });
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
  vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => vi.restoreAllMocks());

const roster = (over = {}) => ({
  date: '2026-07-15',
  sectionId: id(30),
  closed: null,
  editable: true,
  taken: false,
  counts: { total: 2, present: 0, absent: 0 },
  students: [
    { enrollmentId: id(601), studentId: id(101), rollNo: 1, name: 'Asha Kumar', status: null },
    { enrollmentId: id(602), studentId: id(102), rollNo: 2, name: 'Bilal Kumar', status: null },
  ],
  ...over,
});

async function pickSection(user, cls = 'Class 1', section = 'A') {
  const select = await screen.findByLabelText('Class');
  await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(1));
  await user.selectOptions(select, cls);
  await waitFor(() => expect(screen.getByLabelText('Section')).not.toBeDisabled());
  await user.selectOptions(screen.getByLabelText('Section'), section);
}

describe('Attendance page', () => {
  it('takes the roll call: Mark all present, one absent, saved in one request', async () => {
    const calls = renderApp('/console/attendance', { 'GET /attendance/students': () => ok(roster()), 'PUT /attendance/students': () => ok(roster({ taken: true })) });
    const user = userEvent.setup();
    await pickSection(user);
    const list = await screen.findByRole('region', { name: 'Roll call' });
    expect(await within(list).findByText('Asha Kumar')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Save attendance' })).toBeDisabled();
    await user.click(within(list).getByRole('button', { name: 'Mark all present' }));
    await user.click(within(list).getByRole('button', { name: 'Absent: Bilal Kumar' }));
    expect(within(list).getByText(/1 present/)).toBeInTheDocument();
    expect(within(list).getByText(/1 absent/)).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Save attendance' }));
    expect(await within(list).findByText('Attendance saved.')).toBeInTheDocument();
    const body = sent(calls, 'PUT', '/attendance/students');
    expect(body).toMatchObject({ sectionId: id(30) });
    expect(body.entries).toEqual(expect.arrayContaining([{ enrollmentId: id(601), status: 'PRESENT' }, { enrollmentId: id(602), status: 'ABSENT' }]));
  });

  it('says why there is no attendance on a Sunday or a holiday, and cannot be edited when the window is closed', async () => {
    renderApp('/console/attendance', { 'GET /attendance/students': ({ params }) => ok(params.date === '2026-07-12' ? roster({ closed: { kind: 'SUNDAY', title: 'Sunday' }, editable: false }) : roster({ editable: false })) });
    const user = userEvent.setup();
    await pickSection(user);
    const list = await screen.findByRole('region', { name: 'Roll call' });
    expect(await within(list).findByText(/can no longer be changed by a teacher/)).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Absent: Asha Kumar' })).toBeDisabled();
    const date = within(list).getByLabelText('Date');
    await user.clear(date);
    await user.type(date, '2026-07-12');
    expect(await within(list).findByText('No attendance today: Sunday')).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: 'Mark all present' })).not.toBeInTheDocument();
  });

  it('shows the monthly register with Sundays and holidays and opens the PDF', async () => {
    const calls = renderApp('/console/attendance', {
      'GET /attendance/register': () =>
        ok({ month: '2026-07', className: 'Class 1', sectionName: 'A', days: ['2026-07-11', '2026-07-12', '2026-07-13'], closedDays: { '2026-07-12': 'S' }, workingDays: 2, students: [{ enrollmentId: id(601), name: 'Asha Kumar', rollNo: 1, cells: ['P', 'S', 'A'], present: 1, absent: 1, percent: 50 }] }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Register' }));
    await pickSection(user);
    const table = await screen.findByRole('table', { name: 'Register' });
    expect(within(table).getByText('Asha Kumar')).toBeInTheDocument();
    expect(within(table).getByText('S')).toBeInTheDocument();
    expect(within(table).getByText('50')).toBeInTheDocument();
    expect(lastParams(calls, '/attendance/register')).toMatchObject({ sectionId: id(30) });
    await user.click(screen.getByRole('button', { name: /Download PDF/ }));
    expect(window.open).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/v1\/attendance\/register\/pdf\?sectionId=0+30&month=\d{4}-\d{2}$/), '_blank', 'noopener');
  });

  it('takes staff attendance with leave, and adds and removes holidays', async () => {
    let holidays = [{ id: id(700), title: 'Diwali', startDate: '2026-11-08', endDate: '2026-11-10', classIds: [], wholeSchool: true }];
    const calls = renderApp('/console/attendance', {
      'GET /attendance/staff': () => ok({ date: '2026-07-15', closed: null, staff: [{ staffId: id(801), name: 'Ravi Sir', staffType: 'TEACHING', designation: 'Maths', status: null }] }),
      'PUT /attendance/staff': () => ok({ date: '2026-07-15', closed: null, staff: [] }),
      'GET /holidays': () => ok(holidays),
      'POST /holidays': ({ data }) => {
        holidays = [...holidays, { id: id(701), title: data.title, startDate: data.startDate, endDate: data.startDate, classIds: data.classIds, wholeSchool: !data.classIds.length }];
        return ok(holidays.at(-1));
      },
      'DELETE /holidays/:id': () => {
        holidays = holidays.slice(1);
        return ok({ deleted: true });
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Staff' }));
    await user.selectOptions(await screen.findByLabelText('Attendance of Ravi Sir'), 'LEAVE');
    await user.click(screen.getByRole('button', { name: 'Save attendance' }));
    expect(await screen.findByText('Staff attendance saved.')).toBeInTheDocument();
    expect(sent(calls, 'PUT', '/attendance/staff').entries).toEqual([{ staffId: id(801), status: 'LEAVE' }]);

    await user.click(screen.getByRole('tab', { name: 'Holidays' }));
    const list = await screen.findByRole('region', { name: 'Holidays' });
    expect(await within(list).findByText('Diwali')).toBeInTheDocument();
    await user.type(within(list).getByLabelText('Holiday'), 'Sports day');
    await user.type(within(list).getByLabelText('From'), '2026-12-05');
    await user.click(within(list).getByLabelText('Class 2'));
    await user.click(within(list).getByRole('button', { name: 'Add holiday' }));
    expect(await within(list).findByText('Sports day')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/holidays')).toEqual({ title: 'Sports day', startDate: '2026-12-05', classIds: [id(21)] });
    await user.click(within(list).getByRole('button', { name: 'Remove holiday Diwali' }));
    await waitFor(() => expect(within(list).queryByText('Diwali')).not.toBeInTheDocument());
  });

  it('tells a date that has attendance already that a holiday cannot be added', async () => {
    renderApp('/console/attendance', {
      'GET /holidays': () => ok([]),
      'POST /holidays': () => {
        throw apiError(409, 'ATTENDANCE_EXISTS', [{ message: 'Attendance was already taken on these days (3 entries). Choose other days.' }]);
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Holidays' }));
    await user.type(await screen.findByLabelText('Holiday'), 'Rain day');
    await user.type(screen.getByLabelText('From'), '2026-07-15');
    await user.click(screen.getByRole('button', { name: 'Add holiday' }));
    expect(await screen.findByText(/Attendance was already taken/)).toBeInTheDocument();
  });
});

describe('Settings → Results', () => {
  it('is only for the School Super Admin and saves the pass rule with grade bands', async () => {
    const calls = renderApp('/console/settings?tab=grading', {
      'GET /settings/grading': () => ok({ overallPassPercent: 33, subjectPassRequired: true, gradeBands: [] }),
      'PUT /settings/grading': ({ data }) => ok(data),
    }, 'SCHOOL_SUPER_ADMIN');
    const user = userEvent.setup();
    const pass = await screen.findByLabelText('Overall pass percentage');
    expect(pass).toHaveValue('33');
    await user.clear(pass);
    await user.type(pass, '40');
    await user.click(screen.getByLabelText(/Every subject must also be passed/));
    await user.click(screen.getByRole('button', { name: 'Add grade' }));
    await user.type(screen.getByLabelText('Grade 1 from percent'), '75');
    await user.type(screen.getByLabelText('Grade 1 name'), 'A');
    await user.click(screen.getByRole('button', { name: 'Save result rules' }));
    expect(await screen.findByText('Result rules saved (pass at 40%).')).toBeInTheDocument();
    expect(sent(calls, 'PUT', '/settings/grading')).toEqual({ overallPassPercent: 40, subjectPassRequired: false, gradeBands: [{ minPercent: 75, grade: 'A' }] });
  });

  it('is hidden from a School Admin', async () => {
    renderApp('/console/settings?tab=grading', {}, 'SCHOOL_ADMIN');
    await screen.findByRole('tablist', { name: 'Settings sections' });
    expect(screen.queryByRole('tab', { name: 'Results' })).not.toBeInTheDocument();
  });
});
