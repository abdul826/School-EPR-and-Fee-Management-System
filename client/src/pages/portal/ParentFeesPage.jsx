import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { ArrowLeft, CheckCircle2, CreditCard, LogOut, ReceiptText } from 'lucide-react';
import {
  useCreateOnlineOrderMutation,
  useLazyOnlineIntentQuery,
  usePortalChildFeesQuery,
  usePortalChildPaymentsQuery,
  usePortalChildrenQuery,
  usePortalOnlineQuery,
  useVerifyOnlinePaymentMutation,
} from '@/api/erpApi';
import { logout, selectUser } from '@/store/authSlice';
import { selectBranding } from '@/store/tenantSlice';
import { formatINR } from '@/lib/format';
import { formatPeriod } from '@/lib/money';
import { loadRazorpay } from '@/lib/razorpay';
import { Button } from '@/components/ui/button';
import { Alert, Spinner } from '@/components/ui/form';
import { Badge, formatDate } from '@/components/ui/misc';

const BILL_STATUS = { UNPAID: ['Unpaid', 'danger'], PARTIAL: ['Part paid', 'warning'], PAID: ['Paid', 'success'] };
const PAY_STATUS = { SUCCESS: ['Paid', 'success'], REFUNDED: ['Refunded', 'neutral'], VOIDED: ['Cancelled', 'danger'], PENDING_CLEARANCE: ['Cheque pending', 'warning'], BOUNCED: ['Bounced', 'danger'] };
const METHODS = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque', CREDIT: 'Advance credit', RAZORPAY: 'Online' };
const errorText = (err) => err?.message ?? 'Something went wrong. Please try again.';

/** Pay online: the server works out the amount and creates the order; Razorpay Checkout takes the payment; we confirm it. */
function PayOnline({ child, onDone }) {
  const branding = useSelector(selectBranding);
  const [createOrder] = useCreateOnlineOrderMutation();
  const [verify] = useVerifyOnlinePaymentMutation();
  const [checkIntent] = useLazyOnlineIntentQuery();
  const [state, setState] = useState({ step: 'idle' });
  const settled = useRef(false);

  const finish = (receiptId, amountPaise) => {
    settled.current = true;
    setState({ step: 'done' });
    onDone({ receiptId, amountPaise });
  };

  const start = async () => {
    settled.current = false;
    setState({ step: 'starting' });
    try {
      const order = await createOrder({ studentId: child.id }).unwrap();
      const Razorpay = await loadRazorpay();
      const checkout = new Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        name: order.schoolName || branding?.name,
        description: `Fees of ${order.studentName}`,
        theme: { color: branding?.primaryColor ?? '#0f766e' },
        handler: async (response) => {
          setState({ step: 'confirming' });
          try {
            const result = await verify(response).unwrap();
            finish(result.receiptId, result.payment.amountPaise);
          } catch (err) {
            // Money may have been taken: the school's webhook / reconciliation completes it, so say so honestly.
            setState({ step: 'pending', message: errorText(err) });
          }
        },
        modal: {
          ondismiss: async () => {
            if (settled.current) return;
            try {
              const intent = await checkIntent(order.intentId).unwrap();
              if (intent.status === 'PAID') return finish(intent.receiptId, order.amountPaise);
            } catch {
              // fall through to the plain message
            }
            setState((s) => (s.step === 'confirming' || s.step === 'done' ? s : { step: 'idle', message: 'The payment was not completed. You have not been charged unless you see a receipt.' }));
          },
        },
      });
      checkout.on?.('payment.failed', (r) => setState({ step: 'idle', message: r?.error?.description ?? 'The payment failed. Please try again.' }));
      setState({ step: 'checkout' });
      checkout.open();
    } catch (err) {
      setState({ step: 'idle', error: errorText(err) });
    }
  };

  return (
    <div className="space-y-2">
      {state.error && <Alert>{state.error}</Alert>}
      {state.message && <Alert tone="info">{state.message}</Alert>}
      {state.step === 'pending' && <Alert tone="info">We could not confirm your payment yet. If money was deducted, it will show here shortly and you will get a receipt. Please do not pay again.</Alert>}
      <Button onClick={start} disabled={['starting', 'checkout', 'confirming'].includes(state.step)}>
        <CreditCard /> {state.step === 'confirming' ? 'Confirming your payment…' : `Pay ${formatINR(child.payNowPaise)} online`}
      </Button>
    </div>
  );
}

