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

const branding = {
  name: 'Alpha Public School',
  shortCode: 'APS',
  tagline: 'Learning with care',
  logoUrl: null,
  primaryColor: '#2563EB',
  address: 'Sector 5, Jaipur',
  phone: '+919800011111',
  email: 'office@alpha.test',
  admissionsOpen: true,
  highlights: ['Nursery – Class 10', 'English Medium'],
  leadership: [{ role: 'Principal', name: 'Mrs. Mehta', bio: '20 years in education' }],
};
const publicSite = {
  aboutTitle: 'A place to learn',
  aboutText: 'Founded in 1998.',
  whyUsTitle: null,
  whyUs: [{ title: 'Smart classrooms', text: 'Projectors everywhere' }],
  feesNote: null,
};
const superAdmin = { id: 'a'.repeat(24), fullName: 'Sunita Owner', role: 'SCHOOL_SUPER_ADMIN', mustChangePassword: false };
const schoolAdmin = { id: 'b'.repeat(24), fullName: 'Prakash Principal', role: 'SCHOOL_ADMIN', mustChangePassword: false };

const application = (overrides = {}) => ({
  id: 'c'.repeat(24),
  applicationNo: 'APP-2026-00001',
  studentName: 'Aarav Kumar',
  classApplied: 'Class 1',
  parentName: 'Rakesh Kumar',
  phone: '+919876512345',
  email: null,
  address: null,
  previousSchool: null,
  message: null,
  dateOfBirth: '2019-05-14',
  gender: 'MALE',
  status: 'NEW',
  history: [{ status: 'NEW', note: 'Submitted on the public website', at: '2026-12-30T10:00:00Z' }],
  createdAt: '2026-12-30T10:00:00Z',
  ...overrides,
});

function baseRoutes({ user = null, site = { branding, publicSite } } = {}) {
  return {
    'GET /tenant/context': () => ok({ slug: 'school-a', branding: site.branding }),
    'GET /auth/me': () => {
      if (!user) throw apiError(401, 'UNAUTHENTICATED');
      return ok({ user });
    },
    'GET /public/school-info': () => ok({ slug: 'school-a', ...site }),
  };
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

describe('public website', () => {
  it('renders the configured landing page with only the sections that have content', async () => {
    routeApi(api, baseRoutes());
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome to Alpha Public School/ })).toBeInTheDocument();
    expect(screen.getByText('Admissions open')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'School highlights' })).toHaveTextContent('English Medium');
    expect(await screen.findByRole('heading', { name: 'A place to learn' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Smart classrooms' })).toBeInTheDocument();

    const sections = within(screen.getByRole('navigation', { name: 'Sections' }))
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(sections).toEqual(['About', 'Why us', 'Contact']); // no fees note configured → no Fees link
    expect(screen.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Register' })).toHaveAttribute('href', '/register');
  });

  it('does not invent content when the school has not configured it', async () => {
    const bare = { branding: { ...branding, tagline: null, highlights: [], leadership: [], address: null, phone: null, email: null, admissionsOpen: false }, publicSite: { aboutTitle: null, aboutText: null, whyUsTitle: null, whyUs: [], feesNote: null } };
    routeApi(api, baseRoutes({ site: bare }));
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome to Alpha Public School/ })).toBeInTheDocument();
    await waitFor(() => expect(api.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/public/school-info' })));
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(screen.queryByText('Admissions open')).not.toBeInTheDocument();
  });

  it('sends "Register" to the admission form (Q-01) and submits an application', async () => {
    const calls = routeApi(api, {
      ...baseRoutes(),
      'POST /public/admissions': ({ data }) => {
        expect(data).toMatchObject({ studentName: 'Diya Sharma', classApplied: 'Class 2', parentName: 'Neha Sharma', phone: '98765 43210', website: '' });
        return ok({ applicationNo: 'APP-2026-00007', submittedAt: '2026-12-31T10:00:00Z' });
      },
    });
    const user = userEvent.setup();
    renderAt('/register');

    expect(await screen.findByRole('heading', { name: 'Apply for Admission', level: 1 })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /submit application/i }));
    expect(await screen.findByText("Enter the student's full name")).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(screen.getByLabelText(/student's full name/i), 'Diya Sharma');
    await user.type(screen.getByLabelText(/class applying for/i), 'Class 2');
    await user.type(screen.getByLabelText(/parent \/ guardian name/i), 'Neha Sharma');
    await user.type(screen.getByLabelText(/mobile number/i), '98765 43210');
    await user.click(screen.getByRole('button', { name: /submit application/i }));
    expect(await screen.findByText('APP-2026-00007')).toBeInTheDocument();
  });

  it('shows a closed notice instead of the form when admissions are closed', async () => {
    routeApi(api, baseRoutes({ site: { branding: { ...branding, admissionsOpen: false }, publicSite } }));
    renderAt('/apply');
    expect(await screen.findByText(/Admissions are currently closed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /submit application/i })).not.toBeInTheDocument();
  });

  it('offers "Go to dashboard" instead of Login to a signed-in user', async () => {
    routeApi(api, baseRoutes({ user: superAdmin }));
    renderAt('/');
    expect(await screen.findByRole('link', { name: 'Go to dashboard' })).toHaveAttribute('href', '/console/dashboard');
  });
});

