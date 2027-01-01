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
const year = { id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true };
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok([{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(30), name: 'A', isActive: true }] }]),
};
const sent = (calls, method, url) => calls.filter((c) => c.method === method && c.url === url).at(-1)?.data;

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

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
});

const bill = (over) => ({
  id: id(200),
  invoiceNo: 'INV-2026-27-000001',
  kind: 'MONTHLY',
  billingPeriod: '2026-04',
  dueDate: '2026-04-10',
  lines: [{ headName: 'Tuition', type: 'REGULAR', amountPaise: 210900 }],
  grossPaise: 210900,
  concessionPaise: 0,
  netPaise: 210900,
  paidPaise: 0,
  balancePaise: 210900,
  status: 'UNPAID',
  locked: false,
  lateFee: { daysLate: 0, lateFeePaise: 0 },
  concessions: [],
  ...over,
});
const ledger = {
  student: { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001', className: 'Class 1', sectionName: 'A', guardianName: 'Ravi Mishra', guardianPhone: '9876543210' },
  academicYear: { id: year.id, name: year.name },
  upTo: '2026-05',
  items: [bill({ id: id(201) }), bill({ id: id(202), invoiceNo: 'INV-2026-27-000002', billingPeriod: '2026-05' })],
  totals: { billedPaise: 421800, concessionPaise: 0, paidPaise: 0, balancePaise: 421800, lateFeePaise: 0, payablePaise: 421800, outstandingPaise: 421800 },
  creditBalancePaise: 0,
};
const student = { id: id(100), fullName: 'Ishaan Mishra', admissionNo: 'DPS-0001', guardian: { name: 'Ravi Mishra' }, enrollment: { className: 'Class 1', sectionName: 'A' } };
const studentApi = {
  'GET /students': () => ok([student], { page: 1, limit: 20, total: 1 }),
  'GET /fees/students/:id/ledger': () => ok(ledger),
  'GET /payments/student/:id': () => ok([]),
};

async function openStudent(user) {
  await user.type(await screen.findByLabelText(/Student or parent name/), 'Ravi');
  await user.click(screen.getByRole('button', { name: 'Search' }));
  await user.click(await screen.findByRole('button', { name: 'Open Ishaan Mishra' }));
  return screen.findByRole('region', { name: 'Student' });
}

describe('Collect Fee page', () => {
  it('finds a student by parent name and shows dues and the advance credit', async () => {
    const calls = renderApp('/console/collect-fee', { ...studentApi, 'GET /fees/students/:id/ledger': () => ok({ ...ledger, creditBalancePaise: 15000 }) });
    const user = userEvent.setup();
    const card = await openStudent(user);
    expect(calls.find((c) => c.url === '/students').params.q).toBe('Ravi');
    expect(within(card).getByText('Ishaan Mishra')).toBeInTheDocument();
    expect(within(card).getByText('Remaining').closest('div')).toHaveTextContent('₹4,218');
    expect(within(card).getByText('Advance credit').closest('div')).toHaveTextContent('₹150');
  });

  it('collects cash with one idempotency key per request and shows the receipt', async () => {
    const calls = renderApp('/console/collect-fee', {
      ...studentApi,
      'POST /payments/collect': () => ok({ payment: { id: id(400), method: 'CASH', status: 'SUCCESS', amountPaise: 210900, paymentDate: '2026-05-02', receiptNo: 'RCP-00001', creditAddedPaise: 0, creditUsedPaise: 0 }, receiptId: id(500), balanceDuePaise: 210900 }),
    });
    const user = userEvent.setup();
    await openStudent(user);
    await user.click(await screen.findByRole('button', { name: 'Pay Apr 2026' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Amount/)).toHaveValue('2109');
    await user.click(within(dialog).getByRole('button', { name: 'Record & Get Receipt' }));
    expect(await within(dialog).findByText('Payment Successful')).toBeInTheDocument();
    expect(within(dialog).getByText('RCP-00001')).toBeInTheDocument();
    expect(within(dialog).getByText(/Balance due after this payment/)).toHaveTextContent('₹2,109');
    const body = sent(calls, 'POST', '/payments/collect');
    expect(body).toMatchObject({ studentId: id(100), amountPaise: 210900, method: 'CASH', upTo: '2026-04' });
    expect(body.utr).toBeUndefined();
    const headers = api.request.mock.calls.find(([c]) => c.url === '/payments/collect')[0].headers;
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('asks only for the cash that is still needed after the advance credit', async () => {
    renderApp('/console/collect-fee', { ...studentApi, 'GET /fees/students/:id/ledger': () => ok({ ...ledger, creditBalancePaise: 100000 }) });
    const user = userEvent.setup();
    await openStudent(user);
    await user.click(await screen.findByRole('button', { name: 'Collect payment' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Amount/)).toHaveValue('3218');
  });

  it('keeps the same key when a failed request is retried unchanged', async () => {
    let attempts = 0;
    renderApp('/console/collect-fee', {
      ...studentApi,
      'POST /payments/collect': () => {
        attempts += 1;
        if (attempts === 1) throw apiError(503, 'SERVICE_UNAVAILABLE');
        return ok({ payment: { id: id(400), method: 'CASH', status: 'SUCCESS', amountPaise: 421800, paymentDate: '2026-05-02', receiptNo: 'RCP-00001' }, receiptId: id(500), balanceDuePaise: 0 });
      },
    });
    const user = userEvent.setup();
    await openStudent(user);
    await user.click(await screen.findByRole('button', { name: 'Collect payment' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Record & Get Receipt' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Record & Get Receipt' }));
    expect(await within(dialog).findByText('Payment Successful')).toBeInTheDocument();
    const keys = api.request.mock.calls.filter(([c]) => c.url === '/payments/collect').map(([c]) => c.headers['Idempotency-Key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('records a cheque only with a cheque number and says it is applied after clearance', async () => {
    const calls = renderApp('/console/collect-fee', {
      ...studentApi,
      'POST /payments/collect': () => ok({ payment: { id: id(400), method: 'CHEQUE', status: 'PENDING_CLEARANCE', amountPaise: 421800, paymentDate: '2026-05-02', receiptNo: null } }),
    });
    const user = userEvent.setup();
    await openStudent(user);
    await user.click(await screen.findByRole('button', { name: 'Collect payment' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Mode'), 'CHEQUE');
    const submit = within(dialog).getByRole('button', { name: 'Record cheque' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Cheque no/), '445566');
    await user.click(submit);
    expect(await within(dialog).findByText('Cheque recorded')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/payments/collect').cheque).toEqual({ number: '445566' });
  });

  it('shows a UPI QR for the amount, or points to Settings when no UPI ID is set', async () => {
    renderApp('/console/collect-fee', { ...studentApi, 'GET /payments/upi-qr': () => ok({ configured: false, uri: null }) });
    const user = userEvent.setup();
    await openStudent(user);
    await user.click(await screen.findByRole('button', { name: 'Collect payment' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Mode'), 'UPI');
    expect(await within(dialog).findByRole('link', { name: /Settings → Payments/ })).toHaveAttribute('href', '/console/settings?tab=payments');
  });

  it('lists payments and voids one with a reason; clears a pending cheque', async () => {
    const payments = [
      { id: id(401), method: 'CASH', status: 'SUCCESS', amountPaise: 210900, paymentDate: '2026-05-02', receiptNo: 'RCP-00001', receiptId: id(501), creditAddedPaise: 0, creditUsedPaise: 0 },
      { id: id(402), method: 'CHEQUE', status: 'PENDING_CLEARANCE', amountPaise: 100000, paymentDate: '2026-05-03', receiptNo: null, receiptId: null, cheque: { number: '998877' } },
      { id: id(403), method: 'CASH', status: 'VOIDED', amountPaise: 5000, paymentDate: '2026-05-01', receiptNo: 'RCP-00000', receiptId: id(500), void: { reason: 'Wrong student' } },
    ];
    const calls = renderApp('/console/collect-fee', {
      ...studentApi,
      'GET /payments/student/:id': () => ok(payments),
      'POST /payments/:id/void': () => ok({}),
      'POST /payments/:id/cheque/clear': () => ok({}),
    });
    const user = userEvent.setup();
    await openStudent(user);
    const list = await screen.findByRole('region', { name: 'Payments' });
    expect(within(list).getByText('VOIDED')).toBeInTheDocument();
    expect(within(list).getAllByRole('button', { name: /^Void payment/ })).toHaveLength(1);

    await user.click(within(list).getByRole('button', { name: 'Void payment RCP-00001' }));
    let dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Void payment' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/reason/i), 'Entered twice');
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', `/payments/${id(401)}/void`)).toEqual({ reason: 'Entered twice' }));

    await user.click(await within(list).findByRole('button', { name: 'Clear cheque 998877' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Apply cheque' }));
    await waitFor(() => expect(sent(calls, 'POST', `/payments/${id(402)}/cheque/clear`)).toMatchObject({ clearedDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }));
  });
});

describe('receipt pages', () => {
  const snapshot = {
    school: { name: 'Alpha Public School', address: 'Main Road', phone: '9876543210' },
    student: { name: 'Ishaan Mishra', admissionNo: 'DPS-0001', fatherName: 'Ravi Mishra', className: 'Class 1', sectionName: 'A' },
    academicYear: '2026-27',
    method: 'UPI',
    paymentDate: '2026-05-02',
    utr: 'UTR123',
    cheque: null,
    cashier: 'Admin',
    amountPaise: 250000,
    creditUsedPaise: 0,
    creditAddedPaise: 10000,
    settlement: [{ label: '2026-04', invoiceNo: 'INV-1', appliedPaise: 210900, lateFeeAddedPaise: 0, balanceAfterPaise: 0 }],
    balanceDuePaise: 0,
  };

  it('prints the receipt with its breakdown, and marks a voided one', async () => {
    renderApp(`/print/receipt/${id(500)}`, { 'GET /receipts/:id': () => ok({ id: id(500), receiptNo: 'RCP-00001', status: 'VOID', snapshot, verifyToken: 'abc.def' }) });
    const receipt = await screen.findByRole('article', { name: 'Fee receipt' });
    expect(within(receipt).getByText('Alpha Public School')).toBeInTheDocument();
    expect(within(receipt).getByText('#RCP-00001')).toBeInTheDocument();
    expect(within(receipt).getByText(/Apr 2026/)).toBeInTheDocument();
    expect(within(receipt).getByText(/Saved as advance credit/)).toBeInTheDocument();
    expect(within(receipt).getAllByText('VOID').length).toBeGreaterThan(0);
    expect(await within(receipt).findByAltText('QR code to verify this receipt')).toBeInTheDocument();
  });

  it('verifies a receipt publicly without student details, and refuses a bad code', async () => {
    renderApp('/verify/abc.def', {
      'GET /public/receipts/verify/abc.def': () => ok({ valid: true, status: 'VALID', receiptNo: 'RCP-00001', paymentDate: '2026-05-02', amountPaise: 250000, method: 'UPI', schoolName: 'Alpha Public School' }),
    });
    expect(await screen.findByText('This receipt is genuine')).toBeInTheDocument();
    expect(screen.getByText('₹2,500')).toBeInTheDocument();
    expect(screen.queryByText(/Ishaan/)).not.toBeInTheDocument();
  });

  it('shows a clear message when the code is not valid', async () => {
    renderApp('/verify/bad', {
      'GET /public/receipts/verify/bad': () => {
        throw apiError(404, 'NOT_FOUND');
      },
    });
    expect(await screen.findByText('We could not verify this receipt')).toBeInTheDocument();
  });
});

describe('Settings → Payments', () => {
  it('saves the UPI ID and receipt prefix', async () => {
    const calls = renderApp('/console/settings?tab=payments', {
      'GET /payments/settings': () => ok({ upiVpa: null, upiPayeeName: null, receiptPrefix: 'RCP' }),
      'PUT /payments/settings': ({ data }) => ok({ ...data }),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('School UPI ID'), 'school@okbank');
    await user.type(screen.getByLabelText('Name shown on the QR'), 'Alpha School');
    const prefix = screen.getByLabelText('Prefix');
    await user.clear(prefix);
    await user.type(prefix, 'ALP');
    await user.click(screen.getByRole('button', { name: 'Save payment settings' }));
    expect(await screen.findByText('Payment settings saved.')).toBeInTheDocument();
    expect(sent(calls, 'PUT', '/payments/settings')).toEqual({ upiVpa: 'school@okbank', upiPayeeName: 'Alpha School', receiptPrefix: 'ALP' });
  });
});
