import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useUpdateGradingMutation, useGradingQuery } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { errorText } from './shared';

/** Settings → Results (Q-06): the school's own pass rule; grade bands are optional. */
export function GradingPanel() {
  const { data, isLoading, isError, error } = useGradingQuery();
  const [save, { isLoading: saving }] = useUpdateGradingMutation();
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState(null);
  if (isLoading) return <Spinner className="py-12" />;
  if (isError) return <Alert>{errorText(error)}</Alert>;
  const v = draft ?? { overallPassPercent: String(data.overallPassPercent), subjectPassRequired: data.subjectPassRequired, gradeBands: data.gradeBands.map((b) => ({ minPercent: String(b.minPercent), grade: b.grade })) };
  const set = (patch) => {
    setStatus(null);
    setDraft({ ...v, ...patch });
  };
  const setBand = (i, patch) => set({ gradeBands: v.gradeBands.map((b, j) => (i === j ? { ...b, ...patch } : b)) });
  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const saved = await save({ overallPassPercent: Number(v.overallPassPercent), subjectPassRequired: v.subjectPassRequired, gradeBands: v.gradeBands.map((b) => ({ minPercent: Number(b.minPercent), grade: b.grade })) }).unwrap();
          setDraft(null);
          setStatus({ tone: 'success', text: `Result rules saved (pass at ${saved.overallPassPercent}%).` });
        } catch (err) {
          setStatus({ tone: 'error', text: errorText(err) });
        }
      }}
    >
      {status && <Alert tone={status.tone}>{status.text}</Alert>}
      <section aria-label="Pass rule" className="space-y-4 rounded-xl border bg-card p-6">
        <div>
          <h2 className="font-semibold">Pass rule</h2>
          <p className="mt-1 text-sm text-muted-foreground">Results show Pass or Fail and the percentage. The school decides what counts as a pass.</p>
        </div>
        <FormField label="Overall pass percentage" hint="A student needs at least this percentage of the total marks." className="w-56">
          <Input inputMode="decimal" value={v.overallPassPercent} onChange={(e) => set({ overallPassPercent: e.target.value })} />
        </FormField>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={v.subjectPassRequired} onChange={(e) => set({ subjectPassRequired: e.target.checked })} />
          <span>
            <span className="font-medium">Every subject must also be passed</span>
            <span className="block text-muted-foreground">Fails a student who is below the pass marks in any subject, even with a good total.</span>
          </span>
        </label>
      </section>
      <section aria-label="Grades" className="space-y-3 rounded-xl border bg-card p-6">
        <div>
          <h2 className="font-semibold">Grades (optional)</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add grade bands to show a grade next to the percentage, for example A from 75%. Leave empty to show only Pass / Fail.</p>
        </div>
        {v.gradeBands.map((b, i) => (
          <div key={i} className="flex items-end gap-3">
            <FormField label="From %" className="w-28">
              <Input aria-label={`Grade ${i + 1} from percent`} inputMode="decimal" value={b.minPercent} onChange={(e) => setBand(i, { minPercent: e.target.value })} />
            </FormField>
            <FormField label="Grade" className="w-28">
              <Input aria-label={`Grade ${i + 1} name`} value={b.grade} maxLength={4} onChange={(e) => setBand(i, { grade: e.target.value })} />
            </FormField>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove grade ${i + 1}`} onClick={() => set({ gradeBands: v.gradeBands.filter((_, j) => j !== i) })}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => set({ gradeBands: [...v.gradeBands, { minPercent: '', grade: '' }] })}>
          <Plus /> Add grade
        </Button>
      </section>
      <Button type="submit" disabled={saving}>
        Save result rules
      </Button>
    </form>
  );
}
