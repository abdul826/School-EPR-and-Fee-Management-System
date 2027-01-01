import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Download } from 'lucide-react';
import { useAcademicYearsQuery, useClassesQuery, useDefaultersReportQuery, useItemsSoldReportQuery, useOnlinePaymentsReportQuery, usePaymentsReportQuery } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { formatPeriod, sessionPeriods } from '@/lib/money';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, PageHeader, formatDate } from '@/components/ui/misc';
import { ReceiptLinks } from '../fees/CollectPaymentDialog';
import { sectionsOf } from '../students/shared';
import { DataTable, MODE_LABELS, Pager, Stat, clean, pdfUrl } from './shared';

const TABS = [
  { key: 'payments', label: 'Payments' },
  { key: 'defaulters', label: 'Defaulters' },
  { key: 'online', label: 'Online payments' },
  { key: 'items', label: 'Items sold' },
];
const STATUS = { SUCCESS: ['Paid', 'success'], PENDING_CLEARANCE: ['Cheque pending', 'warning'], VOIDED: ['VOID', 'danger'], BOUNCED: ['Bounced', 'danger'], REFUNDED: ['Refunded', 'danger'] };
const openPdf = (url) => window.open(url, '_blank', 'noopener');
const rangeError = (from, to) => (from && to && to < from ? 'The end date cannot be before the start date.' : null);

