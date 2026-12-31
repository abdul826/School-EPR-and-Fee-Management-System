import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { emptyAdmissions } from '@/test/apiMock';
import { api, ensureCsrf } from '@/api/client';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const branding = { name: 'Alpha Public School', shortCode: 'AP', primaryColor: '#2563EB', highlights: [], leadership: [] };
const users = {
  super: { id: 'u1', fullName: 'Sunita Owner', role: 'SCHOOL_SUPER_ADMIN', mustChangePassword: false },
  admin: { id: 'u2', fullName: 'Prakash Principal', role: 'SCHOOL_ADMIN', mustChangePassword: false },
  teacher: { id: 'u3', fullName: 'Tara Teacher', role: 'TEACHER', mustChangePassword: false },
  parent: { id: 'u4', fullName: 'Pooja Parent', role: 'PARENT', mustChangePassword: false },
};

function apiError(status, code, details) {
  return Object.assign(new Error(code), {
    response: { status, data: { success: false, error: { code, message: code, details, requestId: 'req-1' } } },
  });
}

let session;
function mockServer(initialUser = null) {
  session = initialUser;
  api.get.mockImplementation(async (url) => {
    if (url === '/tenant/context') return { data: { success: true, data: { slug: 'school-a', branding } } };
    if (url === '/auth/me') {
      if (!session) throw apiError(401, 'UNAUTHENTICATED');
      return { data: { success: true, data: { user: session } } };
    }
    throw new Error(`Unexpected GET ${url}`);
  });
}

function renderAt(entry) {
  return render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[entry]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  );
}

async function fillLogin(user, identifier, password) {
  await user.type(await screen.findByLabelText(/email or mobile number/i), identifier);
  await user.type(screen.getByLabelText(/^password/i), password);
  await user.click(screen.getByRole('button', { name: /sign in/i }));
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
  // Dashboard / Admissions pages load admission counts through RTK Query.
  api.request.mockImplementation(async ({ url }) => {
    if (url === '/admissions') return { data: emptyAdmissions() };
    throw new Error(`Unexpected request ${url}`);
  });
  ensureCsrf.mockReset();
});

describe('sign in', () => {
  it('sends anonymous visitors of protected pages to login and returns them after signing in', async () => {
    mockServer(null);
    api.post.mockImplementation(async (url, body) => {
      expect(url).toBe('/auth/login');
      expect(body).toEqual({ identifier: 'owner@alpha.test', password: 'Secret12345' });
      session = users.super;
      return { data: { success: true, data: { user: users.super } } };
    });
    const user = userEvent.setup();
    renderAt('/console/admissions');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await fillLogin(user, 'owner@alpha.test', 'Secret12345');
    expect(await screen.findByRole('heading', { name: 'Admissions', level: 1 })).toBeInTheDocument();
    expect(ensureCsrf).toHaveBeenCalledWith('/auth');
    expect(screen.getByText('Sunita Owner')).toBeInTheDocument();
  });

  it('validates required fields before calling the server', async () => {
    mockServer(null);
    const user = userEvent.setup();
    renderAt('/login');
    await user.click(await screen.findByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Enter your email or mobile number')).toBeInTheDocument();
    expect(screen.getByLabelText(/email or mobile number/i)).toHaveAttribute('aria-invalid', 'true');
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each([
    ['INVALID_CREDENTIALS', 401, undefined, /incorrect/],
    ['RATE_LIMITED', 429, { retryAfterSeconds: 600 }, /about 10 minutes/],
  ])('explains %s errors', async (code, status, details, message) => {
    mockServer(null);
    api.post.mockRejectedValue(apiError(status, code, details));
    const user = userEvent.setup();
    renderAt('/login');
    await fillLogin(user, '9876543210', 'whatever123');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('ignores unsafe post-login redirect targets', async () => {
    mockServer(null);
    api.post.mockImplementation(async () => {
      session = users.super;
      return { data: { success: true, data: { user: users.super } } };
    });
    const user = userEvent.setup();
    renderAt({ pathname: '/login', state: { from: '//evil.example/steal' } });
    await fillLogin(user, 'owner@alpha.test', 'Secret12345');
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();
  });

  it.each([
    ['teacher', '/teacher', 'Teacher Portal'],
    ['parent', '/portal', 'Parent Portal'],
  ])('sends a %s to their portal and keeps them out of the Staff Console', async (key, _path, heading) => {
    mockServer(users[key]);
    renderAt('/console/dashboard');
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main menu' })).not.toBeInTheDocument();
  });
});

describe('forced password change (Q-03)', () => {
  it('requires a new password before anything else and validates it', async () => {
    mockServer({ ...users.admin, mustChangePassword: true });
    api.post.mockImplementation(async (url, body) => {
      expect(url).toBe('/auth/change-password');
      expect(body).toEqual({ currentPassword: 'TempPass1234', newPassword: 'MyN3wPassword' });
      session = { ...users.admin, mustChangePassword: false };
      return { data: { success: true, data: { user: session } } };
    });
    const user = userEvent.setup();
    renderAt('/console/dashboard');

    expect(await screen.findByRole('heading', { name: 'Set a new password' })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^current password/i), 'TempPass1234');
    await user.type(screen.getByLabelText(/^new password/i), 'short');
    await user.type(screen.getByLabelText(/^confirm new password/i), 'different');
    await user.click(screen.getByRole('button', { name: /save new password/i }));
    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/^new password/i));
    await user.type(screen.getByLabelText(/^new password/i), 'MyN3wPassword');
    await user.clear(screen.getByLabelText(/^confirm new password/i));
    await user.type(screen.getByLabelText(/^confirm new password/i), 'MyN3wPassword');
    await user.click(screen.getByRole('button', { name: /save new password/i }));
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();
  });

  it('shows the server error for a wrong current password', async () => {
    mockServer({ ...users.admin, mustChangePassword: true });
    api.post.mockRejectedValue(apiError(400, 'INVALID_CURRENT_PASSWORD'));
    const user = userEvent.setup();
    renderAt('/change-password');
    await user.type(await screen.findByLabelText(/^current password/i), 'WrongPass123');
    await user.type(screen.getByLabelText(/^new password/i), 'MyN3wPassword');
    await user.type(screen.getByLabelText(/^confirm new password/i), 'MyN3wPassword');
    await user.click(screen.getByRole('button', { name: /save new password/i }));
    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();
  });
});

describe('role-based Staff Console', () => {
  it('hides Super-Admin-only menu items from a School Admin and blocks direct access', async () => {
    mockServer(users.admin);
    renderAt('/console/office-logins');
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();
    const labels = within(screen.getByRole('navigation', { name: 'Main menu' }))
      .getAllByRole('link')
      .map((a) => a.textContent);
    for (const hidden of ['Office Logins', 'Recycle Bin', 'Backup & Restore', 'Audit Log']) expect(labels).not.toContain(hidden);
    expect(labels).toContain('Admissions');
  });

  it('signs out and returns to the login page', async () => {
    mockServer(users.super);
    api.post.mockImplementation(async (url) => {
      expect(url).toBe('/auth/logout');
      session = null;
      return { data: { success: true, data: null } };
    });
    const user = userEvent.setup();
    renderAt('/console/dashboard');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
