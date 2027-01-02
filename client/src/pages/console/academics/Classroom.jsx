import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useConductSheetQuery, useHomeworkListQuery, usePostHomeworkMutation, useRemoveHomeworkMutation, useSaveConductMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { formatDate } from '@/components/ui/misc';
import { errorText, today } from './shared';

/** Homework of one section: post new homework for a subject the teacher may act on, and remove old ones. */
export function HomeworkPanel({ section }) {
  const { data: list = [], isFetching } = useHomeworkListQuery({ sectionId: section.sectionId });
  const [post, { isLoading }] = usePostHomeworkMutation();
  const [remove] = useRemoveHomeworkMutation();
  const [form, setForm] = useState({ subjectId: '', title: '', description: '', dueDate: '' });
  const [message, setMessage] = useState(null);
  const set = (patch) => {
    setMessage(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  return (
    <section aria-label="Homework" className="space-y-4">
      <form
        className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await post({ sectionId: section.sectionId, subjectId: form.subjectId, title: form.title, description: form.description || null, dueDate: form.dueDate }).unwrap();
            setForm({ subjectId: form.subjectId, title: '', description: '', dueDate: '' });
            setMessage({ tone: 'success', text: 'Homework posted.' });
          } catch (err) {
            setMessage({ tone: 'error', text: errorText(err) });
          }
        }}
      >
        <FormField label="Subject" required>
          <Select value={form.subjectId} onChange={(e) => set({ subjectId: e.target.value })}>
            <option value="">Choose subject</option>
            {section.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Title" required className="sm:col-span-2">
          <Input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={150} />
        </FormField>
        <FormField label="Instructions" className="sm:col-span-2">
          <Textarea rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} maxLength={2000} />
        </FormField>
        <FormField label="Due date" required>
          <Input type="date" min={today()} value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        </FormField>
        <div className="sm:col-span-3">
          <Button type="submit" disabled={isLoading || !form.subjectId || form.title.trim().length < 2 || !form.dueDate}>
            Post homework
          </Button>
        </div>
        {message && <Alert tone={message.tone} className="sm:col-span-3">{message.text}</Alert>}
      </form>
      {isFetching && !list.length && <Spinner />}
      {!isFetching && list.length === 0 && <p className="text-sm text-muted-foreground">No homework posted yet.</p>}
      <ul className="divide-y rounded-lg border bg-card text-sm">
        {list.map((h) => (
          <li key={h.id} className="flex items-start gap-3 px-3 py-2">
            <span className="flex-1">
              <span className="font-medium">{h.title}</span> <span className="text-muted-foreground">· {h.subjectName}</span>
              {h.description && <span className="block text-muted-foreground">{h.description}</span>}
              <span className="block text-xs text-muted-foreground">
                Given {formatDate(h.givenDate)} · due {formatDate(h.dueDate)}
                {h.teacherName ? ` · ${h.teacherName}` : ''}
              </span>
            </span>
            <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Remove homework ${h.title}`} onClick={() => remove(h.id)}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SCORES = [
  ['studies', 'Studies'],
  ['dress', 'Dress'],
  ['discipline', 'Discipline'],
  ['hygiene', 'Hygiene'],
];

/** Weekly conduct of a section: four 0–10 scores and a remark per student. */
export function ConductPanel({ sectionId }) {
  const [week, setWeek] = useState(today());
  const { data, isFetching, isError, error } = useConductSheetQuery({ sectionId, week });
  const [save, { isLoading }] = useSaveConductMutation();
  const [edits, setEdits] = useState({});
  const [message, setMessage] = useState(null);
  const valueOf = (s) => edits[s.enrollmentId] ?? { studies: s.rating?.studies ?? '', dress: s.rating?.dress ?? '', discipline: s.rating?.discipline ?? '', hygiene: s.rating?.hygiene ?? '', remarks: s.rating?.remarks ?? '' };
  const patch = (s, change) => {
    setMessage(null);
    setEdits((e) => ({ ...e, [s.enrollmentId]: { ...valueOf(s), ...change } }));
  };
  const complete = (v) => SCORES.every(([k]) => v[k] !== '' && Number.isInteger(Number(v[k])) && Number(v[k]) >= 0 && Number(v[k]) <= 10);
  const changed = Object.entries(edits);
  return (
    <section aria-label="Conduct" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Week of" className="w-44">
          <Input
            type="date"
            max={today()}
            value={week}
            onChange={(e) => {
              setWeek(e.target.value);
              setEdits({});
              setMessage(null);
            }}
          />
        </FormField>
        {data && (
          <p className="pb-2 text-sm text-muted-foreground">
            Monday {formatDate(data.weekStart)} to Saturday {formatDate(data.weekEnd)}
          </p>
        )}
      </div>
      {isFetching && !data && <Spinner />}
      {isError && <Alert>{errorText(error)}</Alert>}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {data && (
        <>
          <ul className="divide-y rounded-lg border bg-card text-sm">
            {data.students.map((s) => {
              const v = valueOf(s);
              return (
                <li key={s.enrollmentId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="min-w-36 flex-1 font-medium">{s.name}</span>
                  {SCORES.map(([key, label]) => (
                    <Input key={key} aria-label={`${label} of ${s.name}`} placeholder={label} inputMode="numeric" className="w-20" value={v[key]} onChange={(e) => patch(s, { [key]: e.target.value })} />
                  ))}
                  <Input aria-label={`Remarks for ${s.name}`} placeholder="Remarks" className="min-w-40 flex-1" maxLength={300} value={v.remarks} onChange={(e) => patch(s, { remarks: e.target.value })} />
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">Scores are whole numbers from 0 to 10. Fill all four scores of a student to save them.</p>
          <Button
            disabled={isLoading || changed.length === 0 || changed.some(([, v]) => !complete(v))}
            onClick={async () => {
              try {
                await save({ sectionId, week, entries: changed.map(([enrollmentId, v]) => ({ enrollmentId, studies: Number(v.studies), dress: Number(v.dress), discipline: Number(v.discipline), hygiene: Number(v.hygiene), remarks: v.remarks || null })) }).unwrap();
                setEdits({});
                setMessage({ tone: 'success', text: 'Conduct saved.' });
              } catch (err) {
                setMessage({ tone: 'error', text: errorText(err) });
              }
            }}
          >
            Save conduct
          </Button>
        </>
      )}
    </section>
  );
}