function ChildFees({ child, onlineEnabled }) {
  const { data: ledger, isLoading } = usePortalChildFeesQuery(child.id);
  const { data: payments = [] } = usePortalChildPaymentsQuery(child.id);
  // Kept here, not inside the button: the amount due drops to zero the moment the payment is booked.
  const [paid, setPaid] = useState(null);

  return (
    <section aria-label={`Fees of ${child.name}`} className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h2 className="text-lg font-semibold">{child.name}</h2>
          <p className="text-sm text-muted-foreground">
            {[child.className, child.sectionName].filter(Boolean).join(' – ')} · {child.admissionNo}
          </p>
        </div>
        <div className="ml-auto text-right">
          <p className="text-xs text-muted-foreground">Due now</p>
          <p className="text-2xl font-bold tabular-amount">{formatINR(child.outstandingPaise)}</p>
          {child.creditBalancePaise > 0 && <p className="text-xs text-emerald-700">Advance credit {formatINR(child.creditBalancePaise)}</p>}
        </div>
      </div>

      {paid && (
        <Alert tone="success" role="status">
          <span className="flex flex-wrap items-center gap-2">
            <CheckCircle2 className="size-4" aria-hidden="true" /> Payment of {formatINR(paid.amountPaise)} received. Thank you!
            {paid.receiptId && (
              <a className="font-medium underline" href={`/api/v1/portal/receipts/${paid.receiptId}/pdf`} target="_blank" rel="noreferrer">
                Download receipt
              </a>
            )}
          </span>
        </Alert>
      )}
      {child.outstandingPaise <= 0 ? (
        !paid && <p className="text-sm text-emerald-700">No fees are due. 🎉</p>
      ) : onlineEnabled && child.payNowPaise > 0 ? (
        <PayOnline key={paid ? 'after-payment' : 'first'} child={child} onDone={setPaid} />
      ) : onlineEnabled ? (
        <p className="text-sm text-muted-foreground">Your advance credit covers these fees. The school office will adjust it.</p>
      ) : (
        <p className="text-sm text-muted-foreground">Please pay the fees at the school office.</p>
      )}

      <div>
        <h3 className="mb-2 font-medium">Bills</h3>
        {isLoading ? (
          <Spinner />
        ) : ledger.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bills yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border text-sm">
            {ledger.items.map((bill) => {
              const [label, tone] = BILL_STATUS[bill.status] ?? [bill.status, 'neutral'];
              return (
                <li key={bill.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="font-medium">{bill.kind === 'EXTRA' ? bill.lines[0].headName : formatPeriod(bill.billingPeriod)}</span>
                  <Badge tone={tone}>{label}</Badge>
                  <span className="text-muted-foreground">Due {formatDate(bill.dueDate)}</span>
                  <span className="ml-auto tabular-amount">{formatINR(bill.balancePaise)} due</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-2 font-medium">Payments and receipts</h3>
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border text-sm">
            {payments.map((p) => {
              const [label, tone] = PAY_STATUS[p.status] ?? [p.status, 'neutral'];
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span>{formatDate(p.paymentDate)}</span>
                  <span>{METHODS[p.method]}</span>
                  <span className="font-medium tabular-amount">{formatINR(p.method === 'CREDIT' ? p.creditUsedPaise : p.amountPaise)}</span>
                  <Badge tone={tone}>{label}</Badge>
                  {p.receiptId && p.status !== 'PENDING_CLEARANCE' && (
                    <a className="ml-auto inline-flex items-center gap-1 underline" href={`/api/v1/portal/receipts/${p.receiptId}/pdf`} target="_blank" rel="noreferrer" aria-label={`Receipt ${p.receiptNo}`}>
                      <ReceiptText className="size-4" aria-hidden="true" /> {p.receiptNo}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Parent Portal → Fees: each child's dues, bills, payments and receipts, with Pay online when the school offers it. */
export function ParentFeesPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const branding = useSelector(selectBranding);
  const { data: children = [], isLoading, isError, error } = usePortalChildrenQuery();
  const { data: online } = usePortalOnlineQuery();

  return (
    <div className="min-h-screen">
      <header className="flex h-16 items-center gap-3 border-b bg-card px-4 sm:px-6">
        <p className="truncate font-semibold">{branding?.name}</p>
        <div className="ml-auto flex items-center gap-3">
          <p className="text-sm font-medium">{user?.fullName}</p>
          <Button variant="outline" size="sm" onClick={() => dispatch(logout()).then(() => navigate('/login', { replace: true }))}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/portal">
            <ArrowLeft /> Parent Portal
          </Link>
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">Fees &amp; receipts</h1>
        {isLoading && <Spinner />}
        {isError && <Alert>{error?.message ?? 'Could not load your children.'}</Alert>}
        {!isLoading && !isError && children.length === 0 && <Alert tone="info">No students are linked to this login yet. Please contact the school office.</Alert>}
        {children.map((child) => (
          <ChildFees key={child.id} child={child} onlineEnabled={Boolean(online?.enabled)} />
        ))}
      </main>
    </div>
  );
}