function PaymentsReport() {
  const { data: classes = [] } = useClassesQuery();
  const [filters, setFilters] = useState({ dateFrom: '', dateTo: '', method: 'ALL', status: 'ALL', classId: '', receiptFrom: '', receiptTo: '', sort: 'date', search: '', page: 1 });
  const set = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const invalid = rangeError(filters.dateFrom, filters.dateTo) ?? (filters.receiptFrom && filters.receiptTo && Number(filters.receiptTo) < Number(filters.receiptFrom) ? 'The last receipt number cannot be before the first.' : null);
  const { data, isFetching, isError, error } = usePaymentsReportQuery(clean(filters), { skip: Boolean(invalid) });
  const summary = data?.meta.summary;

  return (
    <div className="space-y-4">
      <section aria-label="Filters" className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3 lg:grid-cols-4">
        <FormField label="From date">
          <Input type="date" value={filters.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} />
        </FormField>
        <FormField label="To date">
          <Input type="date" value={filters.dateTo} onChange={(e) => set({ dateTo: e.target.value })} />
        </FormField>
        <FormField label="Mode">
          <Select value={filters.method} onChange={(e) => set({ method: e.target.value })}>
            <option value="ALL">All modes</option>
            {Object.entries(MODE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Status">
          <Select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="ALL">All</option>
            <option value="SUCCESS">Paid</option>
            <option value="VOIDED">Voided</option>
            <option value="PENDING_CLEARANCE">Cheque pending</option>
            <option value="BOUNCED">Bounced</option>
            <option value="REFUNDED">Refunded</option>
          </Select>
        </FormField>
        <FormField label="Class">
          <Select value={filters.classId} onChange={(e) => set({ classId: e.target.value })}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Receipt no. from">
          <Input inputMode="numeric" value={filters.receiptFrom} onChange={(e) => set({ receiptFrom: e.target.value.replace(/\D/g, '') })} placeholder="1" />
        </FormField>
        <FormField label="Receipt no. to">
          <Input inputMode="numeric" value={filters.receiptTo} onChange={(e) => set({ receiptTo: e.target.value.replace(/\D/g, '') })} />
        </FormField>
        <FormField label="Sort by">
          <Select value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="date">Newest first</option>
            <option value="serial">Receipt number</option>
          </Select>
        </FormField>
        <FormField label="Search (name, admission no., receipt no.)" className="sm:col-span-2">
          <Input value={filters.search} onChange={(e) => set({ search: e.target.value })} />
        </FormField>
        <div className="flex items-end sm:col-span-2 lg:col-span-2 lg:justify-end">
          <Button variant="outline" disabled={Boolean(invalid)} onClick={() => openPdf(pdfUrl('payments/pdf', filters))}>
            <Download /> Download PDF
          </Button>
        </div>
      </section>
      {invalid && <Alert>{invalid}</Alert>}
      {isError && <Alert>{error?.message ?? 'Could not load the report.'}</Alert>}
      {summary && (
        <dl aria-label="Totals" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          <Stat label="Total collected" value={summary.collectedPaise} tone="text-emerald-700" />
          <Stat label="Cash" value={summary.byMethod.CASH} />
          <Stat label="UPI" value={summary.byMethod.UPI} />
          <Stat label="Cheque" value={summary.byMethod.CHEQUE} />
          <Stat label="Online (Razorpay)" value={summary.byMethod.RAZORPAY ?? 0} />
          <Stat label="Advance credit used" value={summary.creditUsedPaise} />
          <Stat label="Voided" value={`${summary.voided.count} (${formatINR(summary.voided.amountPaise)})`} tone="text-rose-700" />
          {summary.refunded && <Stat label="Refunded" value={`${summary.refunded.count} (${formatINR(summary.refunded.amountPaise)})`} tone="text-rose-700" />}
        </dl>
      )}
      {isFetching && !data && <Spinner />}
      {data && (
        <>
          <DataTable
            label="Payments"
            columns={[
              { key: 'receipt', label: 'Receipt' },
              { key: 'date', label: 'Date' },
              { key: 'student', label: 'Student' },
              { key: 'cls', label: 'Class' },
              { key: 'mode', label: 'Mode' },
              { key: 'ref', label: 'UTR / Cheque' },
              { key: 'by', label: 'Received by' },
              { key: 'status', label: 'Status' },
              { key: 'amount', label: 'Amount', align: 'right' },
              { key: 'actions', label: 'Slip' },
            ]}
            rows={data.items.map((p) => {
              const [label, tone] = STATUS[p.status] ?? [p.status, 'neutral'];
              return {
                key: p.id,
                cells: {
                  receipt: <span className="font-mono text-xs">{p.receiptNo ?? '—'}</span>,
                  date: formatDate(p.paymentDate),
                  student: (
                    <>
                      {p.student.name} <span className="text-xs text-muted-foreground">({p.student.admissionNo})</span>
                    </>
                  ),
                  cls: [p.className, p.sectionName].filter(Boolean).join(' – '),
                  mode: MODE_LABELS[p.method],
                  ref: p.utr ?? p.cheque ?? '',
                  by: p.collectedByName ?? '',
                  status: <Badge tone={tone}>{label}</Badge>,
                  amount: formatINR(p.method === 'CREDIT' ? p.creditUsedPaise : p.amountPaise),
                  actions: p.receiptId ? <ReceiptLinks receiptId={p.receiptId} /> : null,
                },
              };
            })}
          />
          <Pager meta={data.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} />
        </>
      )}
    </div>
  );
}

const REFUND_STATUS = { COMPLETE: ['Refunded', 'success'], PENDING: ['In progress', 'warning'], REVERSAL_FAILED: ['Needs attention', 'danger'], FAILED: ['Failed', 'danger'] };

/** Razorpay payments of the session, the refunds made, and the orders still waiting for a payment. */
function OnlinePaymentsReport() {
  const [filters, setFilters] = useState({ dateFrom: '', dateTo: '', status: 'ALL', page: 1 });
  const set = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const invalid = rangeError(filters.dateFrom, filters.dateTo);
  const { data, isFetching, isError, error } = useOnlinePaymentsReportQuery(clean(filters), { skip: Boolean(invalid) });
  const summary = data?.meta.summary;

  return (
    <div className="space-y-4">
      <section aria-label="Filters" className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3">
        <FormField label="From date">
          <Input type="date" value={filters.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} />
        </FormField>
        <FormField label="To date">
          <Input type="date" value={filters.dateTo} onChange={(e) => set({ dateTo: e.target.value })} />
        </FormField>
        <FormField label="Status">
          <Select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="ALL">All</option>
            <option value="SUCCESS">Paid</option>
            <option value="REFUNDED">Refunded</option>
          </Select>
        </FormField>
      </section>
      {invalid && <Alert>{invalid}</Alert>}
      {isError && <Alert>{error?.message ?? 'Could not load the report.'}</Alert>}
      {isFetching && !data && <Spinner />}
      {data && (
        <>
          <dl aria-label="Totals" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Received online" value={summary.byMethod.RAZORPAY ?? 0} tone="text-emerald-700" />
            <Stat label="Refunded" value={`${summary.refunded?.count ?? 0} (${formatINR(summary.refunded?.amountPaise ?? 0)})`} tone="text-rose-700" />
            <Stat label="Orders waiting" value={String(data.intents.CREATED.count)} />
            <Stat label="Orders expired" value={String(data.intents.EXPIRED.count)} />
            <Stat label="Paid but not booked" value={String(data.intents.NEEDS_ATTENTION?.count ?? 0)} tone={data.intents.NEEDS_ATTENTION?.count ? 'text-rose-700' : undefined} />
          </dl>
          <DataTable
            label="Online payments"
            empty="No online payments yet."
            columns={[
              { key: 'receipt', label: 'Receipt' },
              { key: 'date', label: 'Date' },
              { key: 'student', label: 'Student' },
              { key: 'cls', label: 'Class' },
              { key: 'rzp', label: 'Razorpay payment' },
              { key: 'status', label: 'Status' },
              { key: 'amount', label: 'Amount', align: 'right' },
            ]}
            rows={data.items.map((p) => {
              const [label, tone] = STATUS[p.status] ?? [p.status, 'neutral'];
              return {
                key: p.id,
                cells: {
                  receipt: <span className="font-mono text-xs">{p.receiptNo ?? '—'}</span>,
                  date: formatDate(p.paymentDate),
                  student: (
                    <>
                      {p.student.name} <span className="text-xs text-muted-foreground">({p.student.admissionNo})</span>
                    </>
                  ),
                  cls: [p.className, p.sectionName].filter(Boolean).join(' – '),
                  rzp: <span className="font-mono text-xs">{p.razorpayPaymentId}</span>,
                  status: <Badge tone={tone}>{label}</Badge>,
                  amount: formatINR(p.amountPaise),
                },
              };
            })}
          />
          <Pager meta={data.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} />
          <h3 className="font-semibold">Refunds</h3>
          <DataTable
            label="Refunds"
            empty="No refunds."
            columns={[
              { key: 'date', label: 'Date' },
              { key: 'receipt', label: 'Receipt' },
              { key: 'source', label: 'Made in' },
              { key: 'status', label: 'Status' },
              { key: 'reason', label: 'Reason' },
              { key: 'amount', label: 'Amount', align: 'right' },
            ]}
            rows={data.refunds.map((r) => {
              const [label, tone] = REFUND_STATUS[r.status] ?? [r.status, 'neutral'];
              return {
                key: r.id,
                cells: {
                  date: formatDate(r.createdAt),
                  receipt: <span className="font-mono text-xs">{r.receiptNo ?? '—'}</span>,
                  source: r.source === 'RAZORPAY' ? 'Razorpay dashboard' : 'This app',
                  status: (
                    <>
                      <Badge tone={tone}>{label}</Badge>
                      {r.status === 'REVERSAL_FAILED' && <span className="ml-2 text-xs text-muted-foreground">It will be completed automatically; see Settings → Payment Gateway.</span>}
                    </>
                  ),
                  reason: r.reason ?? r.error ?? '',
                  amount: formatINR(r.amountPaise),
                },
              };
            })}
          />
        </>
      )}
    </div>
  );
}

function DefaultersReport() {
  const { data: years = [] } = useAcademicYearsQuery();
  const { data: classes = [] } = useClassesQuery();
  const [filters, setFilters] = useState({ upTo: '', classId: '', sectionId: '' });
  const year = years.find((y) => y.isCurrent) ?? years[0];
  const { data, isFetching, isError, error } = useDefaultersReportQuery(clean(filters));

  return (
    <div className="space-y-4">
      <section aria-label="Filters" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <FormField label="Dues up to" className="w-48">
          <Select value={filters.upTo || data?.upTo || ''} onChange={(e) => setFilters((f) => ({ ...f, upTo: e.target.value }))}>
            {(year ? sessionPeriods(year.startDate) : []).map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Class" className="w-40">
          <Select value={filters.classId} onChange={(e) => setFilters((f) => ({ ...f, classId: e.target.value, sectionId: '' }))}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Section" className="w-36">
          <Select value={filters.sectionId} disabled={!filters.classId} onChange={(e) => setFilters((f) => ({ ...f, sectionId: e.target.value }))}>
            <option value="">All sections</option>
            {sectionsOf(classes, filters.classId).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
        <Button variant="outline" className="ml-auto" onClick={() => openPdf(pdfUrl('defaulters/pdf', filters))}>
          <Download /> Download PDF
        </Button>
      </section>
      {isError && <Alert>{error?.message ?? 'Could not load the report.'}</Alert>}
      {isFetching && !data && <Spinner />}
      {data && (
        <>
          <dl aria-label="Totals" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Students with dues" value={String(data.totals.students)} />
            <Stat label="Due" value={data.totals.duePaise} />
            <Stat label="Late fee so far" value={data.totals.lateFeePaise} />
            <Stat label="Total payable" value={data.totals.payablePaise} tone="text-rose-700" />
          </dl>
          <DataTable
            label="Defaulters"
            empty="No student has dues up to this month."
            columns={[
              { key: 'cls', label: 'Class' },
              { key: 'student', label: 'Student' },
              { key: 'parent', label: 'Parent' },
              { key: 'phone', label: 'Mobile' },
              { key: 'months', label: 'Months', align: 'right' },
              { key: 'due', label: 'Due', align: 'right' },
              { key: 'late', label: 'Late fee', align: 'right' },
              { key: 'total', label: 'Payable', align: 'right' },
            ]}
            rows={data.items.map((d) => ({
              key: d.studentId,
              cells: {
                cls: [d.className, d.sectionName].filter(Boolean).join(' – '),
                student: (
                  <>
                    {d.name} <span className="text-xs text-muted-foreground">({d.admissionNo})</span>
                  </>
                ),
                parent: d.guardianName ?? '',
                phone: d.guardianPhone ?? '',
                months: d.months,
                due: formatINR(d.duePaise),
                late: formatINR(d.lateFeePaise),
                total: formatINR(d.payablePaise),
              },
            }))}
          />
          {data.classes.length > 0 && (
            <ul aria-label="Class totals" className="flex flex-wrap gap-2 text-sm">
              {data.classes.map((c) => (
                <li key={c.className} className="rounded-full border px-3 py-1">
                  {c.className}: {c.students} student(s) · {formatINR(c.payablePaise)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function ItemsSoldReport() {
  const [filters, setFilters] = useState({ dateFrom: '', dateTo: '' });
  const invalid = rangeError(filters.dateFrom, filters.dateTo);
  const { data, isFetching, isError, error } = useItemsSoldReportQuery(clean(filters), { skip: Boolean(invalid) });
  return (
    <div className="space-y-4">
      <section aria-label="Filters" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <FormField label="From date" className="w-44">
          <Input type="date" value={filters.dateFrom} onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))} />
        </FormField>
        <FormField label="To date" className="w-44">
          <Input type="date" value={filters.dateTo} onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))} />
        </FormField>
        <p className="text-sm text-muted-foreground">One-off charges added from a student&apos;s fees, such as tie, belt or registration.</p>
      </section>
      {invalid && <Alert>{invalid}</Alert>}
      {isError && <Alert>{error?.message ?? 'Could not load the report.'}</Alert>}
      {isFetching && !data && <Spinner />}
      {data && (
        <DataTable
          label="Items sold"
          empty="No one-off charges yet."
          columns={[
            { key: 'item', label: 'Item' },
            { key: 'count', label: 'Sold', align: 'right' },
            { key: 'billed', label: 'Billed', align: 'right' },
            { key: 'concession', label: 'Concession', align: 'right' },
            { key: 'collected', label: 'Collected', align: 'right' },
            { key: 'due', label: 'Due', align: 'right' },
          ]}
          rows={data.items.map((i) => ({ key: i.item, cells: { item: i.item, count: i.count, billed: formatINR(i.billedPaise), concession: formatINR(i.concessionPaise), collected: formatINR(i.collectedPaise), due: formatINR(i.duePaise) } }))}
        />
      )}
    </div>
  );
}

/** Reports (FR-026): collection (payments incl. voids and PDF), defaulters and items sold. */
export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'payments';
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Reports" description="Collection, voids, defaulters and items sold. Download a PDF of any list." />
      <div role="tablist" aria-label="Reports" className="flex gap-1 rounded-lg bg-muted p-1 sm:w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setParams(t.key === 'payments' ? {} : { tab: t.key })}
            className={cn('rounded-md px-3 py-1.5 text-sm font-medium', tab === t.key ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'payments' ? <PaymentsReport /> : tab === 'defaulters' ? <DefaultersReport /> : tab === 'online' ? <OnlinePaymentsReport /> : <ItemsSoldReport />}
    </section>
  );
}
