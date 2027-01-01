import { useState } from 'react';
import { useClassesQuery, useConcessionsReportQuery } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { formatPeriod } from '@/lib/money';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, PageHeader, formatDate } from '@/components/ui/misc';
import { DataTable, Pager, Stat, clean } from './shared';

const TYPES = { NEW_ADMISSION: 'New admission', WRITE_OFF: 'Write-off', MANUAL: 'Concession' };

/** Detailed Concessions: every concession and write-off with its bill, reason and approver. */
export function ConcessionsPage() {
  const { data: classes = [] } = useClassesQuery();
  const [filters, setFilters] = useState({ dateFrom: '', dateTo: '', type: 'ALL', classId: '', includeReversed: 'false', page: 1 });
  const set = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const invalid = filters.dateFrom && filters.dateTo && filters.dateTo < filters.dateFrom ? 'The end date cannot be before the start date.' : null;
  const { data, isFetching, isError, error } = useConcessionsReportQuery(clean(filters), { skip: Boolean(invalid) });
  const summary = data?.meta.summary;

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Detailed Concessions" description="All concessions and write-offs with the bill, reason and who approved them." />
      <section aria-label="Filters" className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3 lg:grid-cols-5">
        <FormField label="From date">
          <Input type="date" value={filters.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} />
        </FormField>
        <FormField label="To date">
          <Input type="date" value={filters.dateTo} onChange={(e) => set({ dateTo: e.target.value })} />
        </FormField>
        <FormField label="Type">
          <Select value={filters.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="ALL">All types</option>
            {Object.entries(TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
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
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={filters.includeReversed === 'true'} onChange={(e) => set({ includeReversed: e.target.checked ? 'true' : 'false' })} />
          Include reversed
        </label>
      </section>
      {invalid && <Alert>{invalid}</Alert>}
      {isError && <Alert>{error?.message ?? 'Could not load the report.'}</Alert>}
      {isFetching && !data && <Spinner />}
      {summary && (
        <dl aria-label="Totals" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.entries(TYPES).map(([key, label]) => (
            <Stat key={key} label={`${label} (${summary.byType[key].count})`} value={summary.byType[key].amountPaise} />
          ))}
          <Stat label="Total given" value={summary.totalPaise} tone="text-rose-700" />
        </dl>
      )}
      {data && (
        <>
          <DataTable
            label="Concessions"
            empty="No concessions or write-offs for these filters."
            columns={[
              { key: 'date', label: 'Date' },
              { key: 'student', label: 'Student' },
              { key: 'cls', label: 'Class' },
              { key: 'bill', label: 'Bill' },
              { key: 'type', label: 'Type' },
              { key: 'reason', label: 'Reason' },
              { key: 'by', label: 'Approved by' },
              { key: 'amount', label: 'Amount', align: 'right' },
            ]}
            rows={data.items.map((c) => ({
              key: c.id,
              cells: {
                date: formatDate(c.date),
                student: (
                  <>
                    {c.student.name} <span className="text-xs text-muted-foreground">({c.student.admissionNo})</span>
                  </>
                ),
                cls: [c.className, c.sectionName].filter(Boolean).join(' – '),
                bill: (
                  <>
                    <span className="font-mono text-xs">{c.invoiceNo}</span> · {/^\d{4}-\d{2}$/.test(c.billingPeriod) ? formatPeriod(c.billingPeriod) : c.billingPeriod}
                  </>
                ),
                type: (
                  <>
                    {TYPES[c.type]}
                    {c.percentBp ? ` (${c.percentBp / 100}%)` : ''} {c.reversed && <Badge tone="danger">Reversed</Badge>}
                  </>
                ),
                reason: c.reason ?? c.headName ?? '',
                by: c.approvedBy ?? '',
                amount: formatINR(c.amountPaise),
              },
            }))}
          />
          <Pager meta={data.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} />
        </>
      )}
    </section>
  );
}
