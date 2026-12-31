import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { api } from '@/api/client';
import { staffNavigation } from '@/config/navigation';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn() } };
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
  document.documentElement.style.removeProperty('--primary');
});

describe('Staff Console shell', () => {
  it('loads the school branding from the tenant context endpoint', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { slug: 'school-a', branding } } });
    renderApp();

    const nav = await screen.findByRole('navigation', { name: 'Main menu' });
    expect(api.get).toHaveBeenCalledWith('/tenant/context');
    expect(screen.getAllByText('Alpha Public School').length).toBeGreaterThan(0);
    expect(document.title).toBe('Alpha Public School');
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#0F766E');

    const labels = within(nav).getAllByRole('link').map((a) => a.textContent);
    expect(labels).toEqual(staffNavigation.map((i) => i.label));
    expect(labels.slice(0, 4)).toEqual(['Dashboard', 'Students', 'Collect Fee', 'Fee Setup']);
  });

  it('marks the current page active and shows an honest placeholder', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { slug: 'school-a', branding } } });
    renderApp('/console/fee-setup');

    expect(await screen.findByRole('heading', { name: 'Fee Setup', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/planned for Phase 4/)).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(within(nav).getByRole('link', { name: 'Fee Setup' })).toHaveAttribute('aria-current', 'page');
  });

  it('opens a contextual Help drawer for the current page without React ref warnings', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { slug: 'school-a', branding } } });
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

  it('redirects the root to the dashboard', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { slug: 'school-a', branding } } });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();
  });

  it('requests the school context only once under StrictMode', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { slug: 'school-a', branding } } });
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
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('ignores an invalid primary colour from the server', async () => {
    api.get.mockResolvedValue({ data: { success: true, data: { slug: 'school-a', branding: { ...branding, primaryColor: 'red;}' } } } });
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
    api.get.mockRejectedValueOnce(new Error('Network Error'));
    api.get.mockResolvedValueOnce({ data: { success: true, data: { slug: 'school-a', branding } } });
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});
