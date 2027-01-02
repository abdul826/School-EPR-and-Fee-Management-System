import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useClassesQuery, useCreateExamMutation, useDeleteExamMutation, useExamPrintListQuery, useExamsQuery, usePublishExamMutation, useSubjectsQuery, useUnpublishExamMutation } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { DownloadButton, MarksEntry, ResultsView } from './Marks';
import { Tabs, errorText, openPdf } from './shared';

const TYPES = { UNIT_TEST: 'Unit test', HALF_YEARLY: 'Half yearly', ANNUAL: 'Annual', OTHER: 'Other' };
const emptySubject = () => ({ subjectId: '', maxMarks: '100', passMarks: '33', date: '', startTime: '', endTime: '' });

function ExamDialog({ classes, subjects, onClose }) {
  const [create, { isLoading }] = useCreateExamMutation();
  const [form, setForm] = useState({ classId: '', name: '', type: 'UNIT_TEST', instructions: '', subjects: [emptySubject()] });
  const [error, setError] = useState(null);
  const setSubject = (i, patch) => setForm((f) => ({ ...f, subjects: f.subjects.map((s, j) => (i === j ? { ...s, ...patch } : s)) }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogTitle>New exam</DialogTitle>
        <DialogDescription>Choose the class, the subjects with their maximum and pass marks, and the date sheet.</DialogDescription>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const body = {
              classId: form.classId,
              name: form.name,
              type: form.type,
              instructions: form.instructions || null,
              subjects: form.subjects.map((s) => ({ subjectId: s.subjectId, maxMarks: Number(s.maxMarks), passMarks: Number(s.passMarks), date: s.date || null, startTime: s.startTime || null, endTime: s.endTime || null })),
            };
            try {
              await create(body).unwrap();
              onClose();
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Class" required>
              <Select value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })}>
                <option value="">Choose class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Exam name" required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
            </FormField>
            <FormField label="Type">
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.entries(TYPES).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Subjects</p>
            {form.subjects.map((s, i) => (
              <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-lg border p-2 sm:grid-cols-7">
                <FormField label="Subject" className="col-span-2">
                  <Select aria-label={`Subject ${i + 1}`} value={s.subjectId} onChange={(e) => setSubject(i, { subjectId: e.target.value })}>
                    <option value="">Choose</option>
                    {subjects.filter((x) => x.isActive).map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Max">
                  <Input aria-label={`Maximum marks ${i + 1}`} inputMode="numeric" value={s.maxMarks} onChange={(e) => setSubject(i, { maxMarks: e.target.value })} />
                </FormField>
                <FormField label="Pass">
                  <Input aria-label={`Pass marks ${i + 1}`} inputMode="decimal" value={s.passMarks} onChange={(e) => setSubject(i, { passMarks: e.target.value })} />
                </FormField>
                <FormField label="Date">
                  <Input aria-label={`Exam date ${i + 1}`} type="date" value={s.date} onChange={(e) => setSubject(i, { date: e.target.value })} />
                </FormField>
                <FormField label="From">
                  <Input aria-label={`Start time ${i + 1}`} type="time" value={s.startTime} onChange={(e) => setSubject(i, { startTime: e.target.value })} />
                </FormField>
                <div className="flex items-end gap-1">
                  <FormField label="To">
                    <Input aria-label={`End time ${i + 1}`} type="time" value={s.endTime} onChange={(e) => setSubject(i, { endTime: e.target.value })} />
                  </FormField>
                  {form.subjects.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove subject ${i + 1}`} onClick={() => setForm({ ...form, subjects: form.subjects.filter((_, j) => j !== i) })}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, subjects: [...form.subjects, emptySubject()] })}>
              <Plus /> Add subject
            </Button>
          </div>
          <FormField label="Instructions for the admit card (optional)">
            <Textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} maxLength={1000} rows={2} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || !form.classId || form.name.trim().length < 2 || form.subjects.some((s) => !s.subjectId)}>
              Create exam
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PrintPanel({ exam, sections }) {
  const [sectionId, setSectionId] = useState('');
  const [dueUpTo, setDueUpTo] = useState('');
  const [skip, setSkip] = useState(new Set());
  const { data: list = [], isFetching } = useExamPrintListQuery({ id: exam.id, ...(sectionId ? { sectionId } : {}), ...(dueUpTo ? { dueUpTo } : {}) });
  const params = { ...(sectionId ? { sectionId } : {}), ...(skip.size ? { exclude: [...skip].join(',') } : {}) };
  const toggle = (id) =>
    setSkip((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <section aria-label="Print" className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Section" className="w-44">
          <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">All sections</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Show fees due up to" className="w-48">
          <Input type="month" value={dueUpTo} onChange={(e) => setDueUpTo(e.target.value)} />
        </FormField>
        <DownloadButton onClick={() => openPdf(`/exams/${exam.id}/admit-cards/pdf`, params)}>Admit cards (PDF)</DownloadButton>
        <DownloadButton disabled={exam.status !== 'PUBLISHED'} title={exam.status === 'PUBLISHED' ? undefined : 'Publish the results first'} onClick={() => openPdf(`/exams/${exam.id}/report-cards/pdf`, params)}>
          Report cards (PDF)
        </DownloadButton>
      </div>
      <p className="text-sm text-muted-foreground">Untick a student to leave them out of the print (for example when fees are due).</p>
      {isFetching && !list.length && <Spinner />}
      <ul className="divide-y rounded-lg border bg-card text-sm">
        {list.map((s) => (
          <li key={s.enrollmentId} className="flex items-center gap-3 px-3 py-2">
            <input type="checkbox" aria-label={`Print for ${s.name}`} checked={!skip.has(s.enrollmentId)} onChange={() => toggle(s.enrollmentId)} />
            <span className="flex-1 font-medium">
              {s.name} <span className="text-xs text-muted-foreground">{s.sectionName}</span>
            </span>
            {dueUpTo && (s.duePaise > 0 ? <Badge tone="danger">{formatINR(s.duePaise)} due</Badge> : <Badge tone="success">No dues</Badge>)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ExamDetail({ exam, classes, onDeleted }) {
  const [tab, setTab] = useState('marks');
  const [publish, { isLoading: publishing }] = usePublishExamMutation();
  const [unpublish] = useUnpublishExamMutation();
  const [remove] = useDeleteExamMutation();
  const [reason, setReason] = useState(null);
  const [message, setMessage] = useState(null);
  const cls = classes.find((c) => c.id === exam.classId);
  const sections = (cls?.sections ?? []).filter((s) => s.isActive).map((s) => ({ id: s.id, label: `${cls.name} – ${s.name}` }));
  const run = async (fn) => {
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setMessage(errorText(err));
    }
  };
  return (
    <section aria-label={`Exam ${exam.name}`} className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">
          {exam.name} <span className="text-sm font-normal text-muted-foreground">· {exam.className}</span>
        </h2>
        <Badge tone={exam.status === 'PUBLISHED' ? 'success' : 'warning'}>{exam.status === 'PUBLISHED' ? 'Published' : 'Draft'}</Badge>
        <span className="ml-auto flex flex-wrap gap-2">
          {exam.status === 'DRAFT' ? (
            <>
              <Button disabled={publishing} onClick={() => run(() => publish(exam.id).unwrap())}>
                Publish results
              </Button>
              <Button variant="ghost" className="text-destructive" onClick={() => run(() => remove(exam.id).unwrap().then(onDeleted))}>
                Delete
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => setReason('')}>
              Unpublish
            </Button>
          )}
        </span>
      </div>
      {message && <Alert>{message}</Alert>}
      {reason !== null && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-lg border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => unpublish({ id: exam.id, reason }).unwrap().then(() => setReason(null)));
          }}
        >
          <FormField label="Why are the results being unpublished?" className="min-w-64 flex-1">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
          </FormField>
          <Button type="submit" disabled={reason.trim().length < 3}>
            Unpublish results
          </Button>
          <Button type="button" variant="outline" onClick={() => setReason(null)}>
            Cancel
          </Button>
        </form>
      )}
      <Tabs
        tabs={[
          { key: 'marks', label: 'Marks' },
          { key: 'results', label: 'Results' },
          { key: 'print', label: 'Print' },
        ]}
        value={tab}
        onChange={setTab}
        label="Exam sections"
      />
      {tab === 'marks' && <MarksEntry key={exam.status} exam={exam} sections={sections} />}
      {tab === 'results' && <ResultsView exam={exam} />}
      {tab === 'print' && <PrintPanel exam={exam} sections={sections} />}
    </section>
  );
}

/** Exams & Results (FR-032…035): set up exams, enter marks, publish results (locks marks), print report and admit cards. */
export function ExamsPage() {
  const { data: classes = [] } = useClassesQuery();
  const { data: subjects = [] } = useSubjectsQuery();
  const { data: exams = [], isLoading } = useExamsQuery({});
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState('');
  const exam = exams.find((e) => e.id === openId);
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader
        title="Exams & Results"
        description="Set up exams, enter marks, publish results, and print report cards and admit cards."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New exam
          </Button>
        }
      />
      {isLoading && <Spinner />}
      {!isLoading && exams.length === 0 && <EmptyState title="No exams yet">Create the first exam for a class.</EmptyState>}
      {exams.length > 0 && (
        <ul aria-label="Exams" className="flex flex-wrap gap-2">
          {exams.map((e) => (
            <li key={e.id}>
              <Button variant={e.id === openId ? 'default' : 'outline'} aria-pressed={e.id === openId} onClick={() => setOpenId(e.id)}>
                {e.name} · {e.className} {e.status === 'PUBLISHED' ? '✓' : ''}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {exam && <ExamDetail key={exam.id} exam={exam} classes={classes} onDeleted={() => setOpenId('')} />}
      {creating && <ExamDialog classes={classes} subjects={subjects} onClose={() => setCreating(false)} />}
    </section>
  );
}
