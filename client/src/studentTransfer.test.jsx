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

function server(extra) {
  return routeApi(api, {
    'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
    'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
    'GET /academic-years': () => ok([year]),
    'GET /classes': () => ok(classes),
    'GET /transport/buses': () => ok([]),
    'GET /transport/stoppages': () => ok([]),
    'GET /transport/modes': () => ok([]),
    'GET /students': () => ok([], { page: 1, limit: 50, total: 0, academicYear: { id: year.id, name: year.name, isCurrent: true }, summary: { boys: 0, girls: 0, other: 0, total: 0 } }),
    ...extra,
  });
}

function renderStudents() {
  return render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={['/console/students']}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  );
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

describe('student import / export / bulk add', () => {
  it('checks a CSV first, shows row problems, then imports when clean', async () => {
    let attempt = 0;
    const calls = server({
      'POST /students/import': ({ data }) => {
        attempt += 1;
        if (attempt === 1) return ok({ rows: 2, valid: 1, errorCount: 1, errors: [{ row: 3, field: 'guardian.phone', message: 'Enter a valid 10-digit mobile number' }], imported: 0, academicYear: '2026-27' });
        return ok({ rows: 2, valid: 2, errorCount: 0, errors: [], imported: data.dryRun ? 0 : 2, academicYear: '2026-27' });
      },
    });
    const user = userEvent.setup();
    renderStudents();

    await user.click(await screen.findByRole('button', { name: /^import$/i }));
    const dialog = await screen.findByRole('dialog');
    const file = new File(['firstName,gender\nA,M\nB,F\n'], 'students.csv', { type: 'text/csv' });
    await user.upload(within(dialog).getByLabelText('File'), file);
    expect(within(dialog).getByRole('button', { name: /^import$/i })).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: 'Check file' }));
    expect(await within(dialog).findByText('Enter a valid 10-digit mobile number')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^import$/i })).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: 'Check file' }));
    expect(await within(dialog).findByText(/All 2 rows are valid/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^import$/i }));
    expect(await within(dialog).findByText('Imported 2 students into 2026-27.')).toBeInTheDocument();
    const posts = calls.filter((c) => c.url === '/students/import').map((c) => c.data);
    expect(posts.map((p) => p.dryRun)).toEqual([true, true, false]);
    expect(posts[0]).toMatchObject({ format: 'csv', content: 'firstName,gender\nA,M\nB,F\n' });
  });

  it('exports with the current filters', async () => {
    const calls = server({ 'GET /students/export': () => new Blob(['x']) });
    const user = userEvent.setup();
    renderStudents();
    await user.selectOptions(await screen.findByLabelText('Gender'), 'FEMALE');
    await user.click(screen.getByRole('button', { name: /export pdf/i }));
    await waitFor(() => expect(calls.find((c) => c.url === '/students/export')?.params).toEqual({ status: 'ACTIVE', gender: 'FEMALE', format: 'pdf' }));
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it('bulk-adds typed rows to a section', async () => {
    const calls = server({ 'POST /students/bulk': ({ data }) => ok({ rows: data.students.length, valid: data.students.length, errorCount: 0, errors: [], imported: data.students.length }) });
    const user = userEvent.setup();
    renderStudents();
    await user.click(await screen.findByRole('button', { name: /bulk add/i }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^class/i), 'Class 1');
    await user.type(within(dialog).getByLabelText('Row 1 firstName'), 'Riya');
    await user.selectOptions(within(dialog).getByLabelText('Row 1 gender'), 'FEMALE');
    await user.type(within(dialog).getByLabelText('Row 1 guardianName'), 'Mehul');
    await user.type(within(dialog).getByLabelText('Row 1 guardianPhone'), '9810000001');
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 student' }));
    expect(await within(dialog).findByText('Added 1 students.')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/students/bulk').data).toEqual({
      classId: id(20),
      sectionId: id(21),
      students: [{ firstName: 'Riya', lastName: '', gender: 'FEMALE', guardianName: 'Mehul', guardianPhone: '9810000001' }],
    });
  });
});
