import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import QRCode from 'qrcode';
import { CheckCircle2, Printer } from 'lucide-react';
import { useCollectPaymentMutation, useUpiQrQuery } from '@/api/erpApi';
import { formatINR, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField } from '@/components/ui/form';
import { formatDate } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const METHODS = { CASH: 'Cash', UPI: 'UPI (scan QR)', CHEQUE: 'Cheque' };
const errorText = (err) => err.details?.[0]?.message ?? err.message ?? 'Something went wrong';

/** The receipt actions shown after a payment: the slip opens the print page, the PDF is the Half-A4 receipt. */
export function ReceiptLinks({ receiptId }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <Link to={`/print/receipt/${receiptId}`} target="_blank" rel="noreferrer">
          View slip
        </Link>
      </Button>
      <Button size="sm" onClick={() => window.open(`/api/v1/receipts/${receiptId}/pdf`, '_blank', 'noopener')}>
        <Printer /> Print receipt
      </Button>
    </div>
  );
}

function UpiQr({ studentId, amountPaise }) {
  const { data, isFetching } = useUpiQrQuery({ studentId, amountPaise }, { skip: !amountPaise });
  const [image, setImage] = useState(null);
  useEffect(() => {
    let live = true;
    if (data?.uri) QRCode.toDataURL(data.uri, { margin: 1, width: 200 }).then((url) => live && setImage(url));
    else setImage(null);
    return () => {
      live = false;
    };
  }, [data?.uri]);
  if (isFetching && !data) return null;
  if (data && !data.configured) {
    return (
      <Alert tone="info">
        Set the school&apos;s UPI ID in{' '}
        <Link to="/console/settings?tab=payments" className="underline">
          Settings → Payments
        </Link>{' '}
        to show a scannable QR for the exact amount.
      </Alert>
    );
  }
  return image ? (
    <div className="flex items-center gap-3 rounded-lg border p-3">
      <img src={image} alt={`UPI QR for ${formatINR(amountPaise)}`} className="size-32" />
      <p className="text-sm text-muted-foreground">
        Scan to pay <strong>{formatINR(amountPaise)}</strong>
        {data.payee ? <> to {data.payee}</> : null}. Then enter the UTR below.
      </p>
    </div>
  ) : null;
}

