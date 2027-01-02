import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import { useExamsQuery, useTeacherOverviewQuery, useTimetableTeacherQuery } from '@/api/erpApi';
import { logout, selectUser } from '@/store/authSlice';
import { selectBranding } from '@/store/tenantSlice';
import { ROLE_LABELS } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { formatDate } from '@/components/ui/misc';
import { ConductPanel, HomeworkPanel } from '../console/academics/Classroom';
import { RegisterView, RollCall } from '../console/academics/Attendance';
import { MarksEntry, ResultsView } from '../console/academics/Marks';
import { TimetableGrid } from '../console/academics/TimetablePage';
import { Tabs, errorText } from '../console/academics/shared';
import { TeacherClassList } from './TeacherClassList';

const TABS = [
  { key: 'attendance', label: 'Attendance' },
  { key: 'homework', label: 'Homework' },
  { key: 'students', label: 'Students' },
  { key: 'conduct', label: 'Conduct' },
  { key: 'results', label: 'Results' },
  { key: 'timetable', label: 'Timetable' },
];

function OnlyClassTeacher({ what }) {
  return <Alert tone="info">Only the class teacher of this section can {what}. Choose a section you are the class teacher of.</Alert>;
}

function Results({ overview }) {
  const { data: exams = [], isLoading } = useExamsQuery({});
  const [examId, setExamId] = useState('');
  const exam = exams.find((e) => e.id === examId);
  const sections = exam ? overview.sections.filter((s) => s.classId === exam.classId).map((s) => ({ id: s.sectionId, label: s.label })) : [];
  return (
    <section aria-label="Exam results" className="space-y-4">
      <FormField label="Exam" className="w-72">
        <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
          <option value="">Choose exam</option>
          {exams.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} · {e.className}
            </option>
          ))}
        </Select>
      </FormField>
      {isLoading && <Spinner />}
      {!isLoading && exams.length === 0 && <p className="text-sm text-muted-foreground">No exams have been set up for your classes yet.</p>}
      {exam && (
        <>
          <MarksEntry key={`${exam.id}-${exam.status}`} exam={exam} sections={sections} />
          <h3 className="pt-2 font-semibold">Results</h3>
          <ResultsView exam={exam} />
        </>
      )}
    </section>
  );
}

function MyTimetable({ staffId }) {
  const { data, isFetching, isError, error } = useTimetableTeacherQuery(staffId);
  if (isFetching && !data) return <Spinner />;
  if (isError) return <Alert>{errorText(error)}</Alert>;
  return (
    <section aria-label="My timetable" className="space-y-4">
      <TimetableGrid slots={data.slots} showClass />
      {data.covers.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">Cover duties</h3>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {data.covers.map((c) => (
              <li key={c.id} className="px-3 py-2">
                {formatDate(c.date)} · period {c.period} · {c.className} {c.sectionName} · {c.subjectName} <span className="text-muted-foreground">(for {c.absentTeacherName})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Teacher Portal (IMG-19): the class teacher's attendance, homework, students, conduct, results and timetable. */
export function TeacherPortalPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const branding = useSelector(selectBranding);
  const { data: overview, isLoading, isError, error } = useTeacherOverviewQuery();
  const [tab, setTab] = useState('attendance');
  const [picked, setPicked] = useState('');
  const section = overview?.sections.find((s) => s.sectionId === picked) ?? overview?.sections[0];
  const needsSection = ['attendance', 'homework', 'conduct'].includes(tab);

  return (
    <div className="min-h-screen">
      <header className="flex h-16 items-center gap-3 border-b bg-card px-4 sm:px-6">
        <p className="truncate font-semibold">{branding?.name}</p>
        <div className="ml-auto flex items-center gap-3">
          <div className="text-right">
            <p className="text-sm font-medium">{user?.fullName}</p>
            <p className="text-xs text-muted-foreground">{ROLE_LABELS[user?.role]}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => dispatch(logout()).then(() => navigate('/login', { replace: true }))}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">Teacher Portal</h1>
        {isLoading && <Spinner />}
        {isError && <Alert>{errorText(error)}</Alert>}
        {overview && overview.sections.length === 0 && <Alert tone="info">You are not the class teacher of any section and have no periods in the timetable yet. Ask the school office to assign you.</Alert>}
        {overview && (
          <>
            {overview.sections.length > 0 && (
              <FormField label="Class and section" className="w-64">
                <Select value={section?.sectionId ?? ''} onChange={(e) => setPicked(e.target.value)}>
                  {overview.sections.map((s) => (
                    <option key={s.sectionId} value={s.sectionId}>
                      {s.label}
                      {s.isClassTeacher ? ' (class teacher)' : ''}
                    </option>
                  ))}
                </Select>
              </FormField>
            )}
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Teacher portal sections" />
            {needsSection && !section && <p className="text-sm text-muted-foreground">Nothing to show until you have a class.</p>}
            {tab === 'attendance' && section && (section.isClassTeacher ? (
              <div className="space-y-6">
                <RollCall key={section.sectionId} sectionId={section.sectionId} />
                <RegisterView key={`r-${section.sectionId}`} sectionId={section.sectionId} />
              </div>
            ) : (
              <OnlyClassTeacher what="take attendance" />
            ))}
            {tab === 'homework' && section && <HomeworkPanel key={section.sectionId} section={section} />}
            {tab === 'students' && <TeacherClassList />}
            {tab === 'conduct' && section && (section.isClassTeacher ? <ConductPanel key={section.sectionId} sectionId={section.sectionId} /> : <OnlyClassTeacher what="rate conduct" />)}
            {tab === 'results' && <Results overview={overview} />}
            {tab === 'timetable' && <MyTimetable staffId={overview.staffId} />}
            <p className="text-xs text-muted-foreground">Messages with parents and staff arrive with the next phase.</p>
          </>
        )}
      </main>
    </div>
  );
}
