import { useState } from 'react';
import { CalendarPlus, RotateCcw } from 'lucide-react';
import { useAcademicYearsQuery, useClassesQuery, useFeeBatchesQuery, useGenerateFeesMutation, useUndoGenerationMutation } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { formatPeriod, sessionPeriods } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, PageHeader, formatDateTime } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

const errorText = (err) => err.details?.[0]?.message ?? err.message ?? 'Something went wrong';
const periodLabel = (periods) => (periods.length > 1 ? `${formatPeriod(periods[0])} – ${formatPeriod(periods[1])}` : formatPeriod(periods[0]));

function GenerateCard() {
  const { data: years = [] } = useAcademicYearsQuery();
  const { data: classes = [] } = useClassesQuery();
  const [generate, { isLoading }] = useGenerateFeesMutation();
  const current = years.find((y) => y.isCurrent) ?? years[0];
  const [yearId, setYearId] = useState('');
  const year = years.find((y) => y.id === (yearId || current?.id));
  const periods = year ? sessionPeriods(year.startDate) : [];
  const [range, setRange] = useState({ from: '', to: '' });
  const [picked, setPicked] = useState(new Set());
  const [dueDay, setDueDay] = useState('10');
  const [preview, setPreview] = useState(null);
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);

  const from = range.from || periods[0] || '';
  const to = range.to || from;
  const reset = () => {
    setPreview(null);
    setDone(null);
  };

  const body = (dryRun) => {
    if (to < from) {
      setError('The end month cannot be before the start month.');
      return null;
    }
    const day = Number(dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      setError('Due day must be between 1 and 28.');
      return null;
    }
    return { academicYearId: year.id, periodFrom: from, periodTo: to, dueDay: day, ...(picked.size ? { classIds: [...picked] } : {}), dryRun };
  };
  const run = async (dryRun) => {
    setError(null);
    const payload = body(dryRun);
    if (!payload) return;
    try {
      const result = await generate(payload).unwrap();
      if (dryRun) {
        setPreview(result);
        setDone(null);
      } else {
        setDone(result);
        setPreview(null);
      }
    } catch (err) {
      setError(errorText(err));
    }
  };
  const toggle = (id) => {
    reset();
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Generate fees">
      <div>
        <h2 className="font-semibold">Generate monthly fees</h2>
        <p className="mt-1 text-sm text-muted-foreground">Bills are made from each class&apos;s fee structure. Months already generated are skipped, so running this twice is safe.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {done && (
        <Alert tone="success">
          Generated {done.invoices} bills for {done.students} students ({periodLabel(done.periods.length > 1 ? [done.periods[0], done.periods.at(-1)] : done.periods)}), total {formatINR(done.grossPaise)}. Use Undo below if this was a mistake.
        </Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <FormField label="Session">
          <Select value={year?.id ?? ''} onChange={(e) => (reset(), setYearId(e.target.value), setRange({ from: '', to: '' }))}>
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="From month">
          <Select value={from} onChange={(e) => (reset(), setRange({ from: e.target.value, to: range.to && range.to >= e.target.value ? range.to : '' }))}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="To month">
          <Select value={to} onChange={(e) => (reset(), setRange((r) => ({ ...r, to: e.target.value })))}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Due day of each month" hint="Late fee, if enabled, starts after this day.">
          <Input inputMode="numeric" value={dueDay} onChange={(e) => (reset(), setDueDay(e.target.value))} />
        </FormField>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Classes (leave empty for all)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {classes.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} /> {c.name}
            </label>
          ))}
        </div>
      </fieldset>

      {preview && (
        <div className="space-y-2 rounded-lg border bg-background p-4 text-sm" aria-label="Preview">
          <p className="font-medium">
            {preview.invoices} bills for {preview.students} students — total {formatINR(preview.grossPaise)}
            {preview.concessionPaise ? `, of which ${formatINR(preview.concessionPaise)} is concession (${preview.concessions} entries)` : ''}.
          </p>
          {preview.alreadyBilled > 0 && <p className="text-muted-foreground">{preview.alreadyBilled} student-months were generated earlier and are skipped.</p>}
          {preview.missingStructures.length > 0 && <Alert tone="warning">No fee structure for: {preview.missingStructures.join(', ')}. Their students are not billed.</Alert>}
          {preview.invoices === 0 && <Alert tone="info">Nothing to generate for these months.</Alert>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={isLoading || !year} onClick={() => run(true)}>
          Preview
        </Button>
        <Button type="button" disabled={isLoading || !preview || preview.invoices === 0} onClick={() => run(false)}>
          <CalendarPlus /> Generate {preview ? `${preview.invoices} bills` : ''}
        </Button>
      </div>
    </section>
  );
}

function UndoDialog({ batch, onClose }) {
  const [undo, { isLoading }] = useUndoGenerationMutation();
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>Undo generation {periodLabel(batch.periods)}</DialogTitle>
        <DialogDescription>
          Cancels {batch.counts.invoices} bills. Not possible once a bill has a payment or a write-off. The cancelled bills stay on record.
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await undo({ id: batch.id, reason }).unwrap();
              onClose();
            } catch (err) {
              setError(err.details?.length ? `${err.message}: ${err.details.join('; ')}` : errorText(err));
            }
          }}
        >
          {error && <Alert>{error}</Alert>}
          <FormField label="Reason" required>
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={isLoading || reason.trim().length < 3}>
              Undo generation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function History() {
  const { data: batches = [], isLoading } = useFeeBatchesQuery();
  const [undoing, setUndoing] = useState(null);
  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Generations">
      <div>
        <h2 className="font-semibold">Earlier generations</h2>
        <p className="mt-1 text-sm text-muted-foreground">Newest first. A generation can be undone while nothing in it has been paid or adjusted.</p>
      </div>
      {isLoading && <Spinner />}
      {!isLoading && batches.length === 0 && <p className="text-sm text-muted-foreground">Nothing generated yet.</p>}
      {batches.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {batches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="font-medium">{periodLabel(b.periods)}</span>
              <Badge tone={b.status === 'UNDONE' || b.status === 'INCOMPLETE' ? 'danger' : 'success'}>{b.status === 'UNDONE' ? 'Undone' : b.status === 'INCOMPLETE' ? 'Incomplete' : b.kind === 'STUDENT' ? 'One student' : 'Generated'}</Badge>
              <span className="text-muted-foreground tabular-amount">
                {b.counts.invoices} bills · {formatINR(b.grossPaise)} · {formatDateTime(b.createdAt)}
              </span>
              {b.status === 'INCOMPLETE' && <span className="text-xs text-amber-700">The run stopped before finishing. Undo removes the bills it made.</span>}
              {b.status === 'UNDONE' && b.undoReason && <span className="text-xs text-muted-foreground">Undone: {b.undoReason}</span>}
              {b.undoable && (
                <Button variant="outline" size="sm" className="ml-auto" onClick={() => setUndoing(b)} aria-label={`Undo ${periodLabel(b.periods)}`}>
                  <RotateCcw /> Undo
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {undoing && <UndoDialog batch={undoing} onClose={() => setUndoing(null)} />}
    </section>
  );
}

/** Fee Generation: month range, preview, generate, and undo the last generations. */
export function FeeGenerationPage() {
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Fee Generation" description="Generate monthly or multi-month bills for your classes. Regenerate a single student from their Fees tab." />
      <GenerateCard />
      <History />
    </section>
  );
}
