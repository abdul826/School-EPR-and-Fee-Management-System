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

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
});

describe('Transport page', () => {
  it('adds a bus and a stoppage with a fee in rupees, and rejects a bad fee', async () => {
    const db = { buses: [], stoppages: [], modes: [] };
    const calls = routeApi(api, {
      'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha', highlights: [], leadership: [] } }),
      'GET /auth/me': () => ok({ user: { id: '1'.repeat(24), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
      'GET /transport/buses': () => ok(db.buses),
      'GET /transport/stoppages': () => ok(db.stoppages),
      'GET /transport/modes': () => ok(db.modes),
      'POST /transport/buses': ({ data }) => {
        const b = { id: '2'.repeat(24), busNumber: data.busNumber, registrationNo: null, driverName: data.driverName, driverPhone: null, capacity: null, isActive: true };
        db.buses = [...db.buses, b];
        return ok(b);
      },
      'POST /transport/stoppages': ({ data }) => {
        const s = { id: '3'.repeat(24), ...data, isActive: true };
        db.stoppages = [...db.stoppages, s];
        return ok(s);
      },
    });
    const user = userEvent.setup();
    render(
      <Provider store={createStore()}>
        <MemoryRouter initialEntries={['/console/transport']}>
          <AppRoutes />
        </MemoryRouter>
      </Provider>
    );

    const buses = await screen.findByRole('region', { name: 'Buses' });
    await user.type(within(buses).getByLabelText(/bus number/i), 'Bus 1');
    await user.type(within(buses).getByLabelText(/driver name/i), 'Mohan');
    await user.click(within(buses).getByRole('button', { name: /add bus/i }));
    expect(await within(buses).findByText('Bus 1')).toBeInTheDocument();

    const stops = screen.getByRole('region', { name: 'Stoppages' });
    await user.type(within(stops).getByLabelText(/stoppage name/i), 'Ashok Vihar');
    await user.type(within(stops).getByLabelText(/monthly fee/i), '8,00x');
    await user.click(within(stops).getByRole('button', { name: /add stoppage/i }));
    expect(await within(stops).findByText('Enter the fee like 800 or 800.50')).toBeInTheDocument();

    await user.clear(within(stops).getByLabelText(/monthly fee/i));
    await user.type(within(stops).getByLabelText(/monthly fee/i), '800');
    await waitFor(() => expect(within(stops).getByRole('option', { name: 'Bus 1' })).toBeInTheDocument());
    await user.selectOptions(within(stops).getByLabelText(/^bus/i), 'Bus 1');
    await user.click(within(stops).getByRole('button', { name: /add stoppage/i }));
    expect(await within(stops).findByText('₹800 / month')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/transport/stoppages' && c.method === 'POST').data).toEqual({ name: 'Ashok Vihar', busId: '2'.repeat(24), defaultMonthlyFeePaise: 80000 });
  });
});
