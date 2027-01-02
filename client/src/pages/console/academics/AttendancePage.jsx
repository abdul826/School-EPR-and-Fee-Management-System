import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useClassesQuery, useCreateHolidayMutation, useDeleteHolidayMutation, useHolidaysQuery, useMarkStaffAttendanceMutation, useStaffAttendanceQuery } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/misc';
import { HolidayLine, RegisterView, RollCall } from './Attendance';
import { SectionPicker, Tabs, errorText, today } from './shared';

const TABS = [
  { key: 'students', label: 'Students' },
  { key: 'register', label: 'Register' },
  { key: 'staff', label: 'Staff' },
  { key: 'holidays', label: 'Holidays' },
];
const STAFF_STATUS = [
  ['PRESENT', 'Present'],
  ['ABSENT', 'Absent'],
  ['LEAVE', 'On leave'],
];

function StaffAttendance() {
  const [date, setDate] = useState(today());
  const [marks, setMarks] = useState({});
  const [message, setMessage] = useState(null);
  const { data, isFetching } = useStaffAttendanceQuery({ date });
  const [save, { isLoading }] = useMarkStaffAttendanceMutation();
  const statusOf = (s) => marks[s.staffId] ?? s.status ?? '';
  return (
    <section aria-label="Staff attendance" className="space-y-4">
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
          <Button variant="outline" onClick={() => setMarks(Object.fromEntries(data.staff.map((s) => [s.staffId, 'PRESENT'])))}>
            Mark all present
          </Button>
        )}
      </div>
      {isFetching && !data && <Spinner />}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {data?.closed && <Alert tone="info">No attendance today: {data.closed.title}</Alert>}
      {data && !data.closed && (
        <>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {data.staff.map((s) => (
              <li key={s.staffId} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="flex-1">
                  <span className="font-medium">{s.name}</span> <span className="text-muted-foreground">{s.designation ?? (s.staffType === 'TEACHING' ? 'Teacher' : 'Staff')}</span>
                </span>
                <Select aria-label={`Attendance of ${s.name}`} className="w-36" value={statusOf(s)} onChange={(e) => setMarks((m) => ({ ...m, [s.staffId]: e.target.value }))}>
                  <option value="" disabled>
                    Not marked
                  </option>
                  {STAFF_STATUS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </li>
            ))}
          </ul>
          <Button
            disabled={isLoading || Object.keys(marks).length === 0}
            onClick={async () => {
              try {
                await save({ date, entries: Object.entries(marks).map(([staffId, status]) => ({ staffId, status })) }).unwrap();
                setMarks({});
                setMessage({ tone: 'success', text: 'Staff attendance saved.' });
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

function Holidays() {
  const { data: classes = [] } = useClassesQuery();
  const { data: holidays = [], isFetching } = useHolidaysQuery({});
  const [create, { isLoading }] = useCreateHolidayMutation();
  const [remove] = useDeleteHolidayMutation();
  const [form, setForm] = useState({ title: '', startDate: '', endDate: '', classIds: [] });
  const [error, setError] = useState(null);
  return (
    <section aria-label="Holidays" className="space-y-4">
      <form
        className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await create({ title: form.title, startDate: form.startDate, ...(form.endDate ? { endDate: form.endDate } : {}), classIds: form.classIds }).unwrap();
            setForm({ title: '', startDate: '', endDate: '', classIds: [] });
          } catch (err) {
            setError(errorText(err));
          }
        }}
      >
        <FormField label="Holiday" className="sm:col-span-2">
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={100} />
        </FormField>
        <FormField label="From">
          <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
        </FormField>
        <FormField label="To (optional)">
          <Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
        </FormField>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1 text-sm font-medium">Applies to</legend>
          <p className="mb-1 text-xs text-muted-foreground">Leave every class unticked for the whole school.</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {classes.map((c) => (
              <label key={c.id} className="flex items-center gap-1">
                <input type="checkbox" checked={form.classIds.includes(c.id)} onChange={(e) => setForm({ ...form, classIds: e.target.checked ? [...form.classIds, c.id] : form.classIds.filter((x) => x !== c.id) })} />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex items-end">
          <Button type="submit" disabled={isLoading || form.title.trim().length < 2 || !form.startDate}>
            Add holiday
          </Button>
        </div>
        {error && <Alert className="sm:col-span-4">{error}</Alert>}
      </form>
      {isFetching && !holidays.length && <Spinner />}
      {!isFetching && holidays.length === 0 && <p className="text-sm text-muted-foreground">No holidays added yet. Sundays are always closed.</p>}
      <ul className="divide-y rounded-lg border bg-card text-sm">
        {holidays.map((h) => (
          <li key={h.id} className="flex items-center gap-3 px-3 py-2">
            <span className="flex-1">
              <HolidayLine holiday={h} />
            </span>
            <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Remove holiday ${h.title}`} onClick={() => remove(h.id)}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Attendance (FR-029/030): roll call, monthly register + PDF, staff attendance and holidays. */
export function AttendancePage() {
  const { data: classes = [] } = useClassesQuery();
  const [tab, setTab] = useState('students');
  const [sectionId, setSectionId] = useState('');
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Attendance" description="Take attendance, see the monthly register and manage holidays. Sundays are always closed." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Attendance sections" />
      {(tab === 'students' || tab === 'register') && (
        <div className="flex flex-wrap items-end gap-3">
          <SectionPicker classes={classes} value={sectionId} onChange={setSectionId} />
        </div>
      )}
      {tab === 'students' && <RollCall key={sectionId} sectionId={sectionId} />}
      {tab === 'register' && <RegisterView key={sectionId} sectionId={sectionId} />}
      {tab === 'staff' && <StaffAttendance />}
      {tab === 'holidays' && <Holidays />}
    </section>
  );
}
