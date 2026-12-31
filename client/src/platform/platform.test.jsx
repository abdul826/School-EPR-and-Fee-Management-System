import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { Root, isPlatformHost } from '@/Root';
import { api, ensureCsrf } from '@/api/client';
import { slugify } from '@/platform/SchoolsPage';
import { apiError, ok, routeApi } from '@/test/apiMock';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const operator = { id: 'e'.repeat(24), fullName: 'Ops Admin', email: 'ops@platform.test', role: 'PLATFORM_SUPER_ADMIN', mustChangePassword: false };
const schoolA = {
  id: 'f'.repeat(24),
  slug: 'school-a',
  name: 'Alpha Public School',
  dbName: 'erp_t_school_a',
  status: 'ACTIVE',
  contact: { email: 'office@alpha.test' },
  suspendedReason: null,
  activatedAt: '2026-12-01T00:00:00Z',
  createdAt: '2026-12-01T00:00:00Z',
};

function renderPlatform(path = '/schools') {
  return render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[path]}>
        <Root hostname="platform.localhost" />
      </MemoryRouter>
    </Provider>
  );
}

let session;
function platformRoutes(extra = {}) {
  return routeApi(api, {
    'GET /platform/auth/me': () => {
      if (!session) throw apiError(401, 'UNAUTHENTICATED');
      return ok({ admin: session });
    },
    'POST /platform/auth/login': ({ data }) => {
      if (data.password !== 'Operat0rPass!') throw apiError(401, 'INVALID_CREDENTIALS');
      session = operator;
      return ok({ admin: operator });
    },
    'POST /platform/auth/logout': () => {
      session = null;
      return ok(null);
    },
    'GET /platform/schools': () => ok([schoolA], { page: 1, limit: 100, total: 1 }),
    ...extra,
  });
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
  ensureCsrf.mockReset();
  session = null;
});

describe('host routing', () => {
  it('detects the platform host', () => {
    expect(isPlatformHost('platform.localhost')).toBe(true);
    expect(isPlatformHost('platform.erp.example.com')).toBe(true);
    expect(isPlatformHost('school-a.localhost')).toBe(false);
  });

  it('never loads school context on the platform host', async () => {
    const calls = platformRoutes();
    renderPlatform('/schools');
    expect(await screen.findByRole('heading', { name: 'Platform sign in' })).toBeInTheDocument();
    expect(screen.getByText('School ERP Platform')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/tenant/context')).toBe(false);
  });
});

describe('platform console', () => {
  it('signs in with the platform realm and lists schools', async () => {
    platformRoutes();
    const user = userEvent.setup();
    renderPlatform('/schools');

    await user.type(await screen.findByLabelText(/^email/i), 'ops@platform.test');
    await user.type(screen.getByLabelText(/^password/i), 'wrong');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is incorrect.');

    await user.clear(screen.getByLabelText(/^password/i));
    await user.type(screen.getByLabelText(/^password/i), 'Operat0rPass!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('heading', { name: 'Schools', level: 1 })).toBeInTheDocument();
    expect(ensureCsrf).toHaveBeenCalledWith('/platform/auth');
    const row = (await screen.findByText('Alpha Public School')).closest('tr');
    expect(row).toHaveTextContent('erp_t_school_a');
    expect(within(row).getByRole('link', { name: /school-a/ })).toHaveAttribute('href', expect.stringMatching(/^http:\/\/school-a\.localhost/));
  });

  it('onboards a school with an auto-suggested address and shows the one-time password', async () => {
    session = operator;
    const calls = platformRoutes({
      'POST /platform/schools': ({ data }) => {
        expect(data).toEqual({
          slug: 'green-valley-school',
          name: 'Green Valley School',
          contact: { email: 'office@gv.test' },
          admin: { fullName: 'GV Owner', email: 'owner@gv.test' },
        });
        return ok({ school: { ...schoolA, id: '1'.repeat(24), slug: data.slug, name: data.name, dbName: 'erp_t_green_valley_school' }, temporaryPassword: 'Gv7TmpPass2xQz' });
      },
    });
    const user = userEvent.setup();
    renderPlatform('/schools');

    await user.click(await screen.findByRole('button', { name: /onboard school/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^school name/i), 'Green Valley School');
    expect(within(dialog).getByLabelText(/web address/i)).toHaveValue('green-valley-school');
    await user.type(within(dialog).getByLabelText(/office email/i), 'office@gv.test');
    await user.type(within(dialog).getByLabelText(/owner \(school super admin\) name/i), 'GV Owner');
    await user.type(within(dialog).getByLabelText(/owner email/i), 'owner@gv.test');
    await user.click(within(dialog).getByRole('button', { name: 'Onboard school' }));

    expect(await screen.findByTestId('school-temporary-password')).toHaveTextContent('Gv7TmpPass2xQz');
    expect(screen.getByRole('link', { name: /green-valley-school\.localhost/ })).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/platform/schools')).toHaveLength(1);
  });

  it('rejects reserved or invalid addresses before calling the server', async () => {
    session = operator;
    const calls = platformRoutes();
    const user = userEvent.setup();
    renderPlatform('/schools');
    await user.click(await screen.findByRole('button', { name: /onboard school/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^school name/i), 'Admin');
    await user.clear(within(dialog).getByLabelText(/web address/i));
    await user.type(within(dialog).getByLabelText(/web address/i), 'admin');
    await user.click(within(dialog).getByRole('button', { name: 'Onboard school' }));
    expect(await within(dialog).findByText('This address is reserved')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url === '/platform/schools')).toBe(false);
  });

  it('requires a reason to suspend a school', async () => {
    session = operator;
    const calls = platformRoutes({
      'PATCH /platform/schools/:id/status': ({ data }) => ok({ ...schoolA, status: data.status, suspendedReason: data.reason }),
    });
    const user = userEvent.setup();
    renderPlatform('/schools');
    await user.click(await screen.findByRole('button', { name: 'Suspend Alpha Public School' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend school' }));
    expect(await within(dialog).findByText('Please enter a reason for the suspension.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/reason/i), 'Payment overdue');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend school' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.data).toEqual({ status: 'SUSPENDED', reason: 'Payment overdue' }));
  });

  it('shows the immutable platform audit log', async () => {
    session = operator;
    platformRoutes({
      'GET /platform/audit-logs': () =>
        ok([{ id: '2'.repeat(24), actor: 'ops@platform.test', action: 'SCHOOL_STATUS_CHANGED', metadata: { previous: 'ACTIVE', status: 'SUSPENDED', reason: 'Payment overdue' }, ip: '127.0.0.1', createdAt: '2026-12-31T10:00:00Z' }], { page: 1, limit: 50, total: 1 }),
    });
    renderPlatform('/audit-log');
    expect(await screen.findByText('ACTIVE → SUSPENDED (Payment overdue)')).toBeInTheDocument();
  });

  it('signs out back to the platform login', async () => {
    session = operator;
    platformRoutes();
    const user = userEvent.setup();
    renderPlatform('/schools');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Platform sign in' })).toBeInTheDocument();
  });
});

describe('slug suggestion', () => {
  it('builds a valid address from a school name', () => {
    expect(slugify('St. Mary’s Convent School, Jaipur')).toBe('st-mary-s-convent-school-jaipu');
    expect(slugify('St. Mary’s Convent School, Jaipur')).toHaveLength(30);
    expect(slugify('  Green Valley  ')).toBe('green-valley');
  });
});
