import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import QRCode from 'qrcode';
import { Download, Printer } from 'lucide-react';
import { useReceiptQuery } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { formatPeriod } from '@/lib/money';
import { formatDate } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Alert, Spinner } from '@/components/ui/form';

const MODE = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque', CREDIT: 'Advance credit' };
const label = (text) => (/^\d{4}-\d{2}$/.test(text) ? formatPeriod(text) : text);

function Detail({ name, value }) {
  return (
    <div className="flex gap-2 py-0.5 text-[10pt]">
      <dt className="w-32 shrink-0 text-gray-500">{name}</dt>
      <dd className="font-semibold">{value || '—'}</dd>
    </div>
  );
}

/** Half-A4 fee receipt (IMG-08): prints in the top half of an A4 sheet (148 mm), built from the frozen receipt snapshot. */
export function ReceiptPrintPage() {
  const { id } = useParams();
  const { data: receipt, isLoading, isError, error } = useReceiptQuery(id);
  const [qr, setQr] = useState(null);
  const verifyUrl = receipt ? `${window.location.origin}/verify/${receipt.verifyToken}` : null;
  useEffect(() => {
    let live = true;
    if (verifyUrl) QRCode.toDataURL(verifyUrl, { margin: 1, width: 160 }).then((url) => live && setQr(url));
    return () => {
      live = false;
    };
  }, [verifyUrl]);

  if (isLoading) return <Spinner className="min-h-screen" />;
  if (isError) return <Alert className="m-8">{error?.message ?? 'Receipt not found.'}</Alert>;
  const s = receipt.snapshot;
  const voided = receipt.status === 'VOID';

  return (
    <div className="min-h-screen bg-gray-100 text-black print:bg-white">
      <style>{'@page { size: A4; margin: 10mm; } @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }'}</style>
      <div className="mx-auto flex max-w-[190mm] flex-wrap justify-end gap-2 p-4 print:hidden">
        <Button variant="outline" onClick={() => window.open(`/api/v1/receipts/${receipt.id}/pdf`, '_blank', 'noopener')}>
          <Download /> Download PDF
        </Button>
        <Button onClick={() => window.print()}>
          <Printer /> Print Receipt (A4 Half-Page)
        </Button>
        <p className="basis-full text-right text-xs text-gray-600">Designed to fit within the top half of an A4 sheet (148 mm) for easy cutting and archiving.</p>
      </div>
      <article className="relative mx-auto h-[148mm] w-[190mm] overflow-hidden border border-gray-300 bg-white p-[8mm] print:border-0" aria-label="Fee receipt">
        {voided && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
            <span className="-rotate-20 text-8xl font-bold text-red-600/25">VOID</span>
          </div>
        )}
        <header className="border-b-2 border-gray-800 pb-2 text-center">
          <h1 className="text-lg font-bold uppercase">{s.school.name}</h1>
          {s.school.address && <p className="text-[9pt]">{s.school.address}</p>}
          {s.school.phone && <p className="text-[9pt]">{s.school.phone}</p>}
        </header>
        <div className="mt-2 flex items-center gap-3">
          <span className="rounded-full bg-gray-800 px-3 py-0.5 text-[9pt] font-bold text-white">FEE RECEIPT</span>
          <span className="font-bold">#{receipt.receiptNo}</span>
          {voided && <span className="font-bold text-red-700">VOID</span>}
          <span className="ml-auto text-[10pt]">Date: {formatDate(s.paymentDate)}</span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-6">
          <dl>
            <Detail name="Student" value={s.student.name} />
            <Detail name="Class" value={[s.student.className, s.student.sectionName].filter(Boolean).join(' – ')} />
            <Detail name="Admission no." value={s.student.admissionNo} />
            <Detail name="Father / guardian" value={s.student.fatherName} />
            <Detail name="Session" value={s.academicYear} />
            <Detail name="Payment mode" value={MODE[s.method]} />
            {s.utr && <Detail name="UTR / Ref no." value={s.utr} />}
            {s.cheque?.number && <Detail name="Cheque no." value={`${s.cheque.number}${s.cheque.bank ? ` (${s.cheque.bank})` : ''}`} />}
            <Detail name="Received by" value={s.cashier} />
          </dl>
          <div>
            <div className="rounded-lg bg-emerald-100 p-2">
              <p className="text-[8pt] text-emerald-800 uppercase">{s.method === 'CREDIT' ? 'Advance credit applied' : 'Amount paid'}</p>
              <p className="text-2xl font-bold text-emerald-900 tabular-amount">{formatINR(s.method === 'CREDIT' ? s.creditUsedPaise : s.amountPaise)}</p>
            </div>
            <h2 className="mt-2 text-[9pt] font-bold">SETTLEMENT BREAKDOWN</h2>
            <ul className="text-[9pt]">
              {s.settlement.map((item) => (
                <li key={item.invoiceNo} className="flex justify-between py-0.5">
                  <span>↳ {label(item.label)}{item.lateFeeAddedPaise > 0 ? ` (incl. late fee ${formatINR(item.lateFeeAddedPaise)})` : ''}</span>
                  <span className="tabular-amount">{formatINR(item.appliedPaise)}</span>
                </li>
              ))}
              {s.creditUsedPaise > 0 && s.method !== 'CREDIT' && (
                <li className="flex justify-between py-0.5"><span>Advance credit used</span><span className="tabular-amount">{formatINR(s.creditUsedPaise)}</span></li>
              )}
              {s.creditAddedPaise > 0 && (
                <li className="flex justify-between py-0.5"><span>Saved as advance credit</span><span className="tabular-amount">{formatINR(s.creditAddedPaise)}</span></li>
              )}
            </ul>
            <p className={`mt-1 border-t pt-1 text-right text-[10pt] font-bold tabular-amount ${s.balanceDuePaise > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>Balance Due: {formatINR(s.balanceDuePaise)}</p>
          </div>
        </div>
        <footer className="absolute right-[8mm] bottom-[6mm] left-[8mm] flex items-end justify-between">
          <div className="flex items-center gap-2">
            {qr && <img src={qr} alt="QR code to verify this receipt" className="size-16" />}
            <p className="max-w-[80mm] text-[7.5pt] text-gray-600">Computer Generated Receipt — verify with the QR code, or reprint anytime at the school office. Thank you!</p>
          </div>
          <p className="border-t border-black px-8 pt-1 text-[8pt]">AUTHORIZED SIGNATORY</p>
        </footer>
      </article>
    </div>
  );
}
