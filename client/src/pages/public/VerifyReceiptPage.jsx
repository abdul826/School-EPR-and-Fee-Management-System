import { useParams } from 'react-router';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { useVerifyReceiptQuery } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { Spinner } from '@/components/ui/form';
import { formatDate } from '@/components/ui/misc';

/** Public page behind the receipt QR code: says whether the receipt is genuine, without any student details. */
export function VerifyReceiptPage() {
  const { token } = useParams();
  const { data, isLoading, isError } = useVerifyReceiptQuery(token);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      {isLoading && <Spinner />}
      {isError && (
        <>
          <ShieldAlert className="size-12 text-rose-600" aria-hidden="true" />
          <h1 className="text-xl font-semibold">We could not verify this receipt</h1>
          <p className="text-sm text-muted-foreground">The code is not valid for this school. Please contact the school office.</p>
        </>
      )}
      {data && (
        <>
          {data.valid ? <BadgeCheck className="size-12 text-emerald-600" aria-hidden="true" /> : <ShieldAlert className="size-12 text-rose-600" aria-hidden="true" />}
          <h1 className="text-xl font-semibold">{data.valid ? 'This receipt is genuine' : 'This receipt was cancelled (VOID)'}</h1>
          <dl className="w-full space-y-2 rounded-xl border bg-card p-4 text-left text-sm">
            {[
              ['School', data.schoolName],
              ['Receipt no.', data.receiptNo],
              ['Date', formatDate(data.paymentDate)],
              ['Amount', formatINR(data.amountPaise)],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </main>
  );
}
