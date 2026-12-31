import { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useRecycleBinQuery, useRestoreStudentMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader, formatDateTime } from '@/components/ui/misc';

function RestoreRow({ item }) {
  const [restore, { isLoading }] = useRestoreStudentMutation();
  const [admissionNo, setAdmissionNo] = useState('');
  const [error, setError] = useState(null);
  const needsNew = item.admissionNoInUse;
  return (
    <tr>
      <td className="px-4 py-3">
        <div className="font-medium">{item.fullName}</div>
        <div className="font-mono text-xs text-muted-foreground">{item.admissionNo}</div>
      </td>
      <td className="px-4 py-3">
        <div>{formatDateTime(item.deletedAt)}</div>
        <div className="text-xs text-muted-foreground">by {item.deletedBy ?? '—'}</div>
      </td>
      <td className="px-4 py-3">{item.deleteReason ?? '—'}</td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {needsNew && (
            <>
              <Badge tone="warning">Admission no. reused</Badge>
              <Input aria-label={`New admission number for ${item.fullName}`} placeholder="New admission no." className="h-8 w-40" value={admissionNo} onChange={(e) => setAdmissionNo(e.target.value)} />
            </>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={isLoading || (needsNew && !admissionNo.trim())}
            aria-label={`Restore ${item.fullName}`}
            onClick={async () => {
              setError(null);
              try {
                await restore({ id: item.id, admissionNo: needsNew ? admissionNo.trim() : undefined }).unwrap();
              } catch (err) {
                setError(err.message);
              }
            }}
          >
            <RotateCcw /> Restore
          </Button>
        </div>
        {error && <Alert className="mt-2">{error}</Alert>}
      </td>
    </tr>
  );
}

/** Recycle Bin (FR-012): deleted students, restorable by the School Super Admin. */
export function RecycleBinPage() {
  const { data: items = [], isLoading, isError, error } = useRecycleBinQuery();
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Recycle Bin" description="Students deleted by mistake can be restored with their full history." />
      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load the recycle bin.'}</Alert>}
      {!isLoading && !isError && items.length === 0 && <EmptyState icon={Trash2} title="The recycle bin is empty" />}
      {items.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Student</th>
                <th scope="col" className="px-4 py-3 font-medium">Deleted</th>
                <th scope="col" className="px-4 py-3 font-medium">Reason</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => (
                <RestoreRow key={item.id} item={item} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
