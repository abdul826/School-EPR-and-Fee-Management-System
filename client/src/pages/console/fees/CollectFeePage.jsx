import { useState } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { ArrowLeft, Plus, RefreshCw, Search, Wallet } from 'lucide-react';
import {
  useAcademicYearsQuery,
  useBounceChequeMutation,
  useCancelInvoiceMutation,
  useClassesQuery,
  useClearChequeMutation,
  useStudentLedgerQuery,
  useStudentPaymentsQuery,
  useRefundPaymentMutation,
  useRevokeConcessionMutation,
  useStudentsQuery,
  useVoidPaymentMutation,
} from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { formatINR } from '@/lib/format';
import { formatPeriod, sessionPeriods } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader, formatDate } from '@/components/ui/misc';
import { sectionsOf } from '../students/shared';
import { ActionDialog, AddChargeDialog, Bill, ConcessionDialog, ReasonDialog, RegenerateDialog } from './StudentFeeLedger';
import { CollectPaymentDialog, ReceiptLinks } from './CollectPaymentDialog';

const MODE = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque', CREDIT: 'Advance credit', RAZORPAY: 'Online (Razorpay)' };
const STATUS = { SUCCESS: ['Paid', 'success'], PENDING_CLEARANCE: ['Cheque pending', 'warning'], VOIDED: ['VOIDED', 'danger'], BOUNCED: ['Bounced', 'danger'], REFUNDED: ['Refunded', 'danger'] };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function StudentSearch({ onPick }) {
  const { data: classes = [] } = useClassesQuery();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const active = Boolean(term || classId);
  const { data, isFetching } = useStudentsQuery({ q: term || undefined, classId: classId || undefined, sectionId: sectionId || undefined, limit: 20, status: 'ACTIVE' }, { skip: !active });
  const results = data?.items ?? [];

  return (
    <section aria-label="Find a student" className="space-y-4 rounded-xl border bg-card p-6">
      <form
        className="flex flex-wrap items-end gap-3"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(q.trim());
        }}
      >
        <FormField label="Student or parent name, admission no., mobile" className="min-w-64 flex-1">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" />
        </FormField>
        <FormField label="Class" className="w-40">
          <Select value={classId} onChange={(e) => (setClassId(e.target.value), setSectionId(''))}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Section" className="w-36">
          <Select value={sectionId} disabled={!classId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">All sections</option>
            {sectionsOf(classes, classId).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
        <Button type="submit">
          <Search /> Search
        </Button>
      </form>
      {isFetching && <Spinner />}
      {active && !isFetching && results.length === 0 && <p className="text-sm text-muted-foreground">No student found.</p>}
      {results.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {results.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
              <span className="font-medium">{s.fullName}</span>
              <span className="text-muted-foreground">
                {s.enrollment?.className} – {s.enrollment?.sectionName} · {s.admissionNo} · {s.guardian?.name}
              </span>
              <Button size="sm" variant="outline" className="ml-auto" onClick={() => onPick(s.id)} aria-label={`Open ${s.fullName}`}>
                Open
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PaymentsList({ studentId }) {
  const { data: payments = [], isLoading } = useStudentPaymentsQuery(studentId);
  const [voidPayment] = useVoidPaymentMutation();
  const [refundPayment] = useRefundPaymentMutation();
  const isSuper = useSelector(selectUser)?.role === 'SCHOOL_SUPER_ADMIN';
  const [clear] = useClearChequeMutation();
  const [bounce] = useBounceChequeMutation();
  const [action, setAction] = useState(null);
  const close = () => setAction(null);
  const [clearDate, setClearDate] = useState(today());

  if (isLoading) return <Spinner />;
  if (!payments.length) return null;
  return (
    <section aria-label="Payments" className="space-y-2">
      <h3 className="font-semibold">Payments</h3>
      <ul className="divide-y rounded-lg border text-sm">
        {payments.map((p) => {
          const [label, tone] = STATUS[p.status] ?? [p.status, 'neutral'];
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
              <span className="font-mono text-xs">{p.receiptNo ?? 'No receipt yet'}</span>
              <span>{formatDate(p.paymentDate)}</span>
              <span>{MODE[p.method]}</span>
              <span className="font-medium tabular-amount">{formatINR(p.method === 'CREDIT' ? p.creditUsedPaise : p.amountPaise)}</span>
              <Badge tone={tone}>{label}</Badge>
              {p.creditAddedPaise > 0 && <span className="text-xs text-muted-foreground">+{formatINR(p.creditAddedPaise)} credit</span>}
              {p.void && <span className="text-xs text-muted-foreground">{p.void.reason}</span>}
              {p.refund && <span className="text-xs text-muted-foreground">{p.refund.reason}</span>}
              <span className="ml-auto flex flex-wrap gap-1">
                {p.receiptId && p.status !== 'PENDING_CLEARANCE' && <ReceiptLinks receiptId={p.receiptId} />}
                {p.status === 'SUCCESS' && p.method === 'RAZORPAY' && isSuper && (
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setAction({ kind: 'refund', payment: p })} aria-label={`Refund payment ${p.receiptNo}`}>
                    Refund
                  </Button>
                )}
                {p.status === 'SUCCESS' && p.method !== 'RAZORPAY' && (
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setAction({ kind: 'void', payment: p })} aria-label={`Void payment ${p.receiptNo}`}>
                    Void
                  </Button>
                )}
                {p.status === 'PENDING_CLEARANCE' && (
                  <>
                    <Button size="sm" onClick={() => setAction({ kind: 'clear', payment: p })} aria-label={`Clear cheque ${p.cheque?.number}`}>
                      Cheque cleared
                    </Button>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setAction({ kind: 'bounce', payment: p })} aria-label={`Bounce cheque ${p.cheque?.number}`}>
                      Bounced
                    </Button>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {action?.kind === 'void' && (
        <ReasonDialog
          title={`Void payment ${action.payment.receiptNo}`}
          description="The bills get their balance back and the receipt is marked VOID. The payment stays on record."
          submitLabel="Void payment"
          onClose={close}
          onSubmit={(reason) => voidPayment({ id: action.payment.id, reason }).unwrap()}
        />
      )}
      {action?.kind === 'refund' && (
        <ReasonDialog
          title={`Refund payment ${action.payment.receiptNo}`}
          description={`${formatINR(action.payment.amountPaise)} goes back to the parent through Razorpay and the bills become payable again. This cannot be undone.`}
          submitLabel="Refund"
          onClose={close}
          onSubmit={(reason) => refundPayment({ id: action.payment.id, reason }).unwrap()}
        />
      )}
      {action?.kind === 'bounce' && (
        <ReasonDialog title={`Cheque ${action.payment.cheque?.number} bounced`} description="Nothing changes on the bills." submitLabel="Mark bounced" onClose={close} onSubmit={(reason) => bounce({ id: action.payment.id, reason }).unwrap()} />
      )}
      {action?.kind === 'clear' && (
        <ActionDialog
          title={`Cheque ${action.payment.cheque?.number} cleared`}
          description={`${formatINR(action.payment.amountPaise)} is applied to the oldest dues and a receipt is issued.`}
          submitLabel="Apply cheque"
          onClose={close}
          onSubmit={() => clear({ id: action.payment.id, clearedDate: clearDate }).unwrap()}
        >
          <FormField label="Clearance date">
            <Input type="date" max={today()} value={clearDate} onChange={(e) => setClearDate(e.target.value)} />
          </FormField>
        </ActionDialog>
      )}
    </section>
  );
}

function StudentFees({ studentId, onBack }) {
  const { data: years = [] } = useAcademicYearsQuery();
  const [upTo, setUpTo] = useState('');
  const { data: ledger, isLoading, isError, error } = useStudentLedgerQuery({ studentId, ...(upTo ? { upTo } : {}) });
  const [cancelInvoice] = useCancelInvoiceMutation();
  const [revoke] = useRevokeConcessionMutation();
  const [action, setAction] = useState(null);
  const close = () => setAction(null);
  if (isLoading) return <Spinner className="py-12" />;
  if (isError) return <Alert>{error?.message ?? 'Could not load this student.'}</Alert>;

  const year = years.find((y) => y.id === ledger.academicYear.id);
  const periods = year ? sessionPeriods(year.startDate) : [];
  const { student, totals } = ledger;
  // "Pay this month": everything payable up to and including that bill's month.
  const payableUpTo = (period) => ledger.items.filter((b) => b.billingPeriod <= period).reduce((s, b) => s + b.balancePaise + b.lateFee.lateFeePaise, 0);

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft /> Back to search
      </Button>
      <section aria-label="Student" className="space-y-4 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-start gap-3">
          <div>
            <h2 className="text-lg font-semibold">{student.name}</h2>
            <p className="text-sm text-muted-foreground">
              {student.className} – {student.sectionName} · {student.admissionNo} · {student.guardianName} {student.guardianPhone}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setAction({ kind: 'charge' })}>
              <Plus /> Add charge
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/console/fee-generation">Generate Fee</Link>
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAction({ kind: 'regenerate' })}>
              <RefreshCw /> Regenerate fees
            </Button>
            <Button onClick={() => setAction({ kind: 'collect', amountPaise: totals.payablePaise })} disabled={totals.payablePaise <= 0 && ledger.creditBalancePaise <= 0 && ledger.items.length === 0}>
              <Wallet /> Collect payment
            </Button>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          {[
            ['Total outstanding', totals.outstandingPaise],
            [`Billed till ${formatPeriod(ledger.upTo)}`, totals.billedPaise],
            ['Paid', totals.paidPaise],
            ['Remaining', totals.balancePaise],
            ['Advance credit', ledger.creditBalancePaise],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border p-2">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-semibold tabular-amount">{formatINR(value)}</dd>
            </div>
          ))}
        </dl>
        {totals.lateFeePaise > 0 && <p className="text-xs text-amber-700">Late fee accrued so far: {formatINR(totals.lateFeePaise)} (added to a bill when it is paid).</p>}
        <FormField label="Show dues up to" className="w-56">
          <Select value={upTo || ledger.upTo} onChange={(e) => setUpTo(e.target.value)}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </Select>
        </FormField>
      </section>

      {ledger.items.length === 0 ? (
        <EmptyState icon={Wallet} title="No bills yet">
          Generate fees from Fee Generation first.
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {ledger.items.map((bill) => (
            <Bill key={bill.id} bill={bill} onAction={setAction} onPay={(b) => setAction({ kind: 'collect', amountPaise: payableUpTo(b.billingPeriod), upTo: b.billingPeriod })} />
          ))}
        </ul>
      )}
      <PaymentsList studentId={studentId} />

      {action?.kind === 'collect' && <CollectPaymentDialog student={student} ledger={ledger} defaultAmountPaise={action.amountPaise} upTo={action.upTo ?? ledger.upTo} onClose={close} />}
      {action?.kind === 'charge' && <AddChargeDialog student={student} onClose={close} />}
      {action?.kind === 'regenerate' && <RegenerateDialog student={student} ledger={ledger} onClose={close} />}
      {action?.kind === 'concession' && <ConcessionDialog invoice={action.bill} onClose={close} />}
      {action?.kind === 'cancel' && (
        <ReasonDialog
          title={`Cancel bill ${action.bill.invoiceNo}`}
          description="Use this for a bill raised by mistake. Not possible once it has a payment."
          submitLabel="Cancel bill"
          onClose={close}
          onSubmit={(reason) => cancelInvoice({ id: action.bill.id, reason }).unwrap()}
        />
      )}
      {action?.kind === 'revoke' && (
        <ReasonDialog
          title="Reverse concession"
          description={`The ${formatINR(action.concession.amountPaise)} becomes payable again.`}
          submitLabel="Reverse"
          onClose={close}
          onSubmit={(reason) => revoke({ id: action.concession.id, reason }).unwrap()}
        />
      )}
    </div>
  );
}

/** Collect Fee (IMG-05/06): find a student, see the dues up to a month, take a payment. */
export function CollectFeePage() {
  const [studentId, setStudentId] = useState(null);
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Collect Fee" description="Search a student, review dues and record Cash, UPI or Cheque payments with receipts." />
      {studentId ? <StudentFees studentId={studentId} onBack={() => setStudentId(null)} /> : <StudentSearch onPick={setStudentId} />}
    </section>
  );
}
