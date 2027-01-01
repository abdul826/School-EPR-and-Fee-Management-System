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
const year = { id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true };
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok([{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(30), name: 'A', isActive: true }] }]),
};

function renderApp(path, extra) {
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
const lastParams = (calls, url) => calls.filter((c) => c.url === url).at(-1)?.params;

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
  vi.spyOn(window, 'open').mockImplementation(() => null);
});

const payment = (over) => ({
  id: id(400),
  receiptId: id(500),
  receiptNo: 'RCP-00001',
  receiptSerial: 1,
  paymentDate: '2026-05-02',
  student: { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001' },
  className: 'Class 1',
  sectionName: 'A',
  method: 'CASH',
  status: 'SUCCESS',
  amountPaise: 210900,
  creditUsedPaise: 0,
  utr: null,
  cheque: null,
  collectedByName: 'Admin',
  ...over,
});
const paymentsMeta = { page: 1, limit: 50, total: 2, summary: { count: 1, collectedPaise: 210900, byMethod: { CASH: 210900, UPI: 0, CHEQUE: 0 }, creditUsedPaise: 0, voided: { count: 1, amountPaise: 5000 }, pendingCheques: { count: 0, amountPaise: 0 } } };

describe('Reports page', () => {
  it('shows payments with totals by mode, marks voids, and sends the filters to the server', async () => {
    const calls = renderApp('/console/reports', {
      'GET /reports/payments': () => ok([payment(), payment({ id: id(401), receiptNo: 'RCP-00002', status: 'VOIDED', amountPaise: 5000 })], paymentsMeta),
    });
    const user = userEvent.setup();
    const table = await screen.findByRole('table', { name: 'Payments' });
    expect(within(table).getByText('RCP-00001')).toBeInTheDocument();
    expect(within(table).getByText('VOID')).toBeInTheDocument();
    const totals = screen.getByLabelText('Totals');
    expect(within(totals).getByText('Total collected').closest('div')).toHaveTextContent('₹2,109');
    expect(within(totals).getByText('Voided').closest('div')).toHaveTextContent('1 (₹50)');

    await user.selectOptions(screen.getByLabelText('Mode'), 'UPI');
    await user.type(screen.getByLabelText('Receipt no. from'), '5');
    await user.type(screen.getByLabelText(/^Search/), 'Ishaan');
    await waitFor(() => expect(lastParams(calls, '/reports/payments')).toMatchObject({ method: 'UPI', receiptFrom: '5', search: 'Ishaan', page: 1 }));
  });

  it('does not call the server for an end date before the start date, and opens the PDF with the same filters', async () => {
    const calls = renderApp('/console/reports', { 'GET /reports/payments': () => ok([payment()], paymentsMeta) });
    const user = userEvent.setup();
    await screen.findByRole('table', { name: 'Payments' });
    await user.type(screen.getByLabelText('From date'), '2026-06-10');
    await user.type(screen.getByLabelText('To date'), '2026-06-01');
    expect(await screen.findByText('The end date cannot be before the start date.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeDisabled();
    expect(calls.some((c) => c.url === '/reports/payments' && c.params.dateFrom && c.params.dateTo && c.params.dateTo < c.params.dateFrom)).toBe(false);

    await user.clear(screen.getByLabelText('To date'));
    await user.type(screen.getByLabelText('To date'), '2026-06-30');
    await user.click(screen.getByRole('button', { name: /Download PDF/ }));
    expect(window.open).toHaveBeenCalledWith('/api/v1/reports/payments/pdf?dateFrom=2026-06-10&dateTo=2026-06-30&method=ALL&status=ALL&sort=date', '_blank', 'noopener');
  });

  it('lists defaulters class by class with the late fee and totals', async () => {
    const calls = renderApp('/console/reports?tab=defaulters', {
      'GET /reports/defaulters': () =>
        ok({
          upTo: '2026-06',
          items: [{ studentId: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001', className: 'Class 1', sectionName: 'A', guardianName: 'Ravi Mishra', guardianPhone: '9876543210', months: 3, duePaise: 632700, lateFeePaise: 15000, payablePaise: 647700 }],
          classes: [{ className: 'Class 1', students: 1, payablePaise: 647700 }],
          totals: { students: 1, duePaise: 632700, lateFeePaise: 15000, payablePaise: 647700 },
        }),
    });
    const user = userEvent.setup();
    const table = await screen.findByRole('table', { name: 'Defaulters' });
    expect(within(table).getByText('Ravi Mishra')).toBeInTheDocument();
    expect(within(table).getByText('₹6,477')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Class totals' })).toHaveTextContent('Class 1: 1 student(s) · ₹6,477');
    await waitFor(() => expect(screen.getByLabelText('Dues up to')).toHaveValue('2026-06'));
    await user.selectOptions(screen.getByLabelText('Dues up to'), '2026-09');
    await user.selectOptions(screen.getByLabelText('Class'), id(20));
    await waitFor(() => expect(lastParams(calls, '/reports/defaulters')).toEqual({ upTo: '2026-09', classId: id(20) }));
  });

  it('shows items sold with what is collected and still due', async () => {
    renderApp('/console/reports?tab=items', {
      'GET /reports/items-sold': () => ok({ academicYear: '2026-27', items: [{ item: 'Tie / Belt', count: 4, billedPaise: 140000, concessionPaise: 0, collectedPaise: 70000, duePaise: 70000 }], totals: { count: 4, billedPaise: 140000, collectedPaise: 70000 } }),
    });
    const table = await screen.findByRole('table', { name: 'Items sold' });
    expect(within(table).getByText('Tie / Belt')).toBeInTheDocument();
    expect(within(table).getAllByText('₹700')).toHaveLength(2);
  });
});

describe('Detailed Concessions page', () => {
  it('lists concessions with bill, reason and approver, and can include reversed ones', async () => {
    const calls = renderApp('/console/concessions', {
      'GET /reports/concessions': ({ params }) =>
        ok(
          [
            { id: id(300), type: 'WRITE_OFF', date: '2026-05-02T10:00:00Z', student: { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001' }, className: 'Class 1', sectionName: 'A', invoiceNo: 'INV-1', billingPeriod: '2026-05', headName: null, amountPaise: 220900, percentBp: null, reason: 'Hardship', approvedBy: 'Principal', reversed: params.includeReversed === 'true' },
          ],
          { page: 1, limit: 50, total: 1, summary: { byType: { NEW_ADMISSION: { count: 0, amountPaise: 0 }, WRITE_OFF: { count: 1, amountPaise: 220900 }, MANUAL: { count: 0, amountPaise: 0 } }, totalPaise: 220900 } }
        ),
    });
    const user = userEvent.setup();
    const table = await screen.findByRole('table', { name: 'Concessions' });
    expect(within(table).getByText('Hardship')).toBeInTheDocument();
    expect(within(table).getByText('Principal')).toBeInTheDocument();
    expect(within(table).getByText('INV-1')).toBeInTheDocument();
    expect(screen.getByText('Total given').closest('div')).toHaveTextContent('₹2,209');
    expect(within(table).queryByText('Reversed')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Include reversed'));
    expect(await within(table).findByText('Reversed')).toBeInTheDocument();
    expect(lastParams(calls, '/reports/concessions').includeReversed).toBe('true');
  });
});
