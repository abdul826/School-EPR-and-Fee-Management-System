import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpCircle, RotateCcw } from 'lucide-react';
import { useAcademicSettingsQuery, usePromotionPreviewQuery, usePromotionsQuery, useRunPromotionMutation, useUndoPromotionMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, formatDateTime } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { ClassSectionFields } from './shared';

/** Promote Class (screenshot "Promote Class" modal): next session, retain individual students, pass out from the final class. */
export function PromoteDialog({ open, onClose, masters }) {
  const { data: academic } = useAcademicSettingsQuery(undefined, { skip: !open });
  const [run, { isLoading: running }] = useRunPromotionMutation();
  const from = masters.currentYear;
  const laterYears = masters.years.filter((y) => from && y.startYear > from.startYear).sort((a, b) => a.startYear - b.startYear);
  const [toYearId, setToYearId] = useState('');
  const [target, setTarget] = useState({ classId: '', sectionId: '' });
  const [retained, setRetained] = useState(new Set());
  const [targetSectionId, setTargetSectionId] = useState('');
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  const toYear = toYearId || laterYears[0]?.id || '';
  const ready = open && toYear && target.sectionId;
  const { data: preview, isFetching, error: previewError } = usePromotionPreviewQuery(
    { toAcademicYearId: toYear, classId: target.classId, sectionId: target.sectionId },
    { skip: !ready }
  );
  const finalClass = masters.classes.find((c) => c.id === academic?.finalClassId);
  const toYearName = masters.years.find((y) => y.id === toYear)?.name;
  const movable = preview?.students.filter((s) => !s.alreadyInTargetSession) ?? [];

  const close = () => {
    setRetained(new Set());
    setDone(null);
    setError(null);
    onClose();
  };
  const toggle = (id) =>
    setRetained((r) => {
      const next = new Set(r);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    setError(null);
    try {
      const r = await run({
        toAcademicYearId: toYear,
        classId: target.classId,
        sectionId: target.sectionId,
        retainedStudentIds: [...retained],
        ...(targetSectionId || preview.defaultTargetSectionId ? { targetSectionId: targetSectionId || preview.defaultTargetSectionId } : {}),
      }).unwrap();
      setDone(r);
      setRetained(new Set());
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle className="flex items-center gap-2">
          <ArrowUpCircle className="size-5 text-primary" /> Promote Class
        </DialogTitle>
        <DialogDescription>
          This school teaches up to <strong>{finalClass?.name ?? 'a class that is not set yet'}</strong> — students who pass it have finished school.{' '}
          <Link to="/console/settings?tab=academic" className="text-primary underline-offset-4 hover:underline">
            Change
          </Link>
        </DialogDescription>
        {error && <Alert>{error}</Alert>}
        {done && (
          <Alert tone="success">
            {done.source} → {done.target}: {done.counts.promoted} promoted, {done.counts.retained} retained, {done.counts.passedOut} passed out. Use Undo Services if this was a mistake.
          </Alert>
        )}
        {laterYears.length === 0 ? (
          <Alert tone="warning">Add the next session first (Settings → Academic setup).</Alert>
        ) : (
          <div className="grid gap-3 sm:grid-cols-4">
            <FormField label="From session">
              <Select value={from?.id} disabled>
                <option value={from?.id}>{from?.name}</option>
              </Select>
            </FormField>
            <ClassSectionFields classes={masters.classes} classId={target.classId} sectionId={target.sectionId} onChange={(v) => (setTarget(v), setRetained(new Set()), setDone(null))} />
            <FormField label="To session">
              <Select value={toYear} onChange={(e) => setToYearId(e.target.value)}>
                {laterYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        )}
        {previewError && <Alert>{previewError.message}</Alert>}
        {isFetching && <Spinner />}
        {preview && !isFetching && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {preview.outcome === 'PASS_OUT' ? (
                <>
                  Students of <strong>{preview.className}</strong> are marked <strong>Passed out</strong>.
                </>
              ) : (
                <>
                  Students advance to <strong>{preview.nextClass.name}</strong> for <strong>{toYearName}</strong>.
                </>
              )}{' '}
              Tick anyone who <strong>failed</strong> — they repeat {preview.className}.
            </p>
            {preview.outcome === 'PROMOTE' && (
              <FormField label={`Section in ${preview.nextClass.name}`}>
                <Select value={targetSectionId || preview.defaultTargetSectionId || ''} onChange={(e) => setTargetSectionId(e.target.value)}>
                  <option value="">Choose section</option>
                  {preview.targetSections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </FormField>
            )}
            <div className="max-h-72 overflow-y-auto rounded-lg border">
              <div className="flex justify-between border-b bg-muted/50 px-3 py-2 text-sm font-medium">
                <span>
                  {preview.className} {preview.sectionName}
                </span>
                <span className="text-muted-foreground">
                  {movable.length} student(s) · {retained.size} retained
                </span>
              </div>
              {preview.students.length === 0 && <p className="p-3 text-sm text-muted-foreground">No active students in this section.</p>}
              <ul className="divide-y text-sm">
                {preview.students.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="flex-1">
                      {s.name} <span className="text-muted-foreground">· {s.admissionNo}</span>
                    </span>
                    {s.alreadyInTargetSession ? (
                      <Badge>Already in {toYearName}</Badge>
                    ) : (
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={retained.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Retain ${s.name}`} /> Retain
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {done ? 'Close' : 'Cancel'}
          </Button>
          <Button disabled={!preview || movable.length === 0 || movable.length !== preview.students.length || running} onClick={submit}>
            {preview?.outcome === 'PASS_OUT' ? `Pass out ${movable.length - retained.size}` : `Promote ${movable.length - retained.size}`} student(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Undo Services (Q-02, ADR-027): list of promotions, newest first, with a reasoned undo. */
export function UndoServicesDialog({ open, onClose }) {
  const { data: batches = [], isLoading } = usePromotionsQuery(undefined, { skip: !open });
  const [undo, { isLoading: undoing }] = useUndoPromotionMutation();
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [details, setDetails] = useState([]);

  const submit = async () => {
    setError(null);
    setDetails([]);
    try {
      await undo({ id: selected.id, reason }).unwrap();
      setSelected(null);
      setReason('');
    } catch (err) {
      setError(err.message);
      setDetails(Array.isArray(err.details) ? err.details.map((d) => (typeof d === 'string' ? d : d.message)) : []);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && (setSelected(null), onClose())}>
      <DialogContent className="max-w-2xl">
        <DialogTitle className="flex items-center gap-2">
          <RotateCcw className="size-5 text-primary" /> Undo Services
        </DialogTitle>
        <DialogDescription>Undo a promotion done by mistake. Students return to their previous class exactly. Not possible once the new session has records for them.</DialogDescription>
        {error && (
          <Alert>
            {error}
            {details.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </Alert>
        )}
        {isLoading && <Spinner />}
        {!isLoading && batches.length === 0 && <p className="text-sm text-muted-foreground">No promotions yet.</p>}
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border text-sm">
          {batches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="flex-1">
                <div className="font-medium">
                  {b.source} → {b.target}
                </div>
                <div className="text-xs text-muted-foreground">
                  {b.fromAcademicYear} → {b.toAcademicYear} · {formatDateTime(b.createdAt)} · {b.counts.promoted} promoted, {b.counts.retained} retained, {b.counts.passedOut} passed out
                </div>
                {b.isUndone && <div className="text-xs text-muted-foreground">Undone: {b.undoReason}</div>}
              </div>
              {b.isUndone ? (
                <Badge>Undone</Badge>
              ) : (
                <Button variant="outline" size="sm" onClick={() => (setSelected(b), setError(null))} aria-label={`Undo ${b.source} to ${b.target}`}>
                  Undo
                </Button>
              )}
            </li>
          ))}
        </ul>
        {selected && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm">
              Undo <strong>{selected.source} → {selected.target}</strong>?
            </p>
            <FormField label="Reason" required>
              <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setSelected(null)}>
                Cancel
              </Button>
              <Button variant="destructive" size="sm" disabled={reason.trim().length < 3 || undoing} onClick={submit}>
                Undo promotion
              </Button>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