describe('admissions queue', () => {
  it('lists applications with counts and moves one through the workflow', async () => {
    let current = application();
    const calls = routeApi(api, {
      ...baseRoutes({ user: superAdmin }),
      'GET /admissions': () => ok([current], { page: 1, limit: 20, total: 1, byStatus: { NEW: current.status === 'NEW' ? 1 : 0, CONTACTED: current.status === 'CONTACTED' ? 1 : 0, APPROVED: 0, REJECTED: current.status === 'REJECTED' ? 1 : 0 } }),
      'PATCH /admissions/:id': ({ data }) => {
        current = { ...current, status: data.status, history: [...current.history, { status: data.status, note: data.note, at: '2026-12-31T10:00:00Z' }] };
        return ok(current);
      },
    });
    const user = userEvent.setup();
    renderAt('/console/admissions');

    expect(await screen.findByRole('tab', { name: /New 1/ })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'APP-2026-00001' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Rakesh Kumar')).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Reject' }));
    expect(await within(drawer).findByText('Please enter a reason before rejecting.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);

    await user.click(within(drawer).getByRole('button', { name: 'Mark contacted' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.data).toEqual({ status: 'CONTACTED' }));
    expect(await screen.findByRole('tab', { name: /Contacted 1/ })).toBeInTheDocument();
  });

  it('searches and filters through the API', async () => {
    const calls = routeApi(api, {
      ...baseRoutes({ user: schoolAdmin }),
      'GET /admissions': () => ok([], { page: 1, limit: 20, total: 0, byStatus: { NEW: 0, CONTACTED: 0, APPROVED: 0, REJECTED: 0 } }),
    });
    const user = userEvent.setup();
    renderAt('/console/admissions');
    expect(await screen.findByText('No applications yet')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Approved/ }));
    await user.type(screen.getByRole('textbox', { name: 'Search applications' }), 'Diya{enter}');
    await waitFor(() => expect(calls.at(-1).params).toEqual({ page: 1, limit: 20, status: 'APPROVED', q: 'Diya' }));
    expect(await screen.findByText('No applications match your filters')).toBeInTheDocument();
  });
});