/** Collect Payment (IMG-06/07): amount, mode, UTR, note, backdating; FIFO and advance credit are explained, the result is a receipt. */
export function CollectPaymentDialog({ student, ledger, defaultAmountPaise, upTo, onClose }) {
  const [collect, { isLoading }] = useCollectPaymentMutation();
  // Advance credit is used first, so only the rest needs to be asked as cash.
  const defaultCash = Math.max(0, (defaultAmountPaise ?? 0) - (ledger.creditBalancePaise ?? 0));
  const [form, setForm] = useState({ amount: defaultCash ? String(defaultCash / 100) : '', method: 'CASH', utr: '', note: '', paymentDate: today(), chequeNumber: '', bank: '', chequeDate: '' });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const attempt = useRef({ body: null, key: null });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const amountPaise = rupeesToPaise(form.amount);
  const validAmount = Number.isInteger(amountPaise) && amountPaise > 0;

  const body = () => ({
    studentId: student.id,
    amountPaise,
    method: form.method,
    upTo,
    paymentDate: form.paymentDate,
    ...(form.utr.trim() && form.method === 'UPI' ? { utr: form.utr.trim() } : {}),
    ...(form.note.trim() ? { note: form.note.trim() } : {}),
    ...(form.method === 'CHEQUE' ? { cheque: { number: form.chequeNumber.trim(), ...(form.bank.trim() ? { bank: form.bank.trim() } : {}), ...(form.chequeDate ? { chequeDate: form.chequeDate } : {}) } } : {}),
  });

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const payload = body();
    // The same request keeps the same key (so a retry can never pay twice); a changed request gets a new one.
    const json = JSON.stringify(payload);
    if (attempt.current.body !== json) attempt.current = { body: json, key: crypto.randomUUID() };
    try {
      setDone(await collect({ ...payload, idempotencyKey: attempt.current.key }).unwrap());
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (done) {
    const { payment } = done;
    const pendingCheque = payment.status === 'PENDING_CLEARANCE';
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogTitle className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="size-5" /> {pendingCheque ? 'Cheque recorded' : 'Payment Successful'}
          </DialogTitle>
          <DialogDescription>{pendingCheque ? 'It is applied to the bills and a receipt is issued when the cheque clears.' : 'The receipt is ready.'}</DialogDescription>
          <div className="rounded-lg bg-emerald-50 p-4">
            <p className="text-xs text-emerald-800 uppercase">Total collected</p>
            <p className="text-2xl font-bold text-emerald-900 tabular-amount">{formatINR(payment.amountPaise)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {[
              ['Receipt no.', payment.receiptNo ?? 'After clearance'],
              ['Student', student.name],
              ['Payment mode', METHODS[payment.method]],
              ['Date', formatDate(payment.paymentDate)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {payment.creditAddedPaise > 0 && <Alert tone="info">{formatINR(payment.creditAddedPaise)} was saved as advance credit for future months.</Alert>}
          {payment.creditUsedPaise > 0 && <Alert tone="info">{formatINR(payment.creditUsedPaise)} of advance credit was used.</Alert>}
          {done.balanceDuePaise !== undefined && <p className="text-sm">Balance due after this payment: <strong className="tabular-amount">{formatINR(done.balanceDuePaise)}</strong></p>}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {done.receiptId && <ReceiptLinks receiptId={done.receiptId} />}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Collect payment · {student.name}</DialogTitle>
        <DialogDescription>
          Spread across dues oldest-first (outstanding {formatINR(ledger.totals.payablePaise)}). Anything extra is saved as advance credit for future months.
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Amount (₹)" required>
              <Input inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} autoFocus />
            </FormField>
            <FormField label="Mode">
              <Select value={form.method} onChange={(e) => set({ method: e.target.value })}>
                {Object.entries(METHODS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          {ledger.creditBalancePaise > 0 && <Alert tone="info">This student has {formatINR(ledger.creditBalancePaise)} of advance credit. It is used first.</Alert>}
          {form.method === 'UPI' && validAmount && <UpiQr studentId={student.id} amountPaise={amountPaise} />}
          {form.method !== 'CASH' && form.method !== 'CHEQUE' && (
            <FormField label="UPI reference / UTR (optional)">
              <Input value={form.utr} onChange={(e) => set({ utr: e.target.value })} maxLength={60} />
            </FormField>
          )}
          {form.method === 'CHEQUE' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="Cheque no." required>
                <Input value={form.chequeNumber} onChange={(e) => set({ chequeNumber: e.target.value })} maxLength={30} />
              </FormField>
              <FormField label="Bank">
                <Input value={form.bank} onChange={(e) => set({ bank: e.target.value })} maxLength={60} />
              </FormField>
              <FormField label="Cheque date">
                <Input type="date" value={form.chequeDate} onChange={(e) => set({ chequeDate: e.target.value })} />
              </FormField>
              <p className="text-xs text-muted-foreground sm:col-span-3">A cheque is applied to the bills only after it clears.</p>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Note (optional)">
              <Input value={form.note} onChange={(e) => set({ note: e.target.value })} maxLength={300} />
            </FormField>
            <FormField label="Payment date" hint="Today, or an earlier date for a backdated entry.">
              <Input type="date" max={today()} value={form.paymentDate} onChange={(e) => set({ paymentDate: e.target.value })} />
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || !validAmount || (form.method === 'CHEQUE' && !form.chequeNumber.trim())}>
              {form.method === 'CHEQUE' ? 'Record cheque' : 'Record & Get Receipt'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
