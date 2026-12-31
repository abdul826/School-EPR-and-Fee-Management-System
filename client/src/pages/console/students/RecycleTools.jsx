import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useDeleteStudentMutation, useResolveReportMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField } from '@/components/ui/form';

/** Inline reason form used by Delete and Resolve report. */
function ReasonForm({ label, submitLabel, destructive, onSubmit, onCancel }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="basis-full space-y-2 rounded-lg border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(value);
        } catch (err) {
          setError(err.details?.[0]?.message ?? err.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {error && <Alert>{error}</Alert>}
      <FormField label={label} required>
        <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={300} autoFocus />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant={destructive ? 'destructive' : 'default'} disabled={value.trim().length < 3 || busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Drawer actions: move to Recycle Bin, resolve a teacher's report. */
export function RecycleActions({ student, onDeleted }) {
  const [remove] = useDeleteStudentMutation();
  const [resolve] = useResolveReportMutation();
  const [mode, setMode] = useState(null);
  return (
    <>
      {student.teacherReport?.isFlagged && (
        <Button variant="outline" size="sm" onClick={() => setMode('resolve')}>
          Resolve report
        </Button>
      )}
      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setMode('delete')}>
        <Trash2 /> Delete
      </Button>
      {mode === 'delete' && (
        <ReasonForm
          label="Why delete this student? (moves to the Recycle Bin)"
          submitLabel="Move to Recycle Bin"
          destructive
          onCancel={() => setMode(null)}
          onSubmit={async (reason) => {
            await remove({ id: student.id, reason }).unwrap();
            onDeleted?.();
          }}
        />
      )}
      {mode === 'resolve' && (
        <ReasonForm
          label="What was done?"
          submitLabel="Mark resolved"
          onCancel={() => setMode(null)}
          onSubmit={async (note) => {
            await resolve({ id: student.id, note }).unwrap();
            setMode(null);
          }}
        />
      )}
    </>
  );
}
