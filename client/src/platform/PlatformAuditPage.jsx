import { useState } from 'react';
import { History } from 'lucide-react';
import { usePlatformAuditLogsQuery } from './platformApi';
import { Button } from '@/components/ui/button';
import { Alert, Spinner } from '@/components/ui/form';
import { EmptyState, PageHeader, formatDateTime } from '@/components/ui/misc';

const PAGE_SIZE = 50;

function describe(entry) {
  const m = entry.metadata ?? {};
  if (entry.action === 'SCHOOL_ONBOARDED') return `${m.slug} → ${m.dbName}`;
  if (entry.action === 'SCHOOL_STATUS_CHANGED') return `${m.previous} → ${m.status}${m.reason ? ` (${m.reason})` : ''}`;
  if (entry.action === 'PLATFORM_ADMIN_CREATED') return m.email ?? '';
  return '';
}

/** Read-only, immutable platform audit trail (onboarding, status changes, platform sign-ins). */
export function PlatformAuditPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error } = usePlatformAuditLogsQuery({ page, limit: PAGE_SIZE });
  const items = data?.items ?? [];
  const total = data?.meta?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Audit log" description="Immutable record of platform actions. Entries cannot be edited or deleted." />
      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load the audit log.'}</Alert>}
      {!isLoading && !isError && items.length === 0 && <EmptyState icon={History} title="No audit entries yet" />}
      {items.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">When</th>
                <th scope="col" className="px-4 py-3 font-medium">Action</th>
                <th scope="col" className="px-4 py-3 font-medium">Details</th>
                <th scope="col" className="px-4 py-3 font-medium">By</th>
                <th scope="col" className="px-4 py-3 font-medium">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDateTime(e.createdAt)}</td>
                  <td className="px-4 py-3 font-mono text-xs">{e.action}</td>
                  <td className="px-4 py-3">{describe(e)}</td>
                  <td className="px-4 py-3">{e.actor}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{e.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE_SIZE && (
        <nav className="flex items-center justify-between text-sm" aria-label="Pagination">
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
}
