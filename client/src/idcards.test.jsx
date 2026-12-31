import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { api } from '@/api/client';
import { ok, routeApi } from '@/test/apiMock';
import { mirrorRows } from '@/pages/print/IdCardPrintPage';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const id = (n) => String(n).padStart(24, '0');
const year = { id: id(10), name: '2026-27', startYear: 2026, isCurrent: true };
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', address: 'Jaipur', phone: '0141-2222222', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok([{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(21), name: 'A', isActive: true }] }]),
  'GET /transport/buses': () => ok([]),
  'GET /transport/stoppages': () => ok([]),
  'GET /transport/modes': () => ok([]),
};
const student = (n, name) => ({
  id: id(n),
  admissionNo: `ADM-2026-00${n}`,
  firstName: name.split(' ')[0],
  fullName: name,
  gender: 'MALE',
  dob: '2018-07-01',
  address: 'Ward 4, Jaipur',
  guardian: { name: 'Mohan Lal', fatherName: 'Mohan Lal', phone: '+919812300001' },
  status: 'ACTIVE',
  teacherReport: { isFlagged: false },
  transport: { uses: false },
  enrollment: { id: id(n + 100), academicYearId: year.id, classId: id(20), className: 'Class 1', sectionId: id(21), sectionName: 'A', rollNo: n - 10, status: 'ENROLLED' },
});
const page = (items, total = items.length) => ok(items, { page: 1, limit: 500, total, academicYear: { id: year.id, name: year.name, isCurrent: true }, summary: { boys: total, girls: 0, other: 0, total } });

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

describe('ID cards', () => {
  it('mirrors back sides per row for double-sided printing, padding odd rows', () => {
    expect(mirrorRows(['a', 'b', 'c', 'd', 'e'])).toEqual(['b', 'a', 'd', 'c', null, 'e']);
  });

  it('opens the print preview for the chosen class with front + back', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderAt('/console/students', { 'GET /students': () => page([student(11, 'Ravi Kumar')]) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /id cards/i }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^class\b/i), id(20));
    await user.click(within(dialog).getByRole('button', { name: /open print preview/i }));
    expect(open).toHaveBeenCalledWith(`/print/id-cards?who=students&classId=${id(20)}&back=1`, '_blank', 'noopener');
    open.mockRestore();
  });

  it('prints student cards for a class with session, fronts and mirrored backs', async () => {
    const calls = renderAt(`/print/id-cards?who=students&classId=${id(20)}&back=1`, {
      'GET /students': () => page([student(11, 'Ravi Kumar'), student(12, 'Sita Devi'), student(13, 'Aman Singh')]),
    });
    const front = await screen.findByRole('region', { name: 'Page 1 front' });
    expect(within(front).getByText('Ravi Kumar')).toBeInTheDocument();
    expect(within(front).getAllByText('Class 1 – A')).toHaveLength(3);
    expect(within(front).getAllByText('2026-27')).toHaveLength(3);
    expect(within(front).getAllByText('RK')[0]).toBeInTheDocument();
    const back = screen.getByRole('region', { name: 'Page 1 back' });
    expect(within(back).getAllByText('Ward 4, Jaipur')).toHaveLength(3);
    expect(screen.getByText(/3 cards · Front \+ Back/)).toBeInTheDocument();
    const req = calls.find((c) => c.url === '/students');
    expect(req.params).toMatchObject({ classId: id(20), status: 'ACTIVE', limit: 500 });
  });

  it('warns when a whole-school print is truncated', async () => {
    renderAt('/print/id-cards?who=students', { 'GET /students': () => page([student(11, 'Ravi Kumar')], 640) });
    expect(await screen.findByText(/Only the first 1 of 640 students are shown/)).toBeInTheDocument();
  });

  it('prints teacher cards without back sides', async () => {
    renderAt('/print/id-cards?who=staff&staffType=TEACHING', {
      'GET /staff': () => ok([{ id: id(50), fullName: 'Meena Sharma', employeeCode: 'EMP-001', staffType: 'TEACHING', designation: 'PGT Maths', phone: '+919811100001' }]),
    });
    const front = await screen.findByRole('region', { name: 'Page 1 front' });
    expect(within(front).getByText('Meena Sharma')).toBeInTheDocument();
    expect(within(front).getByText('Teacher')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Page 1 back' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/1 card · Front only/)).toBeInTheDocument());
  });
});
