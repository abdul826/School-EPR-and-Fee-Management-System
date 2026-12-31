import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { api } from '@/api/client';
import { ok, routeApi } from '@/test/apiMock';
import { formatPeriod, splitAnnual } from '@/lib/money';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const id = (n) => String(n).padStart(24, '0');
const year = { id: id(10), name: '2026-27', startYear: 2026, isCurrent: true };
const heads = [
  { id: id(1), name: 'Tuition', isTransport: false, isOptional: false, spreadAnnually: false, newAdmissionConcessionOnly: false, isActive: true },
  { id: id(2), name: 'Lab Fee', isTransport: false, isOptional: false, spreadAnnually: true, newAdmissionConcessionOnly: false, isActive: true },
  { id: id(3), name: 'Transport', isTransport: true, isOptional: true, spreadAnnually: false, newAdmissionConcessionOnly: false, isActive: true },
  { id: id(4), name: 'New Admission Discount', isTransport: false, isOptional: false, spreadAnnually: false, newAdmissionConcessionOnly: true, isActive: true },
];
const structure = {
  id: id(50),
  academicYearId: year.id,
  academicYear: '2026-27',
  classId: id(20),
  className: 'Class 1',
  items: [{ feeHeadId: id(1), headName: 'Tuition', amountPaise: 100000, spread: false, isTransport: false, isOptional: false, newAdmissionConcessionOnly: false, percentBp: null, installmentsPaise: Array(12).fill(100000) }],
  totals: { monthlyPaise: Array(12).fill(100000), annualPaise: 1_200_000 },
};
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
  'GET /fees/structures': () => ok([structure]),
  'GET /transport/stoppages': () => ok([{ id: id(70), name: 'Main Road', busId: null, defaultMonthlyFeePaise: 80000, isActive: true }]),
};

function renderAt(path, extra) {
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
const sent = (calls, method, url) => calls.filter((c) => c.method === method && c.url === url).at(-1)?.data;

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
});

