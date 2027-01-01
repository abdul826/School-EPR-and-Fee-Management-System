import { useState } from 'react';
import { BadgePercent, Lock, Plus, RefreshCw, Undo2, XCircle } from 'lucide-react';
import {
  useAcademicYearsQuery,
  useAddConcessionMutation,
  useAddExtraChargeMutation,
  useCancelInvoiceMutation,
  useFeeHeadsQuery,
  useRegenerateStudentMutation,
  useRevokeConcessionMutation,
  useStudentLedgerQuery,
} from '@/api/erpApi';
import { formatINR, rupeesToPaise } from '@/lib/format';
import { formatPeriod, sessionPeriods } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

const errorText = (err) => err.details?.[0]?.message ?? err.message ?? 'Something went wrong';
const STATUS = { UNPAID: ['Unpaid', 'danger'], PARTIAL: ['Part paid', 'warning'], PAID: ['Paid', 'success'] };

export function ActionDialog({ title, description, onClose, onSubmit, submitLabel, disabled, destructive, children, wide }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={wide ? 'max-w-xl' : undefined}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            setBusy(true);
            try {
              await onSubmit();
              onClose();
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {error && <Alert>{error}</Alert>}
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy || disabled}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddChargeDialog({ student, onClose }) {
  const [add] = useAddExtraChargeMutation();
  const { data: heads = [] } = useFeeHeadsQuery();
  const [form, setForm] = useState({ description: '', amount: '', feeHeadId: '', note: '' });
  const paise = rupeesToPaise(form.amount);
  return (
    <ActionDialog
      title={`Add charge · ${student.name}`}
      description="A one-off charge (tie, belt, registration fee…) becomes its own bill. Monthly bills are not changed."
      onClose={onClose}
      submitLabel="Add charge"
      disabled={form.description.trim().length < 2 || !paise || Number.isNaN(paise)}
      onSubmit={() => add({ studentId: student.id, description: form.description.trim(), amountPaise: paise, ...(form.feeHeadId ? { feeHeadId: form.feeHeadId } : {}), ...(form.note.trim() ? { note: form.note.trim() } : {}) }).unwrap()}
    >
      <FormField label="Charge for" required>
        <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={80} placeholder="e.g. Tie / Belt" />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Amount (₹)" required>
          <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
        </FormField>
        <FormField label="Fee head (optional)">
          <Select value={form.feeHeadId} onChange={(e) => setForm((f) => ({ ...f, feeHeadId: e.target.value }))}>
            <option value="">None</option>
            {heads.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField label="Note (optional)">
        <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} maxLength={300} />
      </FormField>
    </ActionDialog>
  );
}

export function RegenerateDialog({ student, ledger, onClose }) {
  const [regenerate] = useRegenerateStudentMutation();
  const { data: years = [] } = useAcademicYearsQuery();
  const { data: heads = [] } = useFeeHeadsQuery();
  const year = years.find((y) => y.id === ledger.academicYear.id);
  const periods = year ? sessionPeriods(year.startDate) : [];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [excluded, setExcluded] = useState(new Set());
  const [preview, setPreview] = useState(null);
  const start = from || periods.find((p) => p >= ledger.upTo) || periods[0] || '';
  const end = to || periods.at(-1) || '';
  const body = (dryRun) => ({ studentId: student.id, academicYearId: ledger.academicYear.id, periodFrom: start, periodTo: end, excludedFeeHeadIds: [...excluded], dryRun });
  const toggle = (id) => {
    setPreview(null);
    setExcluded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <ActionDialog
      wide
      title={`Regenerate fees · ${student.name}`}
      description="Re-bills the unpaid months, for example without Transport after the bus is dropped. Months with a payment or a write-off are not touched."
      onClose={onClose}
      submitLabel="Regenerate"
      disabled={!preview || preview.replaced + preview.created === 0}
      onSubmit={() => regenerate(body(false)).unwrap()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="From month">
          <Select value={start} onChange={(e) => (setPreview(null), setFrom(e.target.value))}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="To month">
          <Select value={end} onChange={(e) => (setPreview(null), setTo(e.target.value))}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Leave out these fee heads</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {heads.map((h) => (
            <label key={h.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={excluded.has(h.id)} onChange={() => toggle(h.id)} /> {h.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <PreviewButton body={body(true)} regenerate={regenerate} onResult={setPreview} />
      </div>
      {preview && (
        <div className="space-y-1 rounded-lg border bg-background p-3 text-sm" aria-label="Preview">
          <p className="font-medium tabular-amount">
            {preview.replaced} bill(s) replaced, {preview.created} new. Before {formatINR(preview.beforePaise)} → after {formatINR(preview.afterPaise)}.
          </p>
          {preview.lockedPeriods.length > 0 && <p className="text-muted-foreground">Not touched (payment or write-off): {preview.lockedPeriods.map(formatPeriod).join(', ')}.</p>}
          {preview.cancelledPeriods?.length > 0 && <p className="text-amber-700">Unpaid bills cancelled, nothing left to charge: {preview.cancelledPeriods.map(formatPeriod).join(', ')}.</p>}
          {preview.emptyPeriods.length > 0 && <p className="text-muted-foreground">Nothing to bill: {preview.emptyPeriods.map(formatPeriod).join(', ')}.</p>}
        </div>
      )}
    </ActionDialog>
  );
}

function PreviewButton({ body, regenerate, onResult }) {
  const [error, setError] = useState(null);
  return (
    <>
      {error && <Alert className="mb-2">{error}</Alert>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={async () => {
          setError(null);
          try {
            onResult(await regenerate(body).unwrap());
          } catch (err) {
            setError(errorText(err));
          }
        }}
      >
        Preview
      </Button>
    </>
  );
}

export function ConcessionDialog({ invoice, onClose }) {
  const [add] = useAddConcessionMutation();
  const [form, setForm] = useState({ type: 'WRITE_OFF', mode: 'WHOLE', amount: '', percent: '', reason: '' });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const amountPaise = rupeesToPaise(form.amount);
  const percent = Number(form.percent);
  const valid =
    form.reason.trim().length >= 3 &&
    (form.mode === 'WHOLE' ? form.type === 'WRITE_OFF' : form.mode === 'AMOUNT' ? Boolean(amountPaise) && !Number.isNaN(amountPaise) : percent > 0 && percent <= 100);
  const payload = () => ({
    invoiceId: invoice.id,
    type: form.type,
    reason: form.reason.trim(),
    ...(form.mode === 'AMOUNT' ? { amountPaise } : form.mode === 'PERCENT' ? { percentBp: Math.round(percent * 100) } : {}),
  });
  return (
    <ActionDialog
      title={`Write off / concession · ${formatPeriod(invoice.billingPeriod)}`}
      description={`${formatINR(invoice.balancePaise)} is owed on this bill. The amount is recorded as a concession; nothing is silently changed.`}
      onClose={onClose}
      submitLabel={form.type === 'WRITE_OFF' ? 'Write off' : 'Give concession'}
      disabled={!valid}
      onSubmit={() => add(payload()).unwrap()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Type">
          <Select value={form.type} onChange={(e) => set({ type: e.target.value, mode: e.target.value === 'MANUAL' && form.mode === 'WHOLE' ? 'AMOUNT' : form.mode })}>
            <option value="WRITE_OFF">Write off dues</option>
            <option value="MANUAL">Concession</option>
          </Select>
        </FormField>
        <FormField label="How much">
          <Select value={form.mode} onChange={(e) => set({ mode: e.target.value })}>
            {form.type === 'WRITE_OFF' && <option value="WHOLE">Whole balance</option>}
            <option value="AMOUNT">Fixed amount (₹)</option>
            <option value="PERCENT">% of balance</option>
          </Select>
        </FormField>
      </div>
      {form.mode === 'AMOUNT' && (
        <FormField label="Amount (₹)" required>
          <Input inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
        </FormField>
      )}
      {form.mode === 'PERCENT' && (
        <FormField label="Percentage" required>
          <Input inputMode="decimal" value={form.percent} onChange={(e) => set({ percent: e.target.value })} />
        </FormField>
      )}
      <FormField label="Reason" required>
        <Input value={form.reason} onChange={(e) => set({ reason: e.target.value })} maxLength={300} />
      </FormField>
    </ActionDialog>
  );
}

export function ReasonDialog({ title, description, submitLabel, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  return (
    <ActionDialog title={title} description={description} onClose={onClose} submitLabel={submitLabel} destructive disabled={reason.trim().length < 3} onSubmit={() => onSubmit(reason.trim())}>
      <FormField label="Reason" required>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </FormField>
    </ActionDialog>
  );
}

export function Bill({ bill, onAction, onPay }) {
  const [label, tone] = STATUS[bill.status] ?? ['—', 'neutral'];
  const handMade = bill.concessions.filter((c) => c.type !== 'NEW_ADMISSION');
  return (
    <li className="space-y-1 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{bill.kind === 'EXTRA' ? bill.lines[0].headName : formatPeriod(bill.billingPeriod)}</span>
        <Badge tone={tone}>{label}</Badge>
        {bill.locked && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="Has a payment: void the payment to change this bill">
            <Lock className="size-3" /> Locked
          </span>
        )}
        <span className="font-mono text-xs text-muted-foreground">{bill.invoiceNo}</span>
        <span className="ml-auto tabular-amount font-medium">{formatINR(bill.balancePaise)} due</span>
      </div>
      <p className="text-muted-foreground tabular-amount">
        {bill.lines.map((l) => `${l.headName} ${formatINR(l.amountPaise)}`).join(' · ')}
        {bill.concessionPaise > 0 ? ` · Concession −${formatINR(bill.concessionPaise)}` : ''}
        {bill.paidPaise > 0 ? ` · Paid ${formatINR(bill.paidPaise)}` : ''}
      </p>
      {bill.lateFee.lateFeePaise > 0 && <p className="text-xs text-amber-700">Late fee so far: {formatINR(bill.lateFee.lateFeePaise)} ({bill.lateFee.daysLate} days late)</p>}
      {handMade.map((c) => (
        <p key={c.id} className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {c.type === 'WRITE_OFF' ? 'Written off' : 'Concession'} {formatINR(c.amountPaise)}
          {c.reason ? ` — ${c.reason}` : ''}
          <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => onAction({ kind: 'revoke', concession: c })} aria-label={`Reverse ${c.type === 'WRITE_OFF' ? 'write-off' : 'concession'} of ${formatINR(c.amountPaise)}`}>
            <Undo2 /> Reverse
          </Button>
        </p>
      ))}
      <div className="flex flex-wrap gap-1 pt-1">
        {onPay && bill.balancePaise > 0 && (
          <Button size="sm" onClick={() => onPay(bill)} aria-label={`Pay ${bill.kind === 'EXTRA' ? bill.lines[0].headName : formatPeriod(bill.billingPeriod)}`}>
            Pay this month
          </Button>
        )}
        {bill.balancePaise > 0 && (
          <Button variant="outline" size="sm" onClick={() => onAction({ kind: 'concession', bill })} aria-label={`Write off or concession for ${bill.kind === 'EXTRA' ? bill.lines[0].headName : formatPeriod(bill.billingPeriod)}`}>
            <BadgePercent /> Write off / %
          </Button>
        )}
        {!bill.locked && (
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => onAction({ kind: 'cancel', bill })} aria-label={`Cancel bill ${bill.invoiceNo}`}>
            <XCircle /> Cancel bill
          </Button>
        )}
      </div>
    </li>
  );
}

/** A student's bills for the session with totals; extra charges, regeneration, write-off and bill cancellation (FR-019…022). */
export function StudentFeeLedger({ studentId }) {
  const { data: ledger, isLoading, isError, error } = useStudentLedgerQuery({ studentId });
  const [revoke] = useRevokeConcessionMutation();
  const [cancel] = useCancelInvoiceMutation();
  const [action, setAction] = useState(null);
  const close = () => setAction(null);

  if (isLoading) return <Spinner />;
  if (isError) return <Alert>{error?.message ?? 'Could not load fees.'}</Alert>;
  const { totals } = ledger;

  return (
    <section aria-labelledby="fees-title" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="fees-title" className="font-semibold">
          Fees · {ledger.academicYear.name}
        </h3>
        <div className="ml-auto flex flex-wrap gap-1">
          <Button variant="outline" size="sm" onClick={() => setAction({ kind: 'charge' })}>
            <Plus /> Add charge
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAction({ kind: 'regenerate' })}>
            <RefreshCw /> Regenerate fees
          </Button>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[
          [`Billed till ${formatPeriod(ledger.upTo)}`, totals.billedPaise],
          ['Concession', totals.concessionPaise],
          ['Paid', totals.paidPaise],
          ['Remaining', totals.balancePaise],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border p-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-amount">{formatINR(value)}</dd>
          </div>
        ))}
      </dl>
      {totals.lateFeePaise > 0 && <p className="text-xs text-amber-700">Late fee accrued so far: {formatINR(totals.lateFeePaise)}</p>}
      {ledger.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bills yet. Generate fees from Fee Generation.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {ledger.items.map((bill) => (
            <Bill key={bill.id} bill={bill} onAction={setAction} />
          ))}
        </ul>
      )}

      {action?.kind === 'charge' && <AddChargeDialog student={ledger.student} onClose={close} />}
      {action?.kind === 'regenerate' && <RegenerateDialog student={ledger.student} ledger={ledger} onClose={close} />}
      {action?.kind === 'concession' && <ConcessionDialog invoice={action.bill} onClose={close} />}
      {action?.kind === 'revoke' && (
        <ReasonDialog
          title="Reverse concession"
          description={`The ${formatINR(action.concession.amountPaise)} becomes payable again.`}
          submitLabel="Reverse"
          onClose={close}
          onSubmit={(reason) => revoke({ id: action.concession.id, reason }).unwrap()}
        />
      )}
      {action?.kind === 'cancel' && (
        <ReasonDialog
          title={`Cancel bill ${action.bill.invoiceNo}`}
          description="Use this for a bill raised by mistake. It stays on record as cancelled. Not possible once it has a payment."
          submitLabel="Cancel bill"
          onClose={close}
          onSubmit={(reason) => cancel({ id: action.bill.id, reason }).unwrap()}
        />
      )}
    </section>
  );
}
