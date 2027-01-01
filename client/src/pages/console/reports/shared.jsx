import { Button } from '@/components/ui/button';
import { formatINR } from '@/lib/format';

export const MODE_LABELS = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque', CREDIT: 'Advance credit', RAZORPAY: 'Online (Razorpay)' };

/** Drops empty filters so they are not sent to the server. */
export const clean = (filters) => Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null));

export const pdfUrl = (path, filters) => {
  const { page: _page, limit: _limit, ...rest } = clean(filters);
  const query = new URLSearchParams(rest).toString();
  return `/api/v1/reports/${path}${query ? `?${query}` : ''}`;
};

export function Stat({ label, value, tone }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`text-lg font-semibold tabular-amount ${tone ?? ''}`}>{typeof value === 'number' ? formatINR(value) : value}</dd>
    </div>
  );
}

export function Pager({ meta, onPage }) {
  if (!meta || meta.total <= meta.limit) return null;
  const pages = Math.ceil(meta.total / meta.limit);
  return (
    <nav aria-label="Pages" className="flex items-center justify-end gap-2 text-sm">
      <span className="text-muted-foreground">
        Page {meta.page} of {pages} · {meta.total} records
      </span>
      <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
        Previous
      </Button>
      <Button variant="outline" size="sm" disabled={meta.page >= pages} onClick={() => onPage(meta.page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export function DataTable({ label, columns, rows, empty = 'Nothing to show for these filters.' }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm" aria-label={label}>
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`px-3 py-2 font-medium ${c.align === 'right' ? 'text-right' : ''}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-muted-foreground">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key}>
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 py-2 ${c.align === 'right' ? 'text-right tabular-amount' : ''}`}>
                    {row.cells[c.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
