import { useState } from 'react';
import { Flag } from 'lucide-react';
import { useReportStudentMutation, useStudentsQuery } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge } from '@/components/ui/misc';

function ReportForm({ student, onDone }) {
  const [report, { isLoading }] = useReportStudentMutation();
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          await report({ id: student.id, reason }).unwrap();
          onDone();
        } catch (err) {
          setError(err.message);
        }
      }}
    >
      {error && <Alert>{error}</Alert>}
      <FormField label={`Why report ${student.fullName}?`} required>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={reason.trim().length < 3 || isLoading}>
          Send to office
        </Button>
      </div>
    </form>
  );
}

/** Class teacher's own section (roles matrix: teacher reads students of assigned sections and can report them to the office). */
export function TeacherClassList() {
  const { data, isLoading, isError, error } = useStudentsQuery({ limit: 200, status: 'ACTIVE' });
  const [reporting, setReporting] = useState(null);
  const students = data?.items ?? [];
  if (isLoading) return <Spinner className="py-8" />;
  if (isError) return <Alert>{error?.message ?? 'Could not load your class.'}</Alert>;
  return (
    <section aria-labelledby="my-class-title" className="mt-6 rounded-xl border bg-card p-4 text-left shadow-sm">
      <h2 id="my-class-title" className="font-semibold">
        My class {students.length ? `· ${[...new Set(students.map((s) => `${s.enrollment?.className} – ${s.enrollment?.sectionName}`))].join(', ')}` : ''}
      </h2>
      {students.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">You are not the class teacher of any section yet. Ask the school office to assign you.</p>
      ) : (
        <ul className="mt-3 divide-y text-sm">
          {students.map((s) => (
            <li key={s.id} className="py-2">
              <div className="flex items-center gap-2">
                <span className="w-8 text-muted-foreground">{s.enrollment?.rollNo ?? '—'}</span>
                <span className="flex-1 font-medium">{s.fullName}</span>
                {s.teacherReport.isFlagged ? (
                  <Badge tone="warning">Reported</Badge>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setReporting(s.id)} aria-label={`Report ${s.fullName} to office`}>
                    <Flag /> Report to office
                  </Button>
                )}
              </div>
              {reporting === s.id && <ReportForm student={s} onDone={() => setReporting(null)} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
