import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const base = (role = 'SCHOOL_SUPER_ADMIN') => ({
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', primaryColor: '#0f766e', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Asha', role, mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok([{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [] }]),
});
const sent = (calls, method, url) => calls.filter((c) => c.method === method && c.url === url).at(-1)?.data;

function renderApp(path, role, extra) {
  const calls = routeApi(api, { ...base(role), ...extra });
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
afterEach(() => {
  delete window.Razorpay;
});

const status = (over) => ({ connected: false, strategy: null, mode: 'test', accountId: null, keyId: null, onlinePaymentsEnabled: false, oauthAvailable: false, webhookPath: '/api/v1/webhooks/razorpay', webhookEvents: ['payment.captured', 'payment.failed', 'order.paid', 'refund.processed'], ...over });
const connected = status({ connected: true, strategy: 'DEV_TEST_KEYS', accountId: 'acc_SchoolA0001', keyId: 'rzp_test_AbCdEf123456' });

describe('Settings → Payment Gateway', () => {
  it('is only for the School Super Admin', async () => {
    renderApp('/console/settings?tab=gateway', 'SCHOOL_ADMIN');
    await screen.findByRole('tablist', { name: 'Settings sections' });
    expect(screen.queryByRole('tab', { name: 'Payment Gateway' })).not.toBeInTheDocument();
  });

  it('connects test keys, shows the connection without any secret, and reports what Razorpay rejected', async () => {
    let current = status();
    const calls = renderApp('/console/settings?tab=gateway', 'SCHOOL_SUPER_ADMIN', {
      'GET /integrations/razorpay': () => ok(current),
      'PUT /integrations/razorpay': ({ data }) => {
        if (data.keySecret === 'wrong-secret') throw apiError(400, 'VALIDATION_ERROR', [{ path: 'keySecret', message: 'Razorpay did not accept these keys. Check the Key Id and Key Secret.' }]);
        current = connected;
        return ok(current);
      },
    });
    const user = userEvent.setup();
    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    expect(screen.getByText('Test mode')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Key Id'), 'rzp_test_AbCdEf123456');
    await user.type(screen.getByLabelText('Key Secret'), 'wrong-secret');
    await user.type(screen.getByLabelText('Account Id'), 'acc_SchoolA0001');
    await user.type(screen.getByLabelText('Webhook secret'), 'webhook-secret-1');
    await user.click(screen.getByRole('button', { name: 'Connect with test keys' }));
    expect(await screen.findByText(/did not accept these keys/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Key Secret'));
    await user.type(screen.getByLabelText('Key Secret'), 'secret-for-tests-1');
    await user.click(screen.getByRole('button', { name: 'Connect with test keys' }));
    expect(await screen.findByText('Razorpay is connected.')).toBeInTheDocument();
    expect(sent(calls, 'PUT', '/integrations/razorpay')).toEqual({ keyId: 'rzp_test_AbCdEf123456', keySecret: 'secret-for-tests-1', webhookSecret: 'webhook-secret-1', accountId: 'acc_SchoolA0001' });
    const card = screen.getByRole('region', { name: 'Razorpay connection' });
    expect(within(card).getByText('acc_SchoolA0001')).toBeInTheDocument();
    expect(within(card).getByText('Connected')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('secret-for-tests-1');
    expect(screen.queryByLabelText('Key Secret')).not.toBeInTheDocument();
  });

  it('turns online payments on and off, shows the webhook details, and checks pending payments', async () => {
    let current = connected;
    const calls = renderApp('/console/settings?tab=gateway', 'SCHOOL_SUPER_ADMIN', {
      'GET /integrations/razorpay': () => ok(current),
      'PUT /integrations/razorpay/online': ({ data }) => {
        current = { ...current, onlinePaymentsEnabled: data.enabled };
        return ok(current);
      },
      'POST /integrations/razorpay/reconcile': () => ok({ checked: 3, settled: 1, expired: 1, refundsBooked: 0, errors: 0 }),
    });
    const user = userEvent.setup();
    const toggle = await screen.findByRole('checkbox', { name: /Let parents pay fees online/ });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(sent(calls, 'PUT', '/integrations/razorpay/online')).toEqual({ enabled: true }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Let parents pay fees online/ })).toBeChecked());
    const hook = screen.getByRole('region', { name: 'Webhook' });
    expect(within(hook).getByText(/\/api\/v1\/webhooks\/razorpay$/)).toBeInTheDocument();
    expect(within(hook).getByText(/payment\.captured, payment\.failed, order\.paid, refund\.processed/)).toBeInTheDocument();
    await user.click(within(hook).getByRole('button', { name: /Check pending payments now/ }));
    expect(await screen.findByText('Checked 3 pending order(s): 1 payment(s) added, 1 expired, 0 refund(s) booked.')).toBeInTheDocument();
  });

  it('disconnects only after a confirmation, and cannot switch online payments on while not connected', async () => {
    let current = connected;
    const calls = renderApp('/console/settings?tab=gateway', 'SCHOOL_SUPER_ADMIN', {
      'GET /integrations/razorpay': () => ok(current),
      'DELETE /integrations/razorpay': () => {
        current = status();
        return ok(current);
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Disconnect Razorpay/ }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Yes, disconnect' }));
    expect(await screen.findByText('Razorpay is disconnected.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Let parents pay fees online/ })).toBeDisabled();
  });

  it('starts the Razorpay login when the platform offers it, and explains a failed return', async () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, assign, origin: original.origin } });
    try {
      renderApp('/console/settings?tab=gateway&error=LIVE_MODE_BLOCKED', 'SCHOOL_SUPER_ADMIN', {
        'GET /integrations/razorpay': () => ok(status({ oauthAvailable: true })),
        'GET /integrations/razorpay/connect': () => ok({ url: 'https://auth.razorpay.com/authorize?state=x' }),
      });
      const user = userEvent.setup();
      expect(await screen.findByText('Live Razorpay is not allowed yet. Use test mode.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Connect with Razorpay' }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://auth.razorpay.com/authorize?state=x'));
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });
});

describe('Parent portal → Fees & receipts', () => {
  const children = [
    { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001', className: 'Class 1', sectionName: 'A', outstandingPaise: 300000, payNowPaise: 300000, creditBalancePaise: 0 },
    { id: id(101), name: 'Diya Mishra', admissionNo: 'DPS-0002', className: 'Class 3', sectionName: 'B', outstandingPaise: 0, payNowPaise: 0, creditBalancePaise: 5000 },
  ];
  const bill = { id: id(200), kind: 'MONTHLY', billingPeriod: '2026-04', dueDate: '2026-04-10', status: 'UNPAID', balancePaise: 300000, lines: [{ headName: 'Tuition' }] };
  const portal = (online = true) => ({
    'GET /portal/online': () => ok({ enabled: online }),
    'GET /portal/children': () => ok(children),
    'GET /portal/children/:id/fees': () => ok({ items: [bill], totals: {} }),
    'GET /portal/children/:id/payments': () => ok([{ id: id(400), method: 'CASH', status: 'SUCCESS', amountPaise: 100000, paymentDate: '2026-04-15', receiptId: id(500), receiptNo: 'RCP-00001' }]),
  });
  const order = { intentId: id(300), orderId: 'order_Abc123456', keyId: 'rzp_test_AbCdEf123456', amountPaise: 300000, currency: 'INR', studentName: 'Ishaan Mishra', schoolName: 'Alpha Public School' };

  /** A stand-in for Razorpay Checkout that lets the test decide what the parent does in the window. */
  function stubCheckout() {
    const box = { options: null, open: vi.fn(), handlers: {} };
    window.Razorpay = vi.fn(function Razorpay(options) {
      box.options = options;
      this.open = box.open;
      this.on = (event, fn) => {
        box.handlers[event] = fn;
      };
    });
    return box;
  }

  it('shows each child with what is due, the bills, payments and a receipt link', async () => {
    renderApp('/portal/fees', 'PARENT', portal());
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    expect(within(card).getByText('₹3,000')).toBeInTheDocument();
    expect(await within(card).findByText('Apr 2026')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Receipt RCP-00001' })).toHaveAttribute('href', `/api/v1/portal/receipts/${id(500)}/pdf`);
    const other = screen.getByRole('region', { name: 'Fees of Diya Mishra' });
    expect(within(other).getByText('No fees are due. 🎉')).toBeInTheDocument();
    expect(within(other).getByText('Advance credit ₹50')).toBeInTheDocument();
    expect(within(other).queryByRole('button', { name: /Pay/ })).not.toBeInTheDocument();
  });

  it('asks the server for the order (never sends an amount), opens Checkout, confirms the payment and offers the receipt', async () => {
    const box = stubCheckout();
    const calls = renderApp('/portal/fees', 'PARENT', {
      ...portal(),
      'POST /payments/online/orders': () => ok(order),
      'POST /payments/online/verify': () => ok({ payment: { amountPaise: 300000 }, receiptId: id(501), balanceDuePaise: 0 }),
    });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    await user.click(within(card).getByRole('button', { name: 'Pay ₹3,000 online' }));
    await waitFor(() => expect(box.open).toHaveBeenCalled());
    expect(sent(calls, 'POST', '/payments/online/orders')).toEqual({ studentId: id(100) });
    expect(box.options).toMatchObject({ key: order.keyId, order_id: order.orderId, amount: 300000, currency: 'INR', name: 'Alpha Public School', description: 'Fees of Ishaan Mishra' });

    await box.options.handler({ razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_Xyz1234567', razorpay_signature: 'sig' });
    expect(await within(card).findByText(/Payment of ₹3,000 received/)).toBeInTheDocument();
    expect(sent(calls, 'POST', '/payments/online/verify')).toEqual({ razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_Xyz1234567', razorpay_signature: 'sig' });
    expect(within(card).getByRole('link', { name: 'Download receipt' })).toHaveAttribute('href', `/api/v1/portal/receipts/${id(501)}/pdf`);
  });

  it('keeps the confirmation and the receipt even though the amount due drops to zero at once', async () => {
    const box = stubCheckout();
    let paidNow = false;
    renderApp('/portal/fees', 'PARENT', {
      ...portal(),
      'GET /portal/children': () => ok(paidNow ? [{ ...children[0], outstandingPaise: 0, payNowPaise: 0 }, children[1]] : children),
      'POST /payments/online/orders': () => ok(order),
      'POST /payments/online/verify': () => {
        paidNow = true;
        return ok({ payment: { amountPaise: 300000 }, receiptId: id(503), balanceDuePaise: 0 });
      },
    });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    await user.click(within(card).getByRole('button', { name: 'Pay ₹3,000 online' }));
    await waitFor(() => expect(box.open).toHaveBeenCalled());
    await box.options.handler({ razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_Xyz1234567', razorpay_signature: 'sig' });
    await waitFor(() => expect(within(card).queryByRole('button', { name: /Pay/ })).not.toBeInTheDocument());
    expect(within(card).getByText(/Payment of ₹3,000 received/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Download receipt' })).toHaveAttribute('href', `/api/v1/portal/receipts/${id(503)}/pdf`);
    expect(within(card).getByText('₹0')).toBeInTheDocument();
  });

  it('asks only for what is needed after the advance credit, and explains when the credit covers everything', async () => {
    renderApp('/portal/fees', 'PARENT', { ...portal(), 'GET /portal/children': () => ok([{ ...children[0], payNowPaise: 200000, creditBalancePaise: 100000 }, { ...children[1], id: id(102), name: 'Covered Child', outstandingPaise: 50000, payNowPaise: 0 }]) });
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    expect(within(card).getByRole('button', { name: 'Pay ₹2,000 online' })).toBeInTheDocument();
    const covered = screen.getByRole('region', { name: 'Fees of Covered Child' });
    expect(within(covered).getByText(/advance credit covers these fees/)).toBeInTheDocument();
    expect(within(covered).queryByRole('button', { name: /Pay/ })).not.toBeInTheDocument();
  });

  it('does not claim success when the payment could not be confirmed, and tells the parent not to pay twice', async () => {
    const box = stubCheckout();
    renderApp('/portal/fees', 'PARENT', {
      ...portal(),
      'POST /payments/online/orders': () => ok(order),
      'POST /payments/online/verify': () => {
        throw apiError(409, 'PAYMENT_NOT_CAPTURED');
      },
    });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    await user.click(within(card).getByRole('button', { name: 'Pay ₹3,000 online' }));
    await waitFor(() => expect(box.open).toHaveBeenCalled());
    await box.options.handler({ razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_Xyz1234567', razorpay_signature: 'sig' });
    expect(await within(card).findByText(/Please do not pay again/)).toBeInTheDocument();
    expect(within(card).queryByText(/received/)).not.toBeInTheDocument();
  });

  it('checks with the server when Checkout is closed, and is honest if nothing was paid', async () => {
    const box = stubCheckout();
    let intentStatus = 'CREATED';
    renderApp('/portal/fees', 'PARENT', {
      ...portal(),
      'POST /payments/online/orders': () => ok(order),
      'GET /payments/online/intents/:id': () => ok({ id: order.intentId, status: intentStatus, receiptId: intentStatus === 'PAID' ? id(502) : null }),
    });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    await user.click(within(card).getByRole('button', { name: 'Pay ₹3,000 online' }));
    await waitFor(() => expect(box.open).toHaveBeenCalled());
    await box.options.modal.ondismiss();
    expect(await within(card).findByText(/The payment was not completed/)).toBeInTheDocument();

    intentStatus = 'PAID';
    await user.click(within(card).getByRole('button', { name: 'Pay ₹3,000 online' }));
    await waitFor(() => expect(box.open).toHaveBeenCalledTimes(2));
    await box.options.modal.ondismiss();
    expect(await within(card).findByText(/Payment of ₹3,000 received/)).toBeInTheDocument();
  });

  it('shows the server message when an order cannot be made, and offers no online button when the school has not enabled it', async () => {
    stubCheckout();
    renderApp('/portal/fees', 'PARENT', {
      ...portal(),
      'POST /payments/online/orders': () => {
        throw apiError(409, 'ONLINE_PAYMENTS_OFF');
      },
    });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    await user.click(within(card).getByRole('button', { name: 'Pay ₹3,000 online' }));
    expect(await within(card).findByText('ONLINE_PAYMENTS_OFF')).toBeInTheDocument();
  });

  it('asks the parent to pay at the school when online payments are off', async () => {
    renderApp('/portal/fees', 'PARENT', portal(false));
    const card = await screen.findByRole('region', { name: 'Fees of Ishaan Mishra' });
    expect(within(card).getByText('Please pay the fees at the school office.')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /online/ })).not.toBeInTheDocument();
  });

  it('is for parents only', async () => {
    renderApp('/portal/fees', 'SCHOOL_ADMIN', portal());
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Fees & receipts' })).not.toBeInTheDocument());
  });
});

describe('staff: refunds and the online report', () => {
  const payments = [
    { id: id(401), method: 'RAZORPAY', status: 'SUCCESS', amountPaise: 200000, paymentDate: '2026-05-02', receiptNo: 'RCP-00007', receiptId: id(507), creditAddedPaise: 0, creditUsedPaise: 0 },
    { id: id(402), method: 'RAZORPAY', status: 'REFUNDED', amountPaise: 100000, paymentDate: '2026-05-01', receiptNo: 'RCP-00006', receiptId: id(506), refund: { reason: 'Paid twice' } },
  ];
  const student = { id: id(100), fullName: 'Ishaan Mishra', admissionNo: 'DPS-0001', guardian: { name: 'Ravi Mishra' }, enrollment: { className: 'Class 1', sectionName: 'A' } };
  const ledger = { student: { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001', className: 'Class 1', sectionName: 'A', guardianName: 'Ravi', guardianPhone: '9876543210' }, academicYear: { id: year.id, name: year.name }, upTo: '2026-05', items: [], totals: { billedPaise: 0, concessionPaise: 0, paidPaise: 0, balancePaise: 0, lateFeePaise: 0, payablePaise: 0, outstandingPaise: 0 }, creditBalancePaise: 0 };
  const collect = {
    'GET /students': () => ok([student], { page: 1, limit: 20, total: 1 }),
    'GET /fees/students/:id/ledger': () => ok(ledger),
    'GET /payments/student/:id': () => ok(payments),
    'POST /payments/:id/refund': () => ok({}),
  };
  async function openStudent(user) {
    await user.type(await screen.findByLabelText(/Student or parent name/), 'Ravi');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: 'Open Ishaan Mishra' }));
    return screen.findByRole('region', { name: 'Payments' });
  }

  it('lets only the Super Admin refund an online payment, with a reason, and never offers Void for it', async () => {
    const calls = renderApp('/console/collect-fee', 'SCHOOL_SUPER_ADMIN', collect);
    const user = userEvent.setup();
    const list = await openStudent(user);
    expect(within(list).queryByRole('button', { name: /^Void payment/ })).not.toBeInTheDocument();
    expect(within(list).getAllByRole('button', { name: /^Refund payment/ })).toHaveLength(1);
    expect(within(list).getByText('Refunded')).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Refund payment RCP-00007' }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Refund' });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/reason/i), 'Paid twice by mistake');
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', `/payments/${id(401)}/refund`)).toEqual({ reason: 'Paid twice by mistake' }));
  });

  it('does not show Refund to a School Admin', async () => {
    renderApp('/console/collect-fee', 'SCHOOL_ADMIN', collect);
    const user = userEvent.setup();
    const list = await openStudent(user);
    expect(within(list).queryByRole('button', { name: /^Refund payment/ })).not.toBeInTheDocument();
  });

  it('shows online payments, refunds that need attention and open orders in Reports', async () => {
    renderApp('/console/reports?tab=online', 'SCHOOL_ADMIN', {
      'GET /reports/online-payments': () =>
        ok(
          {
            items: [{ id: id(401), receiptNo: 'RCP-00007', paymentDate: '2026-05-02', student: { name: 'Ishaan Mishra', admissionNo: 'DPS-0001' }, className: 'Class 1', sectionName: 'A', method: 'RAZORPAY', status: 'SUCCESS', amountPaise: 200000, razorpayPaymentId: 'pay_Abc1234567' }],
            intents: { CREATED: { count: 2, amountPaise: 400000 }, PAID: { count: 5, amountPaise: 0 }, FAILED: { count: 0, amountPaise: 0 }, EXPIRED: { count: 1, amountPaise: 100000 }, NEEDS_ATTENTION: { count: 1, amountPaise: 200000 } },
            refunds: [{ id: id(900), receiptNo: 'RCP-00006', amountPaise: 100000, status: 'REVERSAL_FAILED', source: 'RAZORPAY', reason: 'Refunded in the Razorpay dashboard', error: 'x', createdAt: '2026-05-03T10:00:00Z' }],
          },
          { page: 1, limit: 50, total: 1, summary: { byMethod: { CASH: 0, UPI: 0, CHEQUE: 0, RAZORPAY: 200000 }, refunded: { count: 1, amountPaise: 100000 } } }
        ),
    });
    const table = await screen.findByRole('table', { name: 'Online payments' });
    expect(within(table).getByText('pay_Abc1234567')).toBeInTheDocument();
    const totals = screen.getByLabelText('Totals');
    expect(within(totals).getByText('Received online').closest('div')).toHaveTextContent('₹2,000');
    expect(within(totals).getByText('Orders waiting').closest('div')).toHaveTextContent('2');
    expect(within(totals).getByText('Paid but not booked').closest('div')).toHaveTextContent('1');
    const refunds = screen.getByRole('table', { name: 'Refunds' });
    expect(within(refunds).getByText('Needs attention')).toBeInTheDocument();
    expect(within(refunds).getByText('Razorpay dashboard')).toBeInTheDocument();
  });
});
