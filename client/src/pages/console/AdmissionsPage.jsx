import { useState } from 'react';
import { Inbox, Search } from 'lucide-react';
import { useAdmissionsQuery, useClassesQuery, useConvertApplicationMutation, useUpdateAdmissionMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { ClassSectionFields } from '@/pages/console/students/shared';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader, formatDate, formatDateTime } from '@/components/ui/misc';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const STATUS = {
  NEW: { label: 'New', tone: 'primary' },
  CONTACTED: { label: 'Contacted', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};
const FILTERS = ['ALL', 'NEW', 'CONTACTED', 'APPROVED', 'REJECTED'];
// Must match the server workflow (admissions.service.js TRANSITIONS).
const NEXT = { NEW: ['CONTACTED', 'APPROVED', 'REJECTED'], CONTACTED: ['APPROVED', 'REJECTED'], REJECTED: ['CONTACTED'], APPROVED: [] };
const ACTION_LABEL = { CONTACTED: 'Mark contacted', APPROVED: 'Approve', REJECTED: 'Reject' };
const PAGE_SIZE = 20;

const GENDER = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };

function StatusBadge({ status }) {
  return <Badge tone={STATUS[status]?.tone}>{STATUS[status]?.label ?? status}</Badge>;
}

/** Approved application → student record in the chosen class/section of the current session. */
function ConvertSection({ application }) {
  const { data: classes = [] } = useClassesQuery();
  const [convert, { isLoading }] = useConvertApplicationMutation();
  const [value, setValue] = useState({ classId: '', sectionId: '' });
  const [gender, setGender] = useState(application.gender ?? '');
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  if (application.studentId || done) {
    return <Alert tone="success">Converted to a student record{done ? ` (admission no. ${done.admissionNo})` : ''}. Find it on the Students page.</Alert>;
  }
  const submit = async () => {
    setError(null);
    try {
      setDone(await convert({ id: application.id, ...value, ...(gender ? { gender } : {}) }).unwrap());
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  };
  return (
    <section className="space-y-3" aria-labelledby="convert-title">
      <h3 id="convert-title" className="text-sm font-semibold">
        Admit as student
      </h3>
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        <ClassSectionFields classes={classes} classId={value.classId} sectionId={value.sectionId} onChange={setValue} />
        <FormField label="Gender" required>
          <Select value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">Choose</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </Select>
        </FormField>
      </div>
      <Button disabled={!value.sectionId || !gender || isLoading} onClick={submit}>
        Create student record
      </Button>
    </section>
  );
}

function ApplicationDetail({ application, onClose }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [updateAdmission, { isLoading }] = useUpdateAdmissionMutation();
  const next = NEXT[application.status] ?? [];

  const move = async (status) => {
    setError(null);
    if (status === 'REJECTED' && !note.trim()) {
      setError('Please enter a reason before rejecting.');
      return;
    }
    try {
      await updateAdmission({ id: application.id, status, note: note.trim() || undefined }).unwrap();
      setNote('');
      onClose();
    } catch (err) {
      setError(err.message ?? 'Could not update the application.');
    }
  };

  const rows = [
    ['Class applying for', application.classApplied],
    ['Date of birth', application.dateOfBirth ? formatDate(application.dateOfBirth) : '—'],
    ['Gender', GENDER[application.gender] ?? '—'],
    ['Previous school', application.previousSchool ?? '—'],
    ['Parent / guardian', application.parentName],
    ['Mobile', application.phone],
    ['Email', application.email ?? '—'],
    ['Address', application.address ?? '—'],
    ['Message', application.message ?? '—'],
    ['Submitted', formatDateTime(application.createdAt)],
  ];

  return (
    <>
      <SheetHeader>
        <SheetTitle>{application.studentName}</SheetTitle>
        <SheetDescription>
          {application.applicationNo} · <StatusBadge status={application.status} />
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 overflow-y-auto px-5 pb-6">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="break-words whitespace-pre-line">{v}</dd>
            </div>
          ))}
        </dl>

        <section aria-labelledby="history-title">
          <h3 id="history-title" className="text-sm font-semibold">
            History
          </h3>
          <ol className="mt-2 space-y-2 border-l pl-4 text-sm">
            {application.history.map((h, i) => (
              <li key={i}>
                <StatusBadge status={h.status} /> <span className="text-muted-foreground">{formatDateTime(h.at)}</span>
                {h.note && <p className="mt-0.5 text-muted-foreground">{h.note}</p>}
              </li>
            ))}
          </ol>
        </section>

        {next.length > 0 ? (
          <section className="space-y-3" aria-labelledby="action-title">
            <h3 id="action-title" className="text-sm font-semibold">
              Update status
            </h3>
            {error && <Alert>{error}</Alert>}
            <FormField label="Note" hint="Required when rejecting.">
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
            </FormField>
            <div className="flex flex-wrap gap-2">
              {next.map((s) => (
                <Button key={s} variant={s === 'REJECTED' ? 'destructive' : s === 'APPROVED' ? 'default' : 'outline'} disabled={isLoading} onClick={() => move(s)}>
                  {ACTION_LABEL[s]}
                </Button>
              ))}
            </div>
          </section>
        ) : (
          <ConvertSection application={application} />
        )}
      </div>
    </>
  );
}

