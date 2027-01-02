import { useState } from 'react';
import { Download } from 'lucide-react';
import { useAttendanceRegisterQuery, useAttendanceRosterQuery, useMarkAttendanceMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, formatDate } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { errorText, openPdf, today } from './shared';

/** Roll call of one section for a day: toggle P / A per student, Mark all present, then Save. */
export function RollCall({ sectionId }) {
  const [date, setDate] = useState(today());
  const [marks, setMarks] = useState({});
  const [message, setMessage] = useState(null);
  const { data, isFetching, isError, error } = useAttendanceRosterQuery({ sectionId, date }, { skip: !sectionId });
  const [save, { isLoading: saving }] = useMarkAttendanceMutation();
  if (!sectionId) return <p className="text-sm text-muted-foreground">Choose a class and section to take attendance.</p>;

  const statusOf = (s) => marks[s.enrollmentId] ?? s.status;
  const students = data?.students ?? [];
  const present = students.filter((s) => statusOf(s) === 'PRESENT').length;
  const absent = students.filter((s) => statusOf(s) === 'ABSENT').length;
  const unmarked = students.length - present - absent;
  const set = (id, status) => {
    setMessage(null);
    setMarks((m) => ({ ...m, [id]: status }));
  };

  return (
    <section aria-label="Roll call" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Date" className="w-44">
          <Input
            type="date"
            max={today()}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setMarks({});
              setMessage(null);
            }}
          />
        </FormField>
        {data && !data.closed && (
          <Button variant="outline" disabled={!data.editable} onClick={() => setMarks(Object.fromEntries(students.map((s) => [s.enrollmentId, 'PRESENT'])))}>
            Mark all present
          </Button>
        )}
      </div>
      {isFetching && !data && <Spinner />}
      {isError && <Alert>{errorText(error)}</Alert>}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {data?.closed && <Alert tone="info">No attendance today: {data.closed.title}</Alert>}
      {data && !data.closed && !data.editable && <Alert tone="info">This day can no longer be changed by a teacher. Ask the school office.</Alert>}
      {data && !data.closed && (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {students.length} students · <span className="text-emerald-700">{present} present</span> · <span className="text-rose-700">{absent} absent</span>
            {unmarked > 0 ? ` · ${unmarked} not marked` : ''}
          </p>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {students.map((s) => (
              <li key={s.enrollmentId} className="flex items-center gap-3 px-3 py-2">
                <span className="w-8 text-muted-foreground tabular-amount">{s.rollNo ?? '—'}</span>
                <span className="flex-1 font-medium">{s.name}</span>
                <div role="group" aria-label={`Attendance of ${s.name}`} className="flex gap-1">
                  {[
                    ['PRESENT', 'P', 'Present'],
                    ['ABSENT', 'A', 'Absent'],
                  ].map(([value, short, long]) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={statusOf(s) === value ? (value === 'PRESENT' ? 'default' : 'destructive') : 'outline'}
                      aria-pressed={statusOf(s) === value}
                      aria-label={`${long}: ${s.name}`}
                      disabled={!data.editable}
                      onClick={() => set(s.enrollmentId, value)}
                    >
                      {short}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <Button
            disabled={!data.editable || saving || Object.keys(marks).length === 0}
            onClick={async () => {
              try {
                await save({ sectionId, date, entries: Object.entries(marks).map(([enrollmentId, status]) => ({ enrollmentId, status })) }).unwrap();
                setMarks({});
                setMessage({ tone: 'success', text: 'Attendance saved.' });
              } catch (err) {
                setMessage({ tone: 'error', text: errorText(err) });
              }
            }}
          >
            Save attendance
          </Button>
        </>
      )}
    </section>
  );
}

const CELL = { P: 'text-emerald-700', A: 'bg-rose-100 font-semibold text-rose-700', S: 'bg-muted text-muted-foreground', H: 'bg-amber-100 text-amber-800' };

/** A month of a section: P / A per day with Sundays and holidays marked, totals and a PDF. */
export function RegisterView({ sectionId }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const { data, isFetching, isError, error } = useAttendanceRegisterQuery({ sectionId, month }, { skip: !sectionId });
  if (!sectionId) return <p className="text-sm text-muted-foreground">Choose a class and section to see the register.</p>;
  return (
    <section aria-label="Attendance register" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Month" className="w-44">
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </FormField>
        <Button variant="outline" disabled={!data} onClick={() => openPdf('/attendance/register/pdf', { sectionId, month })}>
          <Download /> Download PDF
        </Button>
      </div>
      {isFetching && !data && <Spinner />}
      {isError && <Alert>{errorText(error)}</Alert>}
      {data && (
        <>
          <p className="text-sm text-muted-foreground">
            {data.className} – {data.sectionName} · {data.workingDays} working days · P present, A absent, S Sunday, H holiday
          </p>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-xs" aria-label="Register">
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-2 py-2 text-left">
                    Student
                  </th>
                  {data.days.map((d) => (
                    <th key={d} scope="col" className="px-1 py-2 text-center font-medium">
                      {Number(d.slice(8))}
                    </th>
                  ))}
                  <th scope="col" className="px-2 py-2 text-right">
                    P
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    A
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    %
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.students.map((s) => (
                  <tr key={s.enrollmentId}>
                    <th scope="row" className="px-2 py-1 text-left font-medium whitespace-nowrap">
                      {s.name}
                    </th>
                    {s.cells.map((c, i) => (
                      <td key={data.days[i]} className={cn('px-1 py-1 text-center', CELL[c])}>
                        {c}
                      </td>
                    ))}
                    <td className="px-2 py-1 text-right tabular-amount">{s.present}</td>
                    <td className="px-2 py-1 text-right tabular-amount">{s.absent}</td>
                    <td className="px-2 py-1 text-right tabular-amount">{s.percent ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export function HolidayLine({ holiday }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-medium">{holiday.title}</span>
      <span className="text-muted-foreground">{holiday.startDate === holiday.endDate ? formatDate(holiday.startDate) : `${formatDate(holiday.startDate)} – ${formatDate(holiday.endDate)}`}</span>
      <Badge tone={holiday.wholeSchool ? 'primary' : 'neutral'}>{holiday.wholeSchool ? 'Whole school' : 'Some classes'}</Badge>
    </span>
  );
}
