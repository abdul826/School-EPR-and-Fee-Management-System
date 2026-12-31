import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Eye, GraduationCap, Hash, Pencil, Plus, Search } from 'lucide-react';
import { useAssignRollNumbersMutation, useStudentsQuery } from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { STAFF_ROLES } from '@/lib/roles';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader } from '@/components/ui/misc';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { CATEGORIES, CATEGORY_LABELS, ClassSectionFields, STATUS_LABELS, STATUS_TONES, sectionsOf, useStudentMasters } from './shared';
import { StudentFormDialog } from './StudentFormDialog';
import { StudentDetails } from './StudentDetails';

const PAGE_SIZE = 50;
const EMPTY_FILTERS = {
  q: '',
  academicYearId: '',
  classId: '',
  sectionId: '',
  status: 'ACTIVE',
  category: '',
  gender: '',
  busId: '',
  stoppageId: '',
  modeId: '',
  subCategory: '',
  admission: '',
  reported: '',
  hasAccess: '',
};

/** Only non-empty filters are sent to the API. */
export function toParams(filters, page = 1, limit = PAGE_SIZE) {
  const params = { page, limit };
  for (const [k, v] of Object.entries(filters)) if (v) params[k] = v;
  return params;
}

function RollNumbersDialog({ open, onClose, masters }) {
  const [assign, { isLoading }] = useAssignRollNumbersMutation();
  const [value, setValue] = useState({ classId: '', sectionId: '' });
  const [orderBy, setOrderBy] = useState('NAME');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const submit = async () => {
    setError(null);
    try {
      const r = await assign({ sectionId: value.sectionId, orderBy }).unwrap();
      setResult(`Roll numbers 1–${r.assigned} assigned.`);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>Update roll numbers</DialogTitle>
        <DialogDescription>Re-numbers the active students of a section in the current session, starting from 1.</DialogDescription>
        {error && <Alert>{error}</Alert>}
        {result && <Alert tone="success">{result}</Alert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <ClassSectionFields classes={masters.classes} classId={value.classId} sectionId={value.sectionId} onChange={setValue} />
          <FormField label="Order by">
            <Select value={orderBy} onChange={(e) => setOrderBy(e.target.value)}>
              <option value="NAME">Name (A–Z)</option>
              <option value="ADMISSION_NO">Admission number</option>
            </Select>
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button disabled={!value.sectionId || isLoading} onClick={submit}>
            Assign roll numbers
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Students directory (IMG-04). `toolbar`, `rowActions` and `detailActions` are
 * extension points for the features added in later milestones.
 */
export function StudentsPage({ toolbar, detailActions, rowBadges } = {}) {
  const user = useSelector(selectUser);
  const isStaff = STAFF_ROLES.includes(user?.role);
  const masters = useStudentMasters();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [rollDialog, setRollDialog] = useState(false);

  const params = useMemo(() => toParams(filters, page), [filters, page]);
  const { data, isLoading, isFetching, isError, error } = useStudentsQuery(params, { skip: masters.isLoading });
  const items = data?.items ?? [];
  const meta = data?.meta;
  const pages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  const set = (patch) => {
    setPage(1);
    setFilters((f) => ({ ...f, ...patch }));
  };
  const select = (key, label, options) => (
    <Select aria-label={label} value={filters[key]} onChange={(e) => set({ [key]: e.target.value })}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </Select>
  );

  if (!masters.isLoading && !masters.currentYear) {
    return (
      <section aria-labelledby="page-title" className="space-y-6">
        <PageHeader title="Students" />
        <Alert tone="warning">Set up the current academic session and classes first (Settings → Academic setup).</Alert>
      </section>
    );
  }

  return (
    <section aria-labelledby="page-title" className="space-y-5">
      <PageHeader
        title="Students"
        description="Add, manage, promote and export student records with their academic history."
        actions={
          isStaff && (
            <>
              {toolbar?.({ filters, params, masters })}
              <Button variant="outline" onClick={() => setRollDialog(true)}>
                <Hash /> Update roll numbers
              </Button>
              <Button onClick={() => setForm({ student: null })}>
                <Plus /> Add student
              </Button>
            </>
          )
        }
      />

      <div className="space-y-2 rounded-xl border bg-card p-3">
        <div className="grid gap-2 md:grid-cols-[2fr_repeat(4,1fr)]">
          <form
            role="search"
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: search.trim() });
            }}
          >
            <Input aria-label="Search students" placeholder="Search name, admission no, or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Button type="submit" variant="outline" aria-label="Search">
              <Search />
            </Button>
          </form>
          {select('academicYearId', 'Session', [['', `Current (${masters.currentYear?.name ?? ''})`], ...masters.years.filter((y) => !y.isCurrent).map((y) => [y.id, y.name])])}
          {select('classId', 'Class', [['', 'All classes'], ...masters.classes.map((c) => [c.id, c.name])])}
          <Select aria-label="Section" value={filters.sectionId} disabled={!filters.classId} onChange={(e) => set({ sectionId: e.target.value })}>
            <option value="">All sections</option>
            {sectionsOf(masters.classes, filters.classId).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          {select('status', 'Status', [['ACTIVE', 'Active'], ['LEFT', 'Left'], ['PASSED_OUT', 'Passed out'], ['ALL', 'All statuses']])}
        </div>
        <div className="grid gap-2 md:grid-cols-6">
          {select('category', 'Category', [['', 'All categories'], ...CATEGORIES.map((c) => [c, CATEGORY_LABELS[c]])])}
          {select('gender', 'Gender', [['', 'All genders'], ['MALE', 'Male'], ['FEMALE', 'Female'], ['OTHER', 'Other']])}
          {select('busId', 'Bus', [['', 'All buses'], ...masters.buses.map((b) => [b.id, b.busNumber])])}
          {select('stoppageId', 'Stop', [['', 'All stops'], ...masters.stoppages.map((s) => [s.id, s.name])])}
          {select('modeId', 'Transport mode', [['', 'All transport modes'], ...masters.modes.map((m) => [m.id, m.name])])}
          <Input aria-label="Sub-category" placeholder="Sub-category" value={filters.subCategory} onChange={(e) => set({ subCategory: e.target.value })} />
        </div>
        <div className="grid gap-2 md:grid-cols-6">
          {select('admission', 'Admissions', [['', 'All admissions'], ['NEW', 'New admissions'], ['OLD', 'Old students']])}
          {isStaff && select('reported', 'Reported', [['', 'Reported: any'], ['true', 'Reported to office'], ['false', 'Not reported']])}
          {isStaff && select('hasAccess', 'Parent login', [['', 'Parent login: any'], ['true', 'Has parent login'], ['false', 'No parent login']])}
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('');
              set(EMPTY_FILTERS);
            }}
          >
            Clear filters
          </Button>
        </div>
      </div>

      {meta && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {meta.academicYear.name} · {meta.summary.total} students · Boys {meta.summary.boys} · Girls {meta.summary.girls}
          {meta.summary.other ? ` · Other ${meta.summary.other}` : ''}
        </p>
      )}
      {(isLoading || masters.isLoading) && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load students.'}</Alert>}
      {data && items.length === 0 && (
        <EmptyState
          icon={GraduationCap}
          title={Object.entries(filters).some(([k, v]) => v && !(k === 'status' && v === 'ACTIVE')) ? 'No students match your filters' : 'No students yet'}
        />
      )}

      {items.length > 0 && (
        <div className={cn('overflow-x-auto rounded-xl border bg-card', isFetching && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-3 py-3 font-medium">Adm. No</th>
                <th scope="col" className="px-3 py-3 font-medium">Roll</th>
                <th scope="col" className="px-3 py-3 font-medium">Name</th>
                <th scope="col" className="px-3 py-3 font-medium">Class</th>
                <th scope="col" className="px-3 py-3 font-medium">Category</th>
                <th scope="col" className="px-3 py-3 font-medium">Parent</th>
                <th scope="col" className="px-3 py-3 font-medium">Status</th>
                <th scope="col" className="px-3 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((s) => (
                <tr key={s.id} className="hover:bg-accent/40">
                  <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap">{s.admissionNo}</td>
                  <td className="px-3 py-2.5">{s.enrollment?.rollNo ?? '—'}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{s.fullName}</div>
                    {s.isNewAdmission && <span className="text-xs text-primary">New admission</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {s.enrollment?.className} – {s.enrollment?.sectionName}
                  </td>
                  <td className="px-3 py-2.5">{CATEGORY_LABELS[s.category] ?? '—'}</td>
                  <td className="px-3 py-2.5">
                    <div>{s.guardian.name}</div>
                    <div className="text-xs text-muted-foreground">{s.guardian.phone}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={STATUS_TONES[s.status]}>{STATUS_LABELS[s.status]}</Badge>
                      {s.hasAccess && <Badge tone="success">Login</Badge>}
                      {s.teacherReport.isFlagged && <Badge tone="warning">Reported</Badge>}
                      {rowBadges?.(s)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setViewing(s.id)} aria-label={`View ${s.fullName}`}>
                        <Eye />
                      </Button>
                      {isStaff && (
                        <Button variant="ghost" size="icon" onClick={() => setForm({ student: s })} aria-label={`Edit ${s.fullName}`}>
                          <Pencil />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {meta && meta.total > meta.limit && (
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

      {form && (
        <StudentFormDialog
          student={form.student}
          masters={masters}
          defaults={{ classId: filters.classId, sectionId: filters.sectionId }}
          onClose={() => setForm(null)}
        />
      )}
      <Sheet open={Boolean(viewing)} onOpenChange={(o) => !o && setViewing(null)}>
        <SheetContent side="right" className="sm:max-w-lg" closeLabel="Close student">
          {viewing && <StudentDetails studentId={viewing} masters={masters} onEdit={(s) => setForm({ student: s })} actions={detailActions} onClose={() => setViewing(null)} />}
        </SheetContent>
      </Sheet>
      <RollNumbersDialog open={rollDialog} onClose={() => setRollDialog(false)} masters={masters} />
    </section>
  );
}
