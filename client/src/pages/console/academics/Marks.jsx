import { useState } from 'react';
import { Download } from 'lucide-react';
import { useExamMarksQuery, useExamResultsQuery, useSaveMarksMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge } from '@/components/ui/misc';
import { errorText } from './shared';

/** Marks of one subject for one section: type marks or tick Absent, then Save. Locked once the results are published. */
export function MarksEntry({ exam, sections }) {
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? '');
  const [subjectId, setSubjectId] = useState(exam.subjects[0]?.subjectId ?? '');
  const [edits, setEdits] = useState({});
  const [message, setMessage] = useState(null);
  const { data, isFetching, isError, error } = useExamMarksQuery({ id: exam.id, sectionId, subjectId }, { skip: !sectionId || !subjectId });
  const [save, { isLoading }] = useSaveMarksMutation();
  const locked = exam.status === 'PUBLISHED' || data?.locked;
  const reset = () => {
    setEdits({});
    setMessage(null);
  };
  const valueOf = (s) => edits[s.enrollmentId] ?? { marks: s.marks == null ? '' : String(s.marks), absent: s.absent };
  const patch = (s, change) => {
    setMessage(null);
    setEdits((e) => ({ ...e, [s.enrollmentId]: { ...valueOf(s), ...change } }));
  };
  const max = data?.subject.maxMarks;

  return (
    <section aria-label="Marks entry" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Section" className="w-44">
          <Select
            value={sectionId}
            onChange={(e) => {
              setSectionId(e.target.value);
              reset();
            }}
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Subject" className="w-48">
          <Select
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              reset();
            }}
          >
            {exam.subjects.map((s) => (
              <option key={s.subjectId} value={s.subjectId}>
                {s.subjectName}
              </option>
            ))}
          </Select>
        </FormField>
        {data && (
          <p className="pb-2 text-sm text-muted-foreground">
            Maximum {data.subject.maxMarks} · pass {data.subject.passMarks}
          </p>
        )}
      </div>
      {locked && <Alert tone="info">Results are published, so marks are locked. Ask the school office to unpublish them to make a change.</Alert>}
      {isFetching && !data && <Spinner />}
      {isError && <Alert>{errorText(error)}</Alert>}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {data && (
        <>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {data.students.map((s) => {
              const v = valueOf(s);
              const bad = v.marks !== '' && (Number.isNaN(Number(v.marks)) || Number(v.marks) < 0 || Number(v.marks) > max);
              return (
                <li key={s.enrollmentId} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="w-8 text-muted-foreground tabular-amount">{s.rollNo ?? '—'}</span>
                  <span className="min-w-40 flex-1 font-medium">{s.name}</span>
                  <Input aria-label={`Marks of ${s.name}`} aria-invalid={bad} inputMode="decimal" className="w-24" disabled={locked || v.absent} value={v.absent ? '' : v.marks} onChange={(e) => patch(s, { marks: e.target.value })} />
                  <label className="flex items-center gap-1">
                    <input type="checkbox" disabled={locked} checked={v.absent} onChange={(e) => patch(s, { absent: e.target.checked, marks: '' })} aria-label={`Absent: ${s.name}`} />
                    Absent
                  </label>
                </li>
              );
            })}
          </ul>
          <Button
            disabled={locked || isLoading || Object.keys(edits).length === 0}
            onClick={async () => {
              const entries = Object.entries(edits).map(([enrollmentId, v]) => ({ enrollmentId, absent: v.absent, marks: v.absent || v.marks === '' ? null : Number(v.marks) }));
              try {
                await save({ id: exam.id, sectionId, subjectId, entries }).unwrap();
                setEdits({});
                setMessage({ tone: 'success', text: 'Marks saved.' });
              } catch (err) {
                setMessage({ tone: 'error', text: errorText(err) });
              }
            }}
          >
            Save marks
          </Button>
        </>
      )}
    </section>
  );
}

const RESULT = { PASS: ['Pass', 'success'], FAIL: ['Fail', 'danger'], INCOMPLETE: ['Marks missing', 'warning'] };

/** Results of an exam: marks by subject, total, percentage, Pass / Fail and ranks. */
export function ResultsView({ exam, sectionId }) {
  const { data, isFetching, isError, error } = useExamResultsQuery({ id: exam.id, ...(sectionId ? { sectionId } : {}) });
  if (isFetching && !data) return <Spinner />;
  if (isError) return <Alert>{errorText(error)}</Alert>;
  const s = data.summary;
  return (
    <section aria-label="Results" className="space-y-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {s.students} students · {s.passed} passed · {s.failed} failed{s.incomplete ? ` · ${s.incomplete} with marks missing` : ''}
      </p>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm" aria-label="Results">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2">
                Rank
              </th>
              <th scope="col" className="px-3 py-2">
                Student
              </th>
              {data.exam.subjects.map((x) => (
                <th key={x.subjectId} scope="col" className="px-3 py-2 text-right">
                  {x.subjectName} ({x.maxMarks})
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-right">
                Total
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                %
              </th>
              <th scope="col" className="px-3 py-2">
                Result
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.rows.map((r) => {
              const [label, tone] = RESULT[r.result];
              return (
                <tr key={r.enrollmentId}>
                  <td className="px-3 py-2 tabular-amount">{r.classRank ?? '—'}</td>
                  <td className="px-3 py-2 font-medium">
                    {r.name} <span className="text-xs text-muted-foreground">{r.sectionName}</span>
                  </td>
                  {r.subjects.map((x) => (
                    <td key={x.subjectId} className={`px-3 py-2 text-right tabular-amount ${x.entered && !x.passed ? 'text-rose-700' : ''}`}>
                      {!x.entered ? '—' : x.absent ? 'AB' : x.marks}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right tabular-amount">{r.total}</td>
                  <td className="px-3 py-2 text-right tabular-amount">{r.percent}</td>
                  <td className="px-3 py-2">
                    <Badge tone={tone}>{label}</Badge>
                    {r.grade ? <span className="ml-2 text-xs">{r.grade}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DownloadButton({ children, ...props }) {
  return (
    <Button variant="outline" {...props}>
      <Download /> {children}
    </Button>
  );
}
