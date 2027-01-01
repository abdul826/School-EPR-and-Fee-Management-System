import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { StudentFeeLedger } from '@/pages/console/fees/StudentFeeLedger';
import { api } from '@/api/client';
import { apiError, ok, routeApi } from '@/test/apiMock';
import { sessionPeriods } from '@/lib/money';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const id = (n) => String(n).padStart(24, '0');
const year = { id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true };
const heads = [
  { id: id(1), name: 'Tuition', isTransport: false, isOptional: false, spreadAnnually: false, newAdmissionConcessionOnly: false, isActive: true },
  { id: id(3), name: 'Transport', isTransport: true, isOptional: true, spreadAnnually: false, newAdmissionConcessionOnly: false, isActive: true },
];
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Admin', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () =>
    ok([
      { id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [] },
      { id: id(21), name: 'Class 2', order: 1, isActive: true, sections: [] },
    ]),
  'GET /fees/heads': () => ok(heads),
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

describe('Fee Generation page', () => {
  const summary = (over = {}) => ({ dryRun: true, academicYear: '2026-27', periods: ['2026-04'], students: 3, invoices: 9, alreadyBilled: 0, concessions: 3, grossPaise: 1_408_100, concessionPaise: 36_300, missingStructures: [], ...over });
  const batches = [
    { id: id(90), kind: 'BULK', status: 'COMPLETED', periods: ['2026-04', '2026-06'], counts: { invoices: 9 }, grossPaise: 1_408_100, createdAt: '2026-04-01T10:00:00Z', undoable: true },
    { id: id(91), kind: 'BULK', status: 'UNDONE', periods: ['2026-07'], counts: { invoices: 3 }, grossPaise: 600_000, createdAt: '2026-04-02T10:00:00Z', undoReason: 'Wrong due day', undoable: false },
    { id: id(92), kind: 'STUDENT', status: 'COMPLETED', periods: ['2026-08', '2027-03'], counts: { invoices: 8 }, grossPaise: 1_687_200, createdAt: '2026-04-03T10:00:00Z', undoable: false },
    { id: id(93), kind: 'BULK', status: 'INCOMPLETE', periods: ['2026-09'], counts: { invoices: 0 }, grossPaise: 0, createdAt: '2026-04-04T10:00:00Z', undoable: true },
  ];

  it('previews first, then generates the chosen months for the chosen classes', async () => {
    const calls = renderApp('/console/fee-generation', {
      'GET /fees/batches': () => ok(batches),
      'POST /fees/generate': ({ data }) => ok(data.dryRun ? summary({ missingStructures: ['Class 3'], alreadyBilled: 2 }) : { ...summary(), dryRun: false, batchId: id(95) }),
    });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Generate fees' });
    const generate = within(card).getByRole('button', { name: /^generate/i });
    expect(generate).toBeDisabled();
    await waitFor(() => expect(within(card).getByLabelText('To month').querySelectorAll('option')).toHaveLength(12));
    await user.selectOptions(within(card).getByLabelText('To month'), '2026-06');
    await user.click(within(card).getByLabelText('Class 1'));
    await user.click(within(card).getByRole('button', { name: 'Preview' }));
    const preview = await within(card).findByLabelText('Preview');
    expect(preview).toHaveTextContent('9 bills for 3 students — total ₹14,081');
    expect(preview).toHaveTextContent('₹363 is concession (3 entries)');
    expect(preview).toHaveTextContent('2 student-months were generated earlier');
    expect(preview).toHaveTextContent('No fee structure for: Class 3');
    expect(sent(calls, 'POST', '/fees/generate')).toEqual({ academicYearId: year.id, periodFrom: '2026-04', periodTo: '2026-06', dueDay: 10, classIds: [id(20)], dryRun: true });

    await user.click(within(card).getByRole('button', { name: 'Generate 9 bills' }));
    expect(await within(card).findByText(/Generated 9 bills for 3 students/)).toBeInTheDocument();
    expect(sent(calls, 'POST', '/fees/generate').dryRun).toBe(false);
  });

  it('refuses an end month before the start month and a bad due day without calling the server', async () => {
    const calls = renderApp('/console/fee-generation', { 'GET /fees/batches': () => ok([]) });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Generate fees' });
    await user.selectOptions(within(card).getByLabelText('From month'), '2026-08');
    await user.selectOptions(within(card).getByLabelText('To month'), '2026-05');
    await user.click(within(card).getByRole('button', { name: 'Preview' }));
    expect(await within(card).findByText('The end month cannot be before the start month.')).toBeInTheDocument();
    await user.selectOptions(within(card).getByLabelText('To month'), '2026-09');
    await user.clear(within(card).getByLabelText(/Due day/));
    await user.type(within(card).getByLabelText(/Due day/), '31');
    await user.click(within(card).getByRole('button', { name: 'Preview' }));
    expect(await within(card).findByText('Due day must be between 1 and 28.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/fees/generate')).toBe(false);
  });

  it('lists earlier generations and undoes one with a reason; undone and single-student ones cannot be undone', async () => {
    const calls = renderApp('/console/fee-generation', { 'GET /fees/batches': () => ok(batches), 'POST /fees/generate/:id/undo': () => ok({ ...batches[0], status: 'UNDONE' }) });
    const user = userEvent.setup();
    const history = await screen.findByRole('region', { name: 'Generations' });
    expect(within(history).getByText('Undone')).toBeInTheDocument();
    expect(within(history).getByText('Undone: Wrong due day')).toBeInTheDocument();
    expect(within(history).getByText('One student')).toBeInTheDocument();
    expect(within(history).getByText('Incomplete')).toBeInTheDocument();
    expect(within(history).getByText(/The run stopped before finishing/)).toBeInTheDocument();
    expect(within(history).getAllByRole('button', { name: /^Undo/ })).toHaveLength(2);
    await user.click(within(history).getByRole('button', { name: 'Undo Apr 2026 – Jun 2026' }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Undo generation' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/reason/i), 'Wrong fees');
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', `/fees/generate/${id(90)}/undo`)).toEqual({ reason: 'Wrong fees' }));
  });

  it('explains why an undo is blocked', async () => {
    renderApp('/console/fee-generation', {
      'GET /fees/batches': () => ok([batches[0]]),
      'POST /fees/generate/:id/undo': () => {
        throw apiError(409, 'UNDO_BLOCKED', ['2 bill(s) already have a payment']);
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Undo Apr 2026 – Jun 2026' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/reason/i), 'Try it');
    await user.click(within(dialog).getByRole('button', { name: 'Undo generation' }));
    expect(await within(dialog).findByText(/2 bill\(s\) already have a payment/)).toBeInTheDocument();
  });
});

describe('student fee ledger', () => {
  const bill = (over) => ({
    id: id(200),
    invoiceNo: 'INV-2026-27-000001',
    kind: 'MONTHLY',
    billingPeriod: '2026-04',
    dueDate: '2026-04-10',
    lines: [{ headName: 'Tuition', type: 'REGULAR', amountPaise: 210900 }, { headName: 'Transport', type: 'REGULAR', amountPaise: 110000 }],
    grossPaise: 320900,
    concessionPaise: 0,
    netPaise: 320900,
    paidPaise: 0,
    balancePaise: 320900,
    status: 'UNPAID',
    locked: false,
    lateFee: { daysLate: 0, lateFeePaise: 0 },
    concessions: [],
    ...over,
  });
  const ledger = {
    student: { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-2026-0001', className: 'Class 1', sectionName: 'A' },
    academicYear: { id: year.id, name: year.name },
    upTo: '2026-06',
    items: [
      bill({ id: id(201), paidPaise: 100000, balancePaise: 0, concessionPaise: 220900, netPaise: 100000, status: 'PAID', locked: true, concessions: [{ id: id(300), type: 'WRITE_OFF', amountPaise: 220900, reason: 'Hardship', revoked: false }] }),
      bill({ id: id(202), invoiceNo: 'INV-2026-27-000002', billingPeriod: '2026-05', lateFee: { daysLate: 30, lateFeePaise: 5000 } }),
      bill({ id: id(203), invoiceNo: 'INV-2026-27-000003', kind: 'EXTRA', billingPeriod: '2026-06', lines: [{ headName: 'Tie / Belt', type: 'EXTRA', amountPaise: 35000 }], grossPaise: 35000, netPaise: 35000, balancePaise: 35000 }),
    ],
    totals: { billedPaise: 676800, concessionPaise: 220900, paidPaise: 100000, balancePaise: 355900, lateFeePaise: 5000, outstandingPaise: 355900 },
    creditBalancePaise: 0,
  };

  function renderLedger(extra) {
    const calls = routeApi(api, { ...base, 'GET /fees/students/:id/ledger': () => ok(ledger), ...extra });
    render(
      <Provider store={createStore()}>
        <StudentFeeLedger studentId={id(100)} />
      </Provider>
    );
    return calls;
  }

  it('shows totals, bills, lock, late fee and hand-made concessions', async () => {
    renderLedger();
    const section = await screen.findByRole('region', { name: /Fees · 2026-27/ });
    expect(within(section).getByText('Billed till Jun 2026').closest('div')).toHaveTextContent('₹6,768');
    expect(within(section).getByText('Remaining').closest('div')).toHaveTextContent('₹3,559');
    expect(within(section).getByText(/Late fee accrued so far: ₹50/)).toBeInTheDocument();
    expect(within(section).getByText('Locked')).toBeInTheDocument();
    expect(within(section).getByText(/Written off ₹2,209 — Hardship/)).toBeInTheDocument();
    expect(within(section).getByText('Tie / Belt')).toBeInTheDocument();
    // Cancel is offered only on bills without a payment.
    expect(within(section).queryByRole('button', { name: 'Cancel bill INV-2026-27-000001' })).not.toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Cancel bill INV-2026-27-000002' })).toBeInTheDocument();
  });

  it('adds an extra charge as a separate bill', async () => {
    const calls = renderLedger({ 'POST /fees/extra-charges': () => ok({ id: id(210), invoiceNo: 'INV-2026-27-000009' }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /add charge/i }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Add charge' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Charge for/), 'Registration fee');
    await user.type(within(dialog).getByLabelText(/Amount/), '500');
    await user.selectOptions(within(dialog).getByLabelText('Fee head (optional)'), id(1));
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', '/fees/extra-charges')).toEqual({ studentId: id(100), description: 'Registration fee', amountPaise: 50000, feeHeadId: id(1) }));
  });

  it('writes off the whole balance, or a percentage, with a reason', async () => {
    const calls = renderLedger({ 'POST /fees/invoices/:id/concessions': () => ok({ id: id(310), amountPaise: 1 }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Write off or concession for May 2026' }));
    let dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Write off' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Reason/), 'Family in hardship');
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', `/fees/invoices/${id(202)}/concessions`)).toEqual({ type: 'WRITE_OFF', reason: 'Family in hardship' }));

    await user.click(await screen.findByRole('button', { name: 'Write off or concession for May 2026' }));
    dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Type'), 'MANUAL');
    await user.selectOptions(within(dialog).getByLabelText('How much'), 'PERCENT');
    await user.type(within(dialog).getByLabelText(/Percentage/), '12.5');
    await user.type(within(dialog).getByLabelText(/Reason/), 'Merit');
    await user.click(within(dialog).getByRole('button', { name: 'Give concession' }));
    await waitFor(() => expect(sent(calls, 'POST', `/fees/invoices/${id(202)}/concessions`)).toEqual({ type: 'MANUAL', reason: 'Merit', percentBp: 1250 }));
  });

  it('reverses a hand-made concession and cancels an unpaid bill, each with a reason', async () => {
    const calls = renderLedger({ 'POST /fees/concessions/:id/revoke': () => ok({ revoked: true }), 'POST /fees/invoices/:id/cancel': () => ok({ cancelled: true }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reverse write-off of ₹2,209' }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Reason/), 'Entered by mistake');
    await user.click(within(dialog).getByRole('button', { name: 'Reverse' }));
    await waitFor(() => expect(sent(calls, 'POST', `/fees/concessions/${id(300)}/revoke`)).toEqual({ reason: 'Entered by mistake' }));

    await user.click(await screen.findByRole('button', { name: 'Cancel bill INV-2026-27-000003' }));
    dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Reason/), 'Charged by mistake');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel bill' }));
    await waitFor(() => expect(sent(calls, 'POST', `/fees/invoices/${id(203)}/cancel`)).toEqual({ reason: 'Charged by mistake' }));
  });

  it('regenerates without transport after a preview that shows the change', async () => {
    const result = { dryRun: true, replaced: 8, created: 0, lockedPeriods: ['2026-04'], emptyPeriods: [], cancelledPeriods: ['2027-03'], beforePaise: 2_567_200, afterPaise: 1_687_200 };
    const calls = renderLedger({ 'POST /fees/generate/student': ({ data }) => ok({ ...result, dryRun: data.dryRun }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /regenerate fees/i }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Regenerate' });
    expect(submit).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText('From month'), '2026-08');
    await user.click(within(dialog).getByLabelText('Transport'));
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));
    const preview = await within(dialog).findByLabelText('Preview');
    expect(preview).toHaveTextContent('8 bill(s) replaced, 0 new. Before ₹25,672 → after ₹16,872.');
    expect(preview).toHaveTextContent('Not touched (payment or write-off): Apr 2026');
    expect(preview).toHaveTextContent('Unpaid bills cancelled, nothing left to charge: Mar 2027');
    expect(sent(calls, 'POST', '/fees/generate/student')).toEqual({ studentId: id(100), academicYearId: year.id, periodFrom: '2026-08', periodTo: '2027-03', excludedFeeHeadIds: [id(3)], dryRun: true });
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', '/fees/generate/student').dryRun).toBe(false));
  });
});

describe('sessionPeriods', () => {
  it('lists the 12 months of a session across the year end', () => {
    expect(sessionPeriods('2026-04-01')).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']);
  });
});
