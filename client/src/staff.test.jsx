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

const admin = { id: '1'.repeat(24), fullName: 'Prakash Principal', role: 'SCHOOL_ADMIN', mustChangePassword: false };
const noAccess = { hasLogin: false, isActive: false, mustChangePassword: false, lastLoginAt: null };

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

describe('Teachers page', () => {
  it('adds a teacher (salary in rupees → paise) and gives access with a one-time password', async () => {
    let staff = [];
    const calls = routeApi(api, {
      'GET /tenant/context': () => ok({ slug: 'school-a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
      'GET /auth/me': () => ok({ user: admin }),
      'GET /staff': ({ params }) => ok(staff.filter((s) => s.staffType === params.staffType)),
      'POST /staff': ({ data }) => {
        const s = { id: '2'.repeat(24), employeeCode: 'EMP-0001', isActive: true, access: noAccess, designation: null, email: null, gender: null, joiningDate: null, address: null, ...data, phone: '+919810011111' };
        staff = [...staff, s];
        return ok(s);
      },
      'POST /staff/:id/access': () => {
        staff = staff.map((s) => ({ ...s, access: { hasLogin: true, isActive: true, mustChangePassword: true, lastLoginAt: null } }));
        return ok({ staff: staff[0], temporaryPassword: 'Tch7Temp2PassZ' });
      },
    });
    const user = userEvent.setup();
    renderAt('/console/teachers');

    expect(await screen.findByText('No teachers yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /add teacher/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/full name/i), 'Ritu Sharma');
    await user.type(within(dialog).getByLabelText(/mobile number/i), '9810011111');
    await user.type(within(dialog).getByLabelText(/monthly salary/i), '35000.50');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/staff')?.data).toMatchObject({ fullName: 'Ritu Sharma', staffType: 'TEACHING', phone: '9810011111', monthlySalaryPaise: 3500050 }));
    expect(await screen.findByText('₹35,000.50')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Give access to Ritu Sharma' }));
    expect(await screen.findByTestId('teacher-temporary-password')).toHaveTextContent('Tch7Temp2PassZ');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Login active')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset login for Ritu Sharma' })).toBeInTheDocument();
  });

  it('validates the form before saving', async () => {
    const calls = routeApi(api, {
      'GET /tenant/context': () => ok({ slug: 'school-a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
      'GET /auth/me': () => ok({ user: admin }),
      'GET /staff': () => ok([]),
    });
    const user = userEvent.setup();
    renderAt('/console/staff');
    await user.click(await screen.findByRole('button', { name: /add staff member/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/mobile number/i), '12345');
    await user.type(within(dialog).getByLabelText(/monthly salary/i), 'abc');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter the full name')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a valid 10-digit mobile number')).toBeInTheDocument();
    expect(within(dialog).getByText(/Enter an amount like/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});
