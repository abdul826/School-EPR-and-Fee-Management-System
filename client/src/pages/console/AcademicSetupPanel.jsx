import { useState } from 'react';
import { useSelector } from 'react-redux';
import { ArrowDown, ArrowUp, CalendarCheck, Pencil, Plus } from 'lucide-react';
import {
  useAcademicSettingsQuery,
  useAcademicYearsQuery,
  useClassesQuery,
  useCreateAcademicYearMutation,
  useCreateClassesMutation,
  useCreateSectionMutation,
  useMakeAcademicYearCurrentMutation,
  useReorderClassesMutation,
  useUpdateAcademicSettingsMutation,
  useUpdateClassMutation,
  useUpdateSectionMutation,
  useStaffQuery,
} from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, formatDate } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Hook for mutation calls that reports the server message in one place. */
function useAction() {
  const [error, setError] = useState(null);
  const run = async (promise, onDone) => {
    setError(null);
    try {
      const result = await promise.unwrap();
      onDone?.(result);
      return result;
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message ?? 'Something went wrong');
      return null;
    }
  };
  return { error, run, clear: () => setError(null) };
}

function Card({ title, description, children }) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" aria-label={title}>
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function SessionsCard() {
  const { data: years = [], isLoading } = useAcademicYearsQuery();
  const [createYear, createState] = useCreateAcademicYearMutation();
  const [makeCurrent] = useMakeAcademicYearCurrentMutation();
  const { error, run } = useAction();
  const suggested = years.length ? Math.max(...years.map((y) => y.startYear)) + 1 : new Date().getFullYear();
  const [startYear, setStartYear] = useState('');

  return (
    <Card title="Academic sessions" description="The current session is used for new admissions, fees and attendance.">
      {error && <Alert>{error}</Alert>}
      {isLoading && <Spinner />}
      {years.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {years.map((y) => (
            <li key={y.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className="font-semibold">{y.name}</span>
              <span className="text-muted-foreground">
                {formatDate(y.startDate)} – {formatDate(y.endDate)}
              </span>
              {y.isCurrent ? (
                <Badge tone="success" className="ml-auto">
                  Current
                </Badge>
              ) : (
                <Button variant="outline" size="sm" className="ml-auto" onClick={() => run(makeCurrent(y.id))} aria-label={`Make ${y.name} current`}>
                  <CalendarCheck /> Make current
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!isLoading && years.length === 0 && <p className="text-sm text-muted-foreground">No sessions yet. Add the running session first.</p>}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(createYear({ startYear: Number(startYear || suggested) }), () => setStartYear(''));
        }}
      >
        <FormField label="Session starting in year" className="w-48">
          <Input type="number" min={2000} max={2100} placeholder={String(suggested)} value={startYear} onChange={(e) => setStartYear(e.target.value)} />
        </FormField>
        <Button type="submit" disabled={createState.isLoading}>
          <Plus /> Add session {startYear || suggested}-{String(((Number(startYear || suggested) + 1) % 100)).padStart(2, '0')}
        </Button>
      </form>
    </Card>
  );
}

function RulesCard({ classes, canEdit }) {
  const { data: settings } = useAcademicSettingsQuery();
  const [save, saveState] = useUpdateAcademicSettingsMutation();
  const { error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const [draft, setDraft] = useState(null);
  const values = draft ?? settings;
  if (!values) return <Spinner />;

  const set = (patch) => {
    setSaved(false);
    setDraft({ ...values, ...patch });
  };

  return (
    <Card title="Academic rules" description="Used by promotions: students promoted out of the final class are marked Passed Out.">
      {error && <Alert>{error}</Alert>}
      {saved && <Alert tone="success">Academic rules saved.</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="This school teaches up to" hint="Final class.">
          <Select value={values.finalClassId ?? ''} disabled={!canEdit} onChange={(e) => set({ finalClassId: e.target.value || null })}>
            <option value="">Not set</option>
            {classes
              .filter((c) => c.isActive)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        </FormField>
        <FormField label="Session starts in" hint="Applies to sessions added from now on.">
          <Select value={values.sessionStartMonth} disabled={!canEdit} onChange={(e) => set({ sessionStartMonth: Number(e.target.value) })}>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      {canEdit ? (
        <Button disabled={!draft || saveState.isLoading} onClick={() => run(save(values), () => { setDraft(null); setSaved(true); })}>
          Save rules
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only the School Super Admin can change these rules.</p>
      )}
    </Card>
  );
}

function RenameDialog({ target, onClose }) {
  const [updateClass] = useUpdateClassMutation();
  const [updateSection] = useUpdateSectionMutation();
  const { error, run } = useAction();
  const [name, setName] = useState(target?.name ?? '');
  const isSection = target?.kind === 'section';
  const [teacherId, setTeacherId] = useState(target?.classTeacherId ?? '');
  const { data: teachers = [] } = useStaffQuery({ staffType: 'TEACHING' }, { skip: !isSection });
  const mutate = isSection ? updateSection : updateClass;
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>{isSection ? 'Edit section' : 'Rename class'}</DialogTitle>
        <DialogDescription>Existing records keep pointing to this {target?.kind}; only the name changes.</DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(mutate({ id: target.id, name, ...(isSection ? { classTeacherId: teacherId || null } : {}) }), onClose);
          }}
        >
          {error && <Alert>{error}</Alert>}
          <FormField label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={target?.kind === 'class' ? 40 : 20} autoFocus />
          </FormField>
          {isSection && (
            <FormField label="Class teacher" hint="Teachers see and report students of their own section.">
              <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
                <option value="">Not assigned</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ClassesCard({ classes, isLoading }) {
  const [createClasses, createState] = useCreateClassesMutation();
  const [updateClass] = useUpdateClassMutation();
  const [reorder] = useReorderClassesMutation();
  const [createSection] = useCreateSectionMutation();
  const [updateSection] = useUpdateSectionMutation();
  const { error, run } = useAction();
  const [names, setNames] = useState('');
  const [sections, setSections] = useState('A');
  const [newSection, setNewSection] = useState({});
  const [renaming, setRenaming] = useState(null);

  const move = (index, delta) => {
    const ids = classes.map((c) => c.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    run(reorder(ids));
  };

  const addClasses = (e) => {
    e.preventDefault();
    const list = names.split('\n').map((n) => n.trim()).filter(Boolean);
    const sectionNames = sections.split(',').map((s) => s.trim()).filter(Boolean);
    if (!list.length) return;
    run(createClasses({ classes: list.map((name) => ({ name })), sectionNames }), () => setNames(''));
  };

  return (
    <Card title="Classes & sections" description="Order matters: promotion moves students to the next class in this list.">
      {error && <Alert>{error}</Alert>}
      {isLoading && <Spinner />}
      {classes.length > 0 && (
        <ol className="divide-y rounded-lg border">
          {classes.map((c, i) => (
            <li key={c.id} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-6 text-xs text-muted-foreground tabular-amount">{i + 1}.</span>
                <span className={c.isActive ? 'font-semibold' : 'font-semibold text-muted-foreground line-through'}>{c.name}</span>
                {!c.isActive && <Badge>Inactive</Badge>}
                <div className="ml-auto flex gap-1">
                  <Button variant="ghost" size="icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${c.name} up`}>
                    <ArrowUp />
                  </Button>
                  <Button variant="ghost" size="icon" disabled={i === classes.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${c.name} down`}>
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => setRenaming({ kind: 'class', id: c.id, name: c.name })} aria-label={`Rename ${c.name}`}>
                    <Pencil />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => run(updateClass({ id: c.id, isActive: !c.isActive }))}>
                    {c.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-8">
                {c.sections.map((s) => (
                  <span key={s.id} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${s.isActive ? '' : 'text-muted-foreground line-through'}`}>
                    {s.name}
                    <button className="text-muted-foreground hover:text-foreground" onClick={() => setRenaming({ kind: 'section', id: s.id, name: s.name, classTeacherId: s.classTeacherId })} aria-label={`Edit section ${s.name} of ${c.name}`}>
                      <Pencil className="size-3" />
                    </button>
                    <button
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => run(updateSection({ id: s.id, isActive: !s.isActive }))}
                      aria-label={`${s.isActive ? 'Deactivate' : 'Activate'} section ${s.name} of ${c.name}`}
                    >
                      {s.isActive ? '×' : '↺'}
                    </button>
                  </span>
                ))}
                <form
                  className="flex items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = (newSection[c.id] ?? '').trim();
                    if (name) run(createSection({ classId: c.id, name }), () => setNewSection((v) => ({ ...v, [c.id]: '' })));
                  }}
                >
                  <Input
                    className="h-7 w-20 text-xs"
                    placeholder="Section"
                    aria-label={`New section for ${c.name}`}
                    value={newSection[c.id] ?? ''}
                    onChange={(e) => setNewSection((v) => ({ ...v, [c.id]: e.target.value }))}
                  />
                  <Button type="submit" variant="ghost" size="sm" aria-label={`Add section to ${c.name}`}>
                    <Plus />
                  </Button>
                </form>
              </div>
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={addClasses} className="space-y-3 rounded-lg border border-dashed p-4">
        <p className="text-sm font-medium">Add classes</p>
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <FormField label="Class names (one per line, lowest first)">
            <Textarea rows={4} value={names} onChange={(e) => setNames(e.target.value)} placeholder={'Nursery\nLKG\nUKG\nClass 1'} />
          </FormField>
          <FormField label="Sections for each" hint="Comma separated, e.g. A, B, C">
            <Input value={sections} onChange={(e) => setSections(e.target.value)} />
          </FormField>
        </div>
        <Button type="submit" disabled={createState.isLoading || !names.trim()}>
          <Plus /> Add classes
        </Button>
      </form>
      {renaming && <RenameDialog key={renaming.id} target={renaming} onClose={() => setRenaming(null)} />}
    </Card>
  );
}

/** Settings → Academic setup (M3.1): sessions, final class, classes and sections. */
export function AcademicSetupPanel() {
  const user = useSelector(selectUser);
  const { data: classes = [], isLoading } = useClassesQuery({ includeInactive: true });
  return (
    <div className="space-y-6">
      <SessionsCard />
      <ClassesCard classes={classes} isLoading={isLoading} />
      <RulesCard classes={classes} canEdit={user?.role === 'SCHOOL_SUPER_ADMIN'} />
    </div>
  );
}