describe('money helpers', () => {
  it('splits like the server: ₹2,500 → four months of ₹209, eight of ₹208, Σ exact', () => {
    const parts = splitAnnual(250000);
    expect(parts.slice(0, 5)).toEqual([20900, 20900, 20900, 20900, 20800]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(250000);
    for (let rupees = 1; rupees <= 3000; rupees += 1) expect(splitAnnual(rupees * 100).reduce((a, b) => a + b, 0)).toBe(rupees * 100);
  });

  it('names months', () => {
    expect(formatPeriod('2026-04')).toBe('Apr 2026');
  });
});

describe('Fee Setup', () => {
  it('shows heads with their flags and the class structures with totals', async () => {
    renderAt('/console/fee-setup');
    const headsCard = await screen.findByRole('region', { name: 'Fee heads' });
    expect(within(headsCard).getByText('Transport').closest('li')).toHaveTextContent('Optional');
    expect(within(headsCard).getByText('Lab Fee').closest('li')).toHaveTextContent('Spread /12');
    expect(within(headsCard).getByText('New Admission Discount').closest('li')).toHaveTextContent('New admissions concession');
    const structures = screen.getByRole('region', { name: 'Fee structures' });
    expect(await within(structures).findByText('Class 1 Fees 2026-27')).toBeInTheDocument();
    expect(within(structures).getByText(/₹1,000\/mo \(mandatory\) · 1 item\(s\) · ₹12,000 a year/)).toBeInTheDocument();
  });

  it('adds a fee head with its flags', async () => {
    const calls = renderAt('/console/fee-setup', { 'POST /fees/heads': () => ok({ ...heads[0], id: id(9), name: 'Exam Fee' }) });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Fee heads' });
    await user.type(within(card).getByLabelText('New fee head'), 'Exam Fee');
    await user.click(within(card).getByLabelText(/Spread across 12 months/));
    await user.click(within(card).getByRole('button', { name: 'Add fee head' }));
    await waitFor(() => expect(sent(calls, 'POST', '/fees/heads')).toEqual({ name: 'Exam Fee', isTransport: false, spreadAnnually: true, newAdmissionConcessionOnly: false }));
  });

  it('removes a head by deactivating it', async () => {
    const calls = renderAt('/console/fee-setup', { 'PATCH /fees/heads/:id': () => ok({ ...heads[0], isActive: false }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Remove Tuition' }));
    await waitFor(() => expect(sent(calls, 'PATCH', `/fees/heads/${id(1)}`)).toEqual({ isActive: false }));
  });

  it('builds a structure: monthly hint for a spread head, concession percentage and transport fallback, exact payload', async () => {
    const calls = renderAt('/console/fee-setup', { 'PUT /fees/structures': () => ok({ ...structure, id: id(51), className: 'Class 2' }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /new structure/i }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^class\b/i), id(21));

    await user.selectOptions(within(dialog).getByLabelText('Fee head 1'), id(1));
    await user.type(within(dialog).getByLabelText('Amount for item 1'), '1000');
    await user.click(within(dialog).getByRole('button', { name: /add item/i }));
    await user.selectOptions(within(dialog).getByLabelText('Fee head 2'), id(2));
    await user.type(within(dialog).getByLabelText('Amount for item 2'), '2500');
    expect(within(dialog).getByText('≈ ₹209/mo')).toBeInTheDocument();
    expect(within(dialog).getByText(/Monthly total: ₹1,209/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /add item/i }));
    await user.selectOptions(within(dialog).getByLabelText('Fee head 3'), id(3));
    await user.type(within(dialog).getByLabelText('Amount for item 3'), '800');
    await user.click(within(dialog).getByRole('button', { name: /add item/i }));
    await user.selectOptions(within(dialog).getByLabelText('Fee head 4'), id(4));
    await user.selectOptions(within(dialog).getByLabelText('Concession type for item 4'), 'PERCENT');
    await user.type(within(dialog).getByLabelText('Percent for item 4'), '10');
    expect(within(dialog).getByText(/Monthly total: ₹1,209/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Save structure' }));
    await waitFor(() =>
      expect(sent(calls, 'PUT', '/fees/structures')).toEqual({
        academicYearId: year.id,
        classId: id(21),
        items: [
          { feeHeadId: id(1), amountPaise: 100000, spread: false, newAdmissionConcessionOnly: false },
          { feeHeadId: id(2), amountPaise: 250000, spread: true, newAdmissionConcessionOnly: false },
          { feeHeadId: id(3), amountPaise: 80000 },
          { feeHeadId: id(4), amountPaise: 0, newAdmissionConcessionOnly: true, percentBp: 1000 },
        ],
      })
    );
  });

  it('edits an existing structure with its current items and keeps the class fixed', async () => {
    const calls = renderAt('/console/fee-setup', { 'PUT /fees/structures': () => ok(structure) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit Class 1 fees' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^class\b/i)).toBeDisabled();
    const amount = within(dialog).getByLabelText('Amount for item 1');
    expect(amount).toHaveValue('1000');
    await user.clear(amount);
    await user.type(amount, '1100.50');
    await user.click(within(dialog).getByRole('button', { name: 'Save structure' }));
    await waitFor(() => expect(sent(calls, 'PUT', '/fees/structures').items[0]).toMatchObject({ feeHeadId: id(1), amountPaise: 110050 }));
  });

  it('shows a row error instead of sending an invalid amount', async () => {
    const calls = renderAt('/console/fee-setup');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /new structure/i }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^class\b/i), id(21));
    await user.selectOptions(within(dialog).getByLabelText('Fee head 1'), id(1));
    await user.type(within(dialog).getByLabelText('Amount for item 1'), '12x');
    await user.click(within(dialog).getByRole('button', { name: 'Save structure' }));
    expect(await within(dialog).findByText(/Row 1: enter the amount/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('bulk setup applies the same items to the chosen classes and reports skipped ones', async () => {
    const calls = renderAt('/console/fee-setup', { 'POST /fees/structures/bulk': () => ok({ created: ['Class 2'], updated: [], skipped: ['Class 1'] }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Bulk setup' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText('Class 1'));
    await user.click(within(dialog).getByLabelText('Class 2'));
    await user.selectOptions(within(dialog).getByLabelText('Fee head 1'), id(1));
    await user.type(within(dialog).getByLabelText('Amount for item 1'), '900');
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 2 classes' }));
    await waitFor(() => expect(sent(calls, 'POST', '/fees/structures/bulk')).toMatchObject({ academicYearId: year.id, classIds: [id(20), id(21)], overwrite: false, items: [{ feeHeadId: id(1), amountPaise: 90000 }] }));
    expect(await within(dialog).findByText(/1 created, 0 updated, skipped \(already set up\): Class 1/)).toBeInTheDocument();
  });

  it('Update Transport Fees previews first, then applies', async () => {
    const calls = renderAt('/console/fee-setup', {
      'POST /fees/transport/bulk-update': ({ data }) => ok(data.dryRun ? { dryRun: true, matchedStudents: 12, matchedStoppages: 2, updatedStudents: 0, updatedStoppages: 0 } : { dryRun: false, matchedStudents: 12, matchedStoppages: 2, updatedStudents: 12, updatedStoppages: 2 }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Update Transport Fees' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Update fees' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Old fee/), '800');
    await user.type(within(dialog).getByLabelText(/New fee/), '900');
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));
    expect(await within(dialog).findByText(/12 student\(s\) pay ₹800 and would move to ₹900/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Update fees' }));
    expect(await within(dialog).findByText(/Updated 12 student\(s\) and 2 stoppage fee/)).toBeInTheDocument();
    expect(calls.filter((c) => c.url === '/fees/transport/bulk-update').map((c) => c.data)).toEqual([
      { oldFeePaise: 80000, newFeePaise: 90000, dryRun: true },
      { oldFeePaise: 80000, newFeePaise: 90000, dryRun: false },
    ]);
  });
});

describe('Settings → Fee policies', () => {
  const policies = { lateFee: { enabled: false, perDayPaise: 0, graceDays: 0, maxCapPaise: 0 }, midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL', headOverrides: [] } };

  it('keeps the late fee off until switched on, then needs an amount and a cap', async () => {
    const calls = renderAt('/console/settings?tab=fees', { 'GET /fees/policies': () => ok(policies), 'PUT /fees/policies': ({ data }) => ok(data) });
    const user = userEvent.setup();
    await screen.findByRole('region', { name: 'Late fee' });
    expect(screen.queryByLabelText(/Late fee per day/)).not.toBeInTheDocument();
    await user.click(screen.getByLabelText(/Charge a late fee/));
    await user.type(screen.getByLabelText(/Late fee per day/), '10');
    await user.clear(screen.getByLabelText('Grace days'));
    await user.type(screen.getByLabelText('Grace days'), '3');
    await user.type(screen.getByLabelText(/Maximum late fee/), '500');
    expect(screen.getByText(/₹10 per day after 3 grace day\(s\), never more than ₹500 per bill/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /save fee policies/i }));
    await waitFor(() => expect(sent(calls, 'PUT', '/fees/policies').lateFee).toEqual({ enabled: true, perDayPaise: 1000, graceDays: 3, maxCapPaise: 50000 }));
    expect(await screen.findByText(/Fee policies saved/)).toBeInTheDocument();
  });

  it('saves the mid-session default and a per-head rule', async () => {
    const calls = renderAt('/console/settings?tab=fees', { 'GET /fees/policies': () => ok(policies), 'PUT /fees/policies': ({ data }) => ok(data) });
    const user = userEvent.setup();
    await screen.findByRole('region', { name: 'Mid-session admission' });
    await user.selectOptions(screen.getByLabelText('School default'), 'PRORATED');
    await user.click(screen.getByRole('button', { name: /add rule/i }));
    await user.selectOptions(screen.getByLabelText('Fee head 1'), id(2));
    await user.selectOptions(screen.getByLabelText('Rule for head 1'), 'REMAINING_MONTHS');
    await user.click(screen.getByRole('button', { name: /save fee policies/i }));
    await waitFor(() => expect(sent(calls, 'PUT', '/fees/policies').midSessionAdmission).toEqual({ defaultPolicy: 'PRORATED', headOverrides: [{ feeHeadId: id(2), policy: 'REMAINING_MONTHS' }] }));
  });

  it('shows the server message when the policy is refused', async () => {
    renderAt('/console/settings?tab=fees', {
      'GET /fees/policies': () => ok({ ...policies, lateFee: { enabled: true, perDayPaise: 1000, graceDays: 0, maxCapPaise: 5000 } }),
      'PUT /fees/policies': () => {
        throw Object.assign(new Error('VALIDATION_ERROR'), { response: { status: 400, data: { success: false, error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ path: 'lateFee.maxCapPaise', message: 'A maximum late fee is required' }] } } } });
      },
    });
    const user = userEvent.setup();
    await screen.findByRole('region', { name: 'Late fee' });
    await user.click(screen.getByRole('button', { name: /save fee policies/i }));
    expect(await screen.findByText('A maximum late fee is required')).toBeInTheDocument();
  });
});