export function AdmissionsPage() {
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);

  const params = { page, limit: PAGE_SIZE, ...(status !== 'ALL' ? { status } : {}), ...(query ? { q: query } : {}) };
  const { data, isLoading, isFetching, isError, error, refetch } = useAdmissionsQuery(params);
  const items = data?.items ?? [];
  const meta = data?.meta;
  const selected = items.find((a) => a.id === selectedId) ?? null;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  const counts = meta?.byStatus ?? {};
  const allCount = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Admissions" description='Applications submitted from the public "Apply for Admission" form.' />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={status === f}
              onClick={() => {
                setStatus(f);
                setPage(1);
              }}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                status === f ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {f === 'ALL' ? 'All' : STATUS[f].label} <span className="tabular-amount text-muted-foreground">{f === 'ALL' ? allCount : counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <form
          role="search"
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
            setPage(1);
          }}
        >
          <Input aria-label="Search applications" placeholder="Search name, application no. or phone" value={search} onChange={(e) => setSearch(e.target.value)} className="w-72" />
          <Button type="submit" variant="outline" aria-label="Search">
            <Search />
          </Button>
        </form>
      </div>

      {isLoading && <Spinner className="py-12" />}
      {isError && (
        <Alert>
          {error?.message ?? 'Could not load applications.'}{' '}
          <Button variant="link" className="h-auto p-0" onClick={refetch}>
            Try again
          </Button>
        </Alert>
      )}

      {!isLoading && !isError && items.length === 0 && (
        <EmptyState icon={Inbox} title={query || status !== 'ALL' ? 'No applications match your filters' : 'No applications yet'}>
          {!query && status === 'ALL' && 'Applications from the public website will appear here.'}
        </EmptyState>
      )}

      {items.length > 0 && (
        <div className={cn('overflow-x-auto rounded-xl border bg-card', isFetching && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Application</th>
                <th scope="col" className="px-4 py-3 font-medium">Student</th>
                <th scope="col" className="px-4 py-3 font-medium">Class</th>
                <th scope="col" className="px-4 py-3 font-medium">Parent</th>
                <th scope="col" className="px-4 py-3 font-medium">Mobile</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Received</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((a) => (
                <tr key={a.id} className="hover:bg-accent/50">
                  <td className="px-4 py-3 font-medium whitespace-nowrap">
                    <button className="text-primary underline-offset-4 hover:underline" onClick={() => setSelectedId(a.id)}>
                      {a.applicationNo}
                    </button>
                  </td>
                  <td className="px-4 py-3">{a.studentName}</td>
                  <td className="px-4 py-3">{a.classApplied}</td>
                  <td className="px-4 py-3">{a.parentName}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{a.phone}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={a.status} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDate(a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {meta && meta.total > meta.limit && (
        <nav className="flex items-center justify-between text-sm" aria-label="Pagination">
          <span className="text-muted-foreground">
            Page {page} of {totalPages} · {meta.total} applications
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </nav>
      )}

      <Sheet open={Boolean(selected)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent side="right" className="sm:max-w-md" closeLabel="Close application">
          {selected && <ApplicationDetail key={selected.id + selected.status} application={selected} onClose={() => setSelectedId(null)} />}
        </SheetContent>
      </Sheet>
    </section>
  );
}
