import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useAssignCoverMutation, useClassesQuery, useClearSlotMutation, useCoverPlanQuery, useRemoveCoverMutation, useSetSlotMutation, useStaffQuery, useSubjectsQuery, useTimetableSectionQuery, useTimetableTeacherQuery } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { DAY_NAMES, SectionPicker, Tabs, errorText, today } from './shared';

const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];
const DAYS = [1, 2, 3, 4, 5, 6];

/** A weekly grid (periods down, days across). Cells are buttons when `onPick` is given. */
export function TimetableGrid({ slots, onPick, showClass = false }) {
  const at = (day, period) => slots.find((s) => s.day === day && s.period === period);
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-xs" aria-label="Timetable">
        <thead className="bg-muted/50">
          <tr>
            <th scope="col" className="px-2 py-2 text-left">
              Period
            </th>
            {DAYS.map((d) => (
              <th key={d} scope="col" className="px-2 py-2 text-left">
                {DAY_NAMES[d]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {PERIODS.map((p) => (
            <tr key={p}>
              <th scope="row" className="px-2 py-2 text-left font-medium">
                {p}
              </th>
              {DAYS.map((d) => {
                const s = at(d, p);
                const text = s ? (
                  <>
                    <span className="block font-medium">{s.subjectName}</span>
                    <span className="block text-muted-foreground">{showClass ? `${s.className} ${s.sectionName}` : (s.teacherName ?? 'No teacher')}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">{onPick ? '+ Add' : '—'}</span>
                );
                return (
                  <td key={d} className="min-w-24 p-1 align-top">
                    {onPick ? (
                      <button type="button" className="w-full rounded-md p-1 text-left hover:bg-accent" aria-label={`${DAY_NAMES[d]} period ${p}${s ? `: ${s.subjectName}` : ' empty'}`} onClick={() => onPick(d, p, s)}>
                        {text}
                      </button>
                    ) : (
                      <div className="p-1">{text}</div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SlotDialog({ sectionId, day, period, slot, subjects, teachers, onClose }) {
  const [setSlot, { isLoading }] = useSetSlotMutation();
  const [clear] = useClearSlotMutation();
  const [form, setForm] = useState({ subjectId: slot?.subjectId ?? '', teacherId: slot?.teacherId ?? '' });
  const [error, setError] = useState(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>
          {DAY_NAMES[day]} · period {period}
        </DialogTitle>
        <DialogDescription>Choose the subject and the teacher. A teacher cannot be in two classes in the same period.</DialogDescription>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await setSlot({ sectionId, day, period, subjectId: form.subjectId, teacherId: form.teacherId || null }).unwrap();
              onClose();
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          {error && <Alert>{error}</Alert>}
          <FormField label="Subject" required>
            <Select value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
              <option value="">Choose subject</option>
              {subjects.filter((s) => s.isActive).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Teacher">
            <Select value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: e.target.value })}>
              <option value="">No teacher yet</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </Select>
          </FormField>
          <DialogFooter>
            {slot && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-destructive"
                onClick={async () => {
                  await clear({ sectionId, day, period });
                  onClose();
                }}
              >
                <Trash2 /> Clear period
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || !form.subjectId}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ClassTimetable() {
  const { data: classes = [] } = useClassesQuery();
  const { data: subjects = [] } = useSubjectsQuery();
  const { data: staff = [] } = useStaffQuery({ staffType: 'TEACHING' });
  const [sectionId, setSectionId] = useState('');
  const [editing, setEditing] = useState(null);
  const { data, isFetching, isError, error } = useTimetableSectionQuery(sectionId, { skip: !sectionId });
  const teachers = staff.filter((t) => t.isActive !== false);
  return (
    <section aria-label="Class timetable" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SectionPicker classes={classes} value={sectionId} onChange={setSectionId} />
      </div>
      {!sectionId && <p className="text-sm text-muted-foreground">Choose a class and section. Click a period to set its subject and teacher.</p>}
      {isFetching && !data && <Spinner />}
      {isError && <Alert>{errorText(error)}</Alert>}
      {data && <TimetableGrid slots={data.slots} onPick={(day, period, slot) => setEditing({ day, period, slot })} />}
      {editing && <SlotDialog key={`${editing.day}-${editing.period}`} sectionId={sectionId} {...editing} subjects={subjects} teachers={teachers} onClose={() => setEditing(null)} />}
    </section>
  );
}

function TeacherTimetable() {
  const { data: teachers = [] } = useStaffQuery({ staffType: 'TEACHING' });
  const [teacherId, setTeacherId] = useState('');
  const { data, isFetching } = useTimetableTeacherQuery(teacherId, { skip: !teacherId });
  return (
    <section aria-label="Teacher timetable" className="space-y-4">
      <FormField label="Teacher" className="w-64">
        <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
          <option value="">Choose teacher</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fullName}
            </option>
          ))}
        </Select>
      </FormField>
      {isFetching && !data && <Spinner />}
      {data && <TimetableGrid slots={data.slots} showClass />}
    </section>
  );
}

function CoverPlan() {
  const [date, setDate] = useState(today());
  const { data, isFetching, isError, error } = useCoverPlanQuery({ date });
  const [assign] = useAssignCoverMutation();
  const [remove] = useRemoveCoverMutation();
  const [message, setMessage] = useState(null);
  const run = async (fn) => {
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setMessage(errorText(err));
    }
  };
  return (
    <section aria-label="Substitution" className="space-y-4">
      <FormField label="Date" className="w-44">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </FormField>
      <p className="text-sm text-muted-foreground">Teachers marked absent or on leave in Attendance → Staff need cover. Free teachers are listed for every period.</p>
      {isFetching && !data && <Spinner />}
      {isError && <Alert>{errorText(error)}</Alert>}
      {message && <Alert>{message}</Alert>}
      {data && (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm" aria-label="Cover plan">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Period
                </th>
                <th scope="col" className="px-3 py-2">
                  Needs cover
                </th>
                <th scope="col" className="px-3 py-2">
                  Free teachers
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.periods.map((p) => (
                <tr key={p.period} className="align-top">
                  <th scope="row" className="px-3 py-2 text-left">
                    {p.period}
                  </th>
                  <td className="px-3 py-2">
                    {p.needs.length === 0 && <span className="text-muted-foreground">—</span>}
                    {p.needs.map((n) => (
                      <div key={n.id} className="mb-2 flex flex-wrap items-center gap-2">
                        <span>
                          {n.className} {n.sectionName} · {n.subjectName} <span className="text-muted-foreground">({n.absentTeacherName} absent)</span>
                        </span>
                        {n.substitution ? (
                          <>
                            <Badge tone="success">Covered by {n.substitution.substituteName}</Badge>
                            <Button size="sm" variant="ghost" aria-label={`Remove cover for ${n.className} ${n.sectionName} period ${p.period}`} onClick={() => run(() => remove(n.substitution.id).unwrap())}>
                              Remove
                            </Button>
                          </>
                        ) : (
                          <Select
                            aria-label={`Cover for ${n.className} ${n.sectionName} period ${p.period}`}
                            className="w-44"
                            value=""
                            onChange={(e) => e.target.value && run(() => assign({ date, period: p.period, sectionId: n.sectionId, substituteTeacherId: e.target.value }).unwrap())}
                          >
                            <option value="">Assign cover…</option>
                            {p.freeTeachers.map((t) => (
                              <option key={t.teacherId} value={t.teacherId}>
                                {t.name}
                              </option>
                            ))}
                          </Select>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {p.freeCount} free{p.freeCount ? `: ${p.freeTeachers.map((t) => t.name).join(', ')}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Timetable (FR-036): class timetable with a teacher-clash guard, teacher timetables and substitution cover. */
export function TimetablePage() {
  const [tab, setTab] = useState('class');
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Timetable" description="Plan each class's week, see a teacher's week, and arrange cover for absent teachers." />
      <Tabs
        tabs={[
          { key: 'class', label: 'Class timetable' },
          { key: 'teacher', label: 'Teacher timetable' },
          { key: 'cover', label: 'Substitution' },
        ]}
        value={tab}
        onChange={setTab}
        label="Timetable sections"
      />
      {tab === 'class' && <ClassTimetable />}
      {tab === 'teacher' && <TeacherTimetable />}
      {tab === 'cover' && <CoverPlan />}
    </section>
  );
}
