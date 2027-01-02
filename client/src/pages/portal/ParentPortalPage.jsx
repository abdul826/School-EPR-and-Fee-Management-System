import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { Download, LogOut, Wallet } from 'lucide-react';
import {
  usePortalAcademicChildrenQuery,
  usePortalChildAttendanceQuery,
  usePortalChildConductQuery,
  usePortalChildExamScheduleQuery,
  usePortalChildHomeworkQuery,
  usePortalChildResultsQuery,
  usePortalChildTimetableQuery,
  usePortalChildrenQuery,
} from '@/api/erpApi';
import { logout, selectUser } from '@/store/authSlice';
import { selectBranding } from '@/store/tenantSlice';
import { formatINR } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, formatDate } from '@/components/ui/misc';
import { TimetableGrid } from '../console/academics/TimetablePage';
import { Tabs, errorText, openPdf, today } from '../console/academics/shared';

const Loading = ({ query }) => (query.isFetching && !query.data ? <Spinner /> : query.isError ? <Alert>{errorText(query.error)}</Alert> : null);

function Attendance({ childId }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const q = usePortalChildAttendanceQuery({ id: childId, month });
  const d = q.data;
  return (
    <section aria-label="Attendance" className="space-y-3">
      <FormField label="Month" className="w-44">
        <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </FormField>
      <Loading query={q} />
      {d && (
        <>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            {[
              ['Present this month', d.present],
              ['Absent this month', d.absent],
              ['Whole session', d.session.percent == null ? '—' : `${d.session.percent}%`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {d.days.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attendance has been taken in this month.</p>
          ) : (
            <ul aria-label="Days" className="flex flex-wrap gap-1.5">
              {d.days.map((x) => (
                <li key={x.date} title={formatDate(x.date)} className={`flex size-9 flex-col items-center justify-center rounded-md border text-xs ${x.status === 'ABSENT' ? 'border-rose-300 bg-rose-50 text-rose-700' : 'text-emerald-700'}`}>
                  <span>{Number(x.date.slice(8))}</span>
                  <span className="font-semibold">{x.status === 'ABSENT' ? 'A' : 'P'}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Homework({ childId }) {
  const q = usePortalChildHomeworkQuery({ id: childId });
  return (
    <section aria-label="Homework" className="space-y-3">
      <Loading query={q} />
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No homework has been posted.</p>}
      <ul className="space-y-2">
        {q.data?.map((h) => (
          <li key={h.id} className="rounded-lg border bg-card p-3 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{h.title}</span>
              <Badge tone="primary">{h.subjectName}</Badge>
              {h.overdue && <Badge tone="neutral">Past due</Badge>}
            </p>
            {h.description && <p className="mt-1 text-muted-foreground">{h.description}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              Given {formatDate(h.givenDate)} · due {formatDate(h.dueDate)}
              {h.teacherName ? ` · ${h.teacherName}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Conduct({ childId }) {
  const q = usePortalChildConductQuery({ id: childId });
  return (
    <section aria-label="Conduct" className="space-y-3">
      <Loading query={q} />
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">Conduct has not been rated yet.</p>}
      <ul className="space-y-2">
        {q.data?.map((c) => (
          <li key={c.weekStart} className="rounded-lg border bg-card p-3 text-sm">
            <p className="font-medium">Week of {formatDate(c.weekStart)}</p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {[
                ['Studies', c.studies],
                ['Dress', c.dress],
                ['Discipline', c.discipline],
                ['Hygiene', c.hygiene],
              ].map(([label, value]) => (
                <span key={label}>
                  {label}: <strong>{value}/10</strong>
                </span>
              ))}
            </p>
            {c.remarks && <p className="mt-1 text-muted-foreground">{c.remarks}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Results({ childId }) {
  const q = usePortalChildResultsQuery({ id: childId });
  return (
    <section aria-label="Results" className="space-y-3">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={() => openPdf(`/portal/academics/children/${childId}/report-cards/pdf`)}>
          <Download /> Report card (PDF)
        </Button>
      </div>
      <Loading query={q} />
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No results have been published yet.</p>}
      {q.data?.map((r) => (
        <article key={r.examId} aria-label={r.name} className="rounded-lg border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{r.name}</h3>
            <Badge tone={r.result === 'PASS' ? 'success' : 'danger'}>{r.result === 'PASS' ? 'Pass' : 'Fail'}</Badge>
            <span className="ml-auto font-semibold">{r.percent}%</span>
          </div>
          <p className="text-muted-foreground">
            {r.total} / {r.maxTotal}
            {r.grade ? ` · Grade ${r.grade}` : ''}
            {r.classRank ? ` · Class rank ${r.classRank} of ${r.classSize}` : ''}
          </p>
          <ul className="mt-2 divide-y rounded-md border">
            {r.subjects.map((s) => (
              <li key={s.subjectName} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex-1">{s.subjectName}</span>
                <span className={s.passed ? '' : 'text-rose-700'}>
                  {s.absent ? 'Absent' : s.marks} / {s.maxMarks}
                </span>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}

function Schedule({ childId }) {
  const q = usePortalChildExamScheduleQuery({ id: childId });
  return (
    <section aria-label="Exam schedule" className="space-y-3">
      <Loading query={q} />
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No upcoming exams.</p>}
      {q.data?.map((e) => (
        <article key={e.examId} aria-label={e.name} className="rounded-lg border bg-card p-4 text-sm">
          <h3 className="font-semibold">{e.name}</h3>
          <ul className="mt-2 divide-y rounded-md border">
            {e.subjects.map((s) => (
              <li key={s.subjectName} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                <span className="flex-1 font-medium">{s.subjectName}</span>
                <span>{formatDate(s.date)}</span>
                {s.startTime && (
                  <span className="text-muted-foreground">
                    {s.startTime}
                    {s.endTime ? ` – ${s.endTime}` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {e.instructions && <p className="mt-2 text-xs text-muted-foreground">{e.instructions}</p>}
        </article>
      ))}
    </section>
  );
}

function Timetable({ childId }) {
  const q = usePortalChildTimetableQuery({ id: childId });
  return (
    <section aria-label="Timetable" className="space-y-3">
      <Loading query={q} />
      {q.data && <TimetableGrid slots={q.data.slots} />}
    </section>
  );
}

/** Parent / student portal (IMG-20…27): fees, attendance, homework, conduct, results, exam schedule and timetable per child. */
export function ParentPortalPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const branding = useSelector(selectBranding);
  const isParent = user?.role === 'PARENT';
  const { data: children = [], isLoading, isError, error } = usePortalAcademicChildrenQuery();
  const { data: fees = [] } = usePortalChildrenQuery(undefined, { skip: !isParent });
  const [picked, setPicked] = useState('');
  const [tab, setTab] = useState('attendance');
  const child = children.find((c) => c.id === picked) ?? children[0];
  const due = fees.find((f) => f.id === child?.id);
  const tabs = [
    { key: 'attendance', label: 'Attendance' },
    { key: 'homework', label: 'Homework' },
    { key: 'conduct', label: 'Conduct' },
    { key: 'results', label: 'Results' },
    { key: 'schedule', label: 'Exam schedule' },
    { key: 'timetable', label: 'Timetable' },
  ];

  return (
    <div className="min-h-screen">
      <header className="flex h-16 items-center gap-3 border-b bg-card px-4 sm:px-6">
        <p className="truncate font-semibold">{branding?.name}</p>
        <div className="ml-auto flex items-center gap-3">
          <p className="text-sm font-medium">{user?.fullName}</p>
          <Button variant="outline" size="sm" onClick={() => dispatch(logout()).then(() => navigate('/login', { replace: true }))}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">Parent Portal</h1>
        {isLoading && <Spinner />}
        {isError && <Alert>{errorText(error)}</Alert>}
        {!isLoading && !isError && children.length === 0 && <Alert tone="info">No students are linked to this login yet. Please contact the school office.</Alert>}
        {child && (
          <>
            {children.length > 1 && (
              <FormField label="Child" className="w-64">
                <Select value={child.id} onChange={(e) => setPicked(e.target.value)}>
                  {children.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.className} {c.sectionName})
                    </option>
                  ))}
                </Select>
              </FormField>
            )}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
              <div>
                <p className="text-lg font-semibold">{child.name}</p>
                <p className="text-sm text-muted-foreground">
                  {[child.className, child.sectionName].filter(Boolean).join(' – ')} · {child.admissionNo}
                  {child.rollNo ? ` · Roll ${child.rollNo}` : ''}
                </p>
              </div>
              {isParent && (
                <Link to="/portal/fees" className="ml-auto flex items-center gap-3 rounded-lg border p-3 hover:bg-muted/50">
                  <Wallet className="size-5 text-primary" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-medium">Fees &amp; receipts</span>
                    <span className="block text-xs text-muted-foreground">{due ? (due.outstandingPaise > 0 ? `${formatINR(due.outstandingPaise)} due` : 'No fees due') : 'See dues and pay online'}</span>
                  </span>
                </Link>
              )}
            </div>
            <Tabs tabs={tabs} value={tab} onChange={setTab} label="Child sections" />
            {tab === 'attendance' && <Attendance key={child.id} childId={child.id} />}
            {tab === 'homework' && <Homework key={child.id} childId={child.id} />}
            {tab === 'conduct' && <Conduct key={child.id} childId={child.id} />}
            {tab === 'results' && <Results key={child.id} childId={child.id} />}
            {tab === 'schedule' && <Schedule key={child.id} childId={child.id} />}
            {tab === 'timetable' && <Timetable key={child.id} childId={child.id} />}
          </>
        )}
      </main>
    </div>
  );
}