describe('office logins', () => {
  it('creates a Principal login and shows the temporary password once', async () => {
    let logins = [{ id: superAdmin.id, fullName: 'Sunita Owner', email: 'owner@alpha.test', phone: null, role: 'SCHOOL_SUPER_ADMIN', isActive: true, mustChangePassword: false, locked: false, lastLoginAt: null }];
    routeApi(api, {
      ...baseRoutes({ user: superAdmin }),
      'GET /office-logins': () => ok(logins),
      'POST /office-logins': ({ data }) => {
        expect(data).toEqual({ fullName: 'Prakash Rao', email: 'principal@alpha.test', phone: '9876543210' });
        const login = { id: 'd'.repeat(24), fullName: data.fullName, email: data.email, phone: '+919876543210', role: 'SCHOOL_ADMIN', isActive: true, mustChangePassword: true, locked: false, lastLoginAt: null };
        logins = [...logins, login];
        return ok({ login, temporaryPassword: 'Tmp7GhKp2xQaZm' });
      },
    });
    const user = userEvent.setup();
    renderAt('/console/office-logins');

    expect(await screen.findByText('(you)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Deactivate Sunita Owner/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create login/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/full name/i), 'Prakash Rao');
    await user.type(within(dialog).getByLabelText(/^email/i), 'principal@alpha.test');
    await user.type(within(dialog).getByLabelText(/mobile number/i), '9876543210');
    await user.click(within(dialog).getByRole('button', { name: 'Create login' }));

    expect(await screen.findByTestId('temporary-password')).toHaveTextContent('Tmp7GhKp2xQaZm');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Prakash Rao')).toBeInTheDocument();
    expect(screen.getByText('Password change pending')).toBeInTheDocument();
  });

  it('deactivates a login after confirmation and shows conflicts clearly', async () => {
    let admin = { id: 'd'.repeat(24), fullName: 'Prakash Rao', email: 'principal@alpha.test', phone: null, role: 'SCHOOL_ADMIN', isActive: true, mustChangePassword: false, locked: false, lastLoginAt: null };
    routeApi(api, {
      ...baseRoutes({ user: superAdmin }),
      'GET /office-logins': () => ok([admin]),
      'PATCH /office-logins/:id': ({ data }) => {
        admin = { ...admin, isActive: data.isActive };
        return ok(admin);
      },
      'POST /office-logins': () => {
        throw apiError(409, 'CONFLICT');
      },
    });
    const user = userEvent.setup();
    renderAt('/console/office-logins');

    await user.click(await screen.findByRole('button', { name: 'Deactivate Prakash Rao' }));
    const confirm = await screen.findByRole('dialog');
    expect(confirm).toHaveTextContent(/signed out everywhere immediately/);
    await user.click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Deactivated')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /create login/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/full name/i), 'Dup User');
    await user.type(within(dialog).getByLabelText(/^email/i), 'principal@alpha.test');
    await user.click(within(dialog).getByRole('button', { name: 'Create login' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Another login already uses this email or mobile number.');
  });
});

describe('settings', () => {
  const settings = { branding, publicSite };

  it('saves branding and updates the console branding immediately', async () => {
    const calls = routeApi(api, {
      ...baseRoutes({ user: superAdmin }),
      'GET /settings/branding': () => ok(settings),
      'PUT /settings/branding': ({ data }) => ok({ branding: { ...data.branding, phone: '+919800011111' }, publicSite: { ...publicSite, ...data.publicSite } }),
    });
    const user = userEvent.setup();
    renderAt('/console/settings');

    const name = await screen.findByLabelText(/school name/i);
    expect(name).toHaveValue('Alpha Public School');
    await user.clear(name);
    await user.type(name, 'Alpha International School');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0]);
    await user.click(screen.getByRole('button', { name: /save settings/i }));

    expect(await screen.findByText(/Settings saved/)).toBeInTheDocument();
    const payload = calls.find((c) => c.method === 'PUT').data;
    expect(payload.branding.name).toBe('Alpha International School');
    expect(payload.branding.highlights).toEqual(['Nursery – Class 10', 'English Medium']); // empty new row dropped
    expect(within(screen.getByRole('navigation', { name: 'Main menu' }).parentElement.parentElement).getByText('Alpha International School')).toBeInTheDocument();
  });

  it('shows settings read-only to a School Admin', async () => {
    routeApi(api, { ...baseRoutes({ user: schoolAdmin }), 'GET /settings/branding': () => ok(settings) });
    renderAt('/console/settings');
    expect(await screen.findByText(/viewing them read-only/)).toBeInTheDocument();
    expect(screen.getByLabelText(/school name/i)).toBeDisabled();
    expect(screen.queryByRole('button', { name: /save settings/i })).not.toBeInTheDocument();
  });

  it('validates fields before saving', async () => {
    const calls = routeApi(api, { ...baseRoutes({ user: superAdmin }), 'GET /settings/branding': () => ok(settings) });
    const user = userEvent.setup();
    renderAt('/console/settings');
    const colour = await screen.findByLabelText(/primary colour/i);
    await user.clear(colour);
    await user.type(colour, 'blue');
    await user.click(screen.getByRole('button', { name: /save settings/i }));
    expect(await screen.findByText('Colour must look like #2563EB')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('dashboard', () => {
  it('shows real admission counts and role-appropriate quick actions', async () => {
    routeApi(api, {
      ...baseRoutes({ user: schoolAdmin }),
      'GET /admissions': () => ok([], { page: 1, limit: 1, total: 5, byStatus: { NEW: 3, CONTACTED: 1, APPROVED: 1, REJECTED: 0 } }),
    });
    renderAt('/console/dashboard');
    expect(await screen.findByText('Welcome back, Prakash 👋')).toBeInTheDocument();
    const newCard = (await screen.findByText('New applications')).parentElement;
    expect(newCard).toHaveTextContent('3');
    expect(screen.queryByRole('link', { name: /Manage office logins/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View school settings/ })).toBeInTheDocument();
  });
});
