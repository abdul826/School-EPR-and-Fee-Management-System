import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { emptyAdmissions } from '@/test/apiMock';
import { api } from '@/api/client';
import { staffNavigation } from '@/config/navigation';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const branding = {
  name: 'Alpha Public School',
  shortCode: 'AP',
  tagline: null,
  logoUrl: null,
  primaryColor: '#0F766E',
  admissionsOpen: false,
  highlights: [],
  leadership: [],
};

const superAdmin = { id: 'u1', fullName: 'Super Admin', email: 'owner@a.test', phone: null, role: 'SCHOOL_SUPER_ADMIN', mustChangePassword: false };

/** Routes mocked GET calls: tenant context + current session. */
function mockServer({ tenantBranding = branding, user = superAdmin } = {}) {
  api.get.mockImplementation(async (url) => {
    if (url === '/tenant/context') return { data: { success: true, data: { slug: 'school-a', branding: tenantBranding } } };
    if (url === '/auth/me') return { data: { success: true, data: { user, tenant: { slug: 'school-a' } } } };
    throw new Error(`Unexpected GET ${url}`);
  });
}

function renderApp(path = '/console/dashboard') {
  return render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  );
}

function apiError(status, code) {
  return Object.assign(new Error(code), { response: { status, data: { success: false, error: { code, message: code, requestId: 'req-1' } } } });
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
  document.documentElement.style.removeProperty('--primary');
});

describe('Staff Console shell', () => {
  it('loads the school branding from the tenant context endpoint', async () => {
    mockServer();
    renderApp();

    const nav = await screen.findByRole('navigation', { name: 'Main menu' });
    expect(api.get).toHaveBeenCalledWith('/tenant/context');
    expect(screen.getAllByText('Alpha Public School').length).toBeGreaterThan(0);
    expect(document.title).toBe('Alpha Public School');
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#0F766E');

    const labels = within(nav).getAllByRole('link').map((a) => a.textContent);
    // The School Super Admin sees the full verified menu.
    expect(labels).toEqual(staffNavigation.map((i) => i.label));
    expect(labels.slice(0, 4)).toEqual(['Dashboard', 'Students', 'Collect Fee', 'Fee Setup']);
  });

  it('marks the current page active and shows an honest placeholder', async () => {
    mockServer();
    renderApp('/console/collect-fee');

    expect(await screen.findByRole('heading', { name: 'Collect Fee', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/planned for Phase 5/)).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(within(nav).getByRole('link', { name: 'Collect Fee' })).toHaveAttribute('aria-current', 'page');
  });

  it('opens a contextual Help drawer for the current page without React ref warnings', async () => {
    mockServer();
    const consoleError = vi.spyOn(console, 'error');
    const user = userEvent.setup();
    renderApp('/console/collect-fee');

    await user.click(await screen.findByRole('button', { name: /help/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Help — Collect Fee')).toBeInTheDocument();
    expect(within(dialog).getByText(/record Cash, UPI or Cheque payments/)).toBeInTheDocument();
    const refWarnings = consoleError.mock.calls.filter((args) => String(args[0]).includes('cannot be given refs'));
    expect(refWarnings).toHaveLength(0);
    consoleError.mockRestore();
  });

  it('sends a signed-in staff member from /home to their dashboard', async () => {
    mockServer();
    renderApp('/home');
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();
  });

  it('requests the school context and the session only once under StrictMode', async () => {
    mockServer();
    render(
      <StrictMode>
        <Provider store={createStore()}>
          <MemoryRouter initialEntries={['/console/dashboard']}>
            <AppRoutes />
          </MemoryRouter>
        </Provider>
      </StrictMode>
    );
    await screen.findByRole('navigation', { name: 'Main menu' });
    const urls = api.get.mock.calls.map(([url]) => url);
    expect(urls.filter((u) => u === '/tenant/context')).toHaveLength(1);
    expect(urls.filter((u) => u === '/auth/me')).toHaveLength(1);
  });

  it('ignores an invalid primary colour from the server', async () => {
    mockServer({ tenantBranding: { ...branding, primaryColor: 'red;}' } });
    renderApp();
    await screen.findByRole('navigation', { name: 'Main menu' });
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
  });
});

describe('tenant error states', () => {
  it.each([
    [404, 'TENANT_NOT_FOUND', 'School not found'],
    [403, 'TENANT_SUSPENDED', 'School account suspended'],
    [400, 'TENANT_REQUIRED', 'Open your school’s address'],
  ])('shows a clear screen for %s %s', async (status, code, title) => {
    api.get.mockRejectedValue(apiError(status, code));
    renderApp();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main menu' })).not.toBeInTheDocument();
  });

  it('offers retry on network failure and recovers', async () => {
    mockServer();
    api.get.mockRejectedValueOnce(new Error('Network Error'));
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
    expect(api.get.mock.calls.filter(([url]) => url === '/tenant/context')).toHaveLength(2);
  });
});
