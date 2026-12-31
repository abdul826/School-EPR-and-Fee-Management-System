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
const superAdmin = { id: id(1), fullName: 'Sunita Owner', role: 'SCHOOL_SUPER_ADMIN', mustChangePassword: false };
const schoolAdmin = { id: id(2), fullName: 'Prakash Principal', role: 'SCHOOL_ADMIN', mustChangePassword: false };
const branding = { name: 'Alpha Public School', primaryColor: '#2563EB', highlights: [], leadership: [] };

function server(user, state, extra = {}) {
  return routeApi(api, {
    'GET /tenant/context': () => ok({ slug: 'school-a', branding }),
    'GET /auth/me': () => ok({ user }),
    'GET /academic-years': () => ok(state.years),
    'POST /academic-years': ({ data }) => {
      const y = { id: id(100 + state.years.length), name: `${data.startYear}-${String((data.startYear + 1) % 100).padStart(2, '0')}`, startYear: data.startYear, startDate: `${data.startYear}-04-01`, endDate: `${data.startYear + 1}-03-31`, isCurrent: state.years.length === 0 };
      state.years = [y, ...state.years];
      return ok(y);
    },
    'POST /academic-years/:id/make-current': ({ url }) => {
      const target = url.split('/')[2];
      state.years = state.years.map((y) => ({ ...y, isCurrent: y.id === target }));
      return ok(state.years.find((y) => y.id === target));
    },
    'GET /classes': () => ok(state.classes),
    'POST /classes': ({ data }) => {
      state.lastCreate = data;
      state.classes = [
        ...state.classes,
        ...data.classes.map((c, i) => ({ id: id(200 + state.classes.length + i), name: c.name, order: state.classes.length + i, isActive: true, sections: data.sectionNames.map((s, j) => ({ id: id(300 + i * 10 + j), name: s, isActive: true })) })),
      ];
      return ok(state.classes);
    },
    'PUT /classes/order': ({ data }) => {
      state.order = data.classIds;
      state.classes = data.classIds.map((cid, order) => ({ ...state.classes.find((c) => c.id === cid), order }));
      return ok(state.classes);
    },
    'GET /settings/academic': () => ok(state.settings),
    'PUT /settings/academic': ({ data }) => {
      state.settings = data;
      return ok(data);
    },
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

describe('Settings → Academic setup', () => {
  it('adds the first session and classes with sections, then sets the final class', async () => {
    const state = { years: [], classes: [], settings: { sessionStartMonth: 4, finalClassId: null } };
    const calls = server(superAdmin, state);
    const user = userEvent.setup();
    renderAt('/console/settings?tab=academic');

    expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/session starting in year/i), '2026');
    await user.click(screen.getByRole('button', { name: /Add session 2026-27/ }));
    expect(await screen.findByText('2026-27')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/class names/i), 'Nursery\nClass 1\n\nClass 2');
    const sections = screen.getByLabelText(/sections for each/i);
    await user.clear(sections);
    await user.type(sections, 'A, B');
    await user.click(screen.getByRole('button', { name: 'Add classes' }));
    await waitFor(() => expect(state.lastCreate).toEqual({ classes: [{ name: 'Nursery' }, { name: 'Class 1' }, { name: 'Class 2' }], sectionNames: ['A', 'B'] }));
    const classes = await screen.findByRole('region', { name: 'Classes & sections' });
    expect(within(classes).getAllByRole('listitem').length).toBeGreaterThanOrEqual(3);

    await user.selectOptions(screen.getByLabelText(/teaches up to/i), 'Class 2');
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    expect(await screen.findByText('Academic rules saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT' && c.url === '/settings/academic').data).toEqual({ sessionStartMonth: 4, finalClassId: state.classes[2].id });
  });

  it('reorders classes with the move buttons and switches the current session', async () => {
    const state = {
      years: [
        { id: id(11), name: '2027-28', startYear: 2027, startDate: '2027-04-01', endDate: '2028-03-31', isCurrent: false },
        { id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true },
      ],
      classes: [
        { id: id(21), name: 'LKG', order: 0, isActive: true, sections: [] },
        { id: id(20), name: 'Nursery', order: 1, isActive: true, sections: [] },
      ],
      settings: { sessionStartMonth: 4, finalClassId: null },
    };
    server(superAdmin, state);
    const user = userEvent.setup();
    renderAt('/console/settings?tab=academic');

    await user.click(await screen.findByRole('button', { name: 'Move Nursery up' }));
    await waitFor(() => expect(state.order).toEqual([id(20), id(21)]));
    await user.click(screen.getByRole('button', { name: 'Make 2027-28 current' }));
    await waitFor(() => expect(state.years.find((y) => y.isCurrent).name).toBe('2027-28'));
  });

  it('shows server conflicts and keeps rules read-only for a School Admin', async () => {
    const state = { years: [{ id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true }], classes: [], settings: { sessionStartMonth: 4, finalClassId: null } };
    server(schoolAdmin, state, {
      'POST /academic-years': () => {
        throw Object.assign(apiError(409, 'CONFLICT'), { response: { status: 409, data: { success: false, error: { code: 'CONFLICT', message: 'Session 2026-27 already exists' } } } });
      },
    });
    const user = userEvent.setup();
    renderAt('/console/settings?tab=academic');
    await user.type(await screen.findByLabelText(/session starting in year/i), '2026');
    await user.click(screen.getByRole('button', { name: /Add session/ }));
    expect(await screen.findByText('Session 2026-27 already exists')).toBeInTheDocument();
    expect(screen.getByLabelText(/teaches up to/i)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save rules' })).not.toBeInTheDocument();
  });
});

describe('Subjects page', () => {
  it('adds, edits and deactivates subjects', async () => {
    let subjects = [];
    const calls = routeApi(api, {
      'GET /tenant/context': () => ok({ slug: 'school-a', branding }),
      'GET /auth/me': () => ok({ user: schoolAdmin }),
      'GET /subjects': () => ok(subjects),
      'POST /subjects': ({ data }) => {
        if (subjects.some((s) => s.name.toLowerCase() === data.name.toLowerCase())) {
          throw Object.assign(new Error('dup'), { response: { status: 409, data: { success: false, error: { code: 'CONFLICT', message: 'A subject with this name already exists' } } } });
        }
        const s = { id: id(400 + subjects.length), name: data.name, code: data.code?.toUpperCase() ?? null, isActive: true };
        subjects = [...subjects, s];
        return ok(s);
      },
      'PATCH /subjects/:id': ({ url, data }) => {
        const sid = url.split('/')[2];
        subjects = subjects.map((s) => (s.id === sid ? { ...s, ...data, code: data.code === undefined ? s.code : data.code || null } : s));
        return ok(subjects.find((s) => s.id === sid));
      },
    });
    const user = userEvent.setup();
    renderAt('/console/subjects');

    expect(await screen.findByText('No subjects yet')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/subject name/i), 'Mathematics');
    await user.type(screen.getByLabelText(/^code/i), 'math');
    await user.click(screen.getByRole('button', { name: /add subject/i }));
    expect(await screen.findByText('MATH')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/subject name/i), 'mathematics');
    await user.click(screen.getByRole('button', { name: /add subject/i }));
    expect(await screen.findByText('A subject with this name already exists')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Mathematics' }));
    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText(/^name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Maths');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Maths')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Deactivate Maths' }));
    expect(await screen.findByText('Inactive')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.data)).toEqual([{ name: 'Maths', code: 'MATH' }, { isActive: false }]);
  });
});
