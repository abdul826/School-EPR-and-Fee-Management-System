import { useState } from 'react';
import { useBulkStructuresMutation, useSaveStructureMutation, useTransportFeeUpdateMutation, useTransportListQuery } from '@/api/erpApi';
import { formatINR, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField } from '@/components/ui/form';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { ItemsEditor, itemsPayload, newRow, rowsFromItems } from './ItemsEditor';

const errorText = (err) => err.details?.[0]?.message ?? err.message ?? 'Something went wrong';

/** New / edit structure for one class (screenshot "Edit Fee Structure"). */
export function StructureDialog({ open, onClose, structure, heads, years, classes, currentYearId }) {
  const [save, { isLoading }] = useSaveStructureMutation();
  const [yearId, setYearId] = useState(structure?.academicYearId ?? currentYearId ?? '');
  const [classId, setClassId] = useState(structure?.classId ?? '');
  const [rows, setRows] = useState(() => (structure ? rowsFromItems(structure.items, heads) : [newRow(null)]));
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const { items, error: rowError } = itemsPayload(rows, heads);
    if (rowError) return setError(rowError);
    try {
      await save({ academicYearId: yearId, classId, items }).unwrap();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{structure ? `Edit fees · ${structure.className}` : 'New fee structure'}</DialogTitle>
        <DialogDescription>Bills already generated keep their amounts; changes apply to bills generated afterwards.</DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Class" required>
              <Select value={classId} onChange={(e) => setClassId(e.target.value)} disabled={Boolean(structure)}>
                <option value="">Choose class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Session" required>
              <Select value={yearId} onChange={(e) => setYearId(e.target.value)} disabled={Boolean(structure)}>
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <ItemsEditor rows={rows} onChange={setRows} heads={heads} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || !classId || !yearId || rows.length === 0}>
              Save structure
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Bulk setup: the same fee items for several classes at once. */
export function BulkSetupDialog({ open, onClose, heads, years, classes, currentYearId }) {
  const [bulk, { isLoading }] = useBulkStructuresMutation();
  const [yearId, setYearId] = useState(currentYearId ?? '');
  const [picked, setPicked] = useState(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const [rows, setRows] = useState([newRow(null)]);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const toggle = (id) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    const { items, error: rowError } = itemsPayload(rows, heads);
    if (rowError) return setError(rowError);
    try {
      setResult(await bulk({ academicYearId: yearId, classIds: [...picked], items, overwrite }).unwrap());
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Bulk setup</DialogTitle>
        <DialogDescription>Give several classes the same fee items. Classes that already have fees are skipped unless you choose to replace them.</DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          {result && (
            <Alert tone="success">
              {result.created.length} created, {result.updated.length} updated{result.skipped.length ? `, skipped (already set up): ${result.skipped.join(', ')}` : ''}.
            </Alert>
          )}
          <FormField label="Session" required>
            <Select value={yearId} onChange={(e) => setYearId(e.target.value)}>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </Select>
          </FormField>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Classes</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} /> {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <ItemsEditor rows={rows} onChange={setRows} heads={heads} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Replace fees of classes that already have them
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={isLoading || picked.size === 0 || !yearId}>
              Apply to {picked.size} class{picked.size === 1 ? '' : 'es'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Update Transport Fees: move everyone paying the old fee to the new fee, after a preview. */
export function TransportFeeDialog({ open, onClose }) {
  const { data: stoppages = [] } = useTransportListQuery({ kind: 'stoppages' }, { skip: !open });
  const [update, { isLoading }] = useTransportFeeUpdateMutation();
  const [form, setForm] = useState({ oldFee: '', newFee: '' });
  const [picked, setPicked] = useState(new Set());
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [done, setDone] = useState(null);

  const body = () => {
    const oldFeePaise = rupeesToPaise(form.oldFee);
    const newFeePaise = rupeesToPaise(form.newFee);
    if ([oldFeePaise, newFeePaise].some((v) => v === undefined || Number.isNaN(v))) {
      setError('Enter both fees like 800 or 800.50');
      return null;
    }
    return { oldFeePaise, newFeePaise, ...(picked.size ? { stoppageIds: [...picked] } : {}) };
  };
  const run = async (dryRun) => {
    setError(null);
    const payload = body();
    if (!payload) return;
    try {
      const result = await update({ ...payload, dryRun }).unwrap();
      if (dryRun) setPreview({ ...result, payload });
      else {
        setDone(result);
        setPreview(null);
      }
    } catch (err) {
      setError(errorText(err));
    }
  };
  const toggle = (id) => {
    setPreview(null);
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>Update transport fees</DialogTitle>
        <DialogDescription>Moves students who pay the old monthly fee to the new one. Bills already generated are not changed.</DialogDescription>
        <div className="space-y-4">
          {error && <Alert>{error}</Alert>}
          {done && <Alert tone="success">Updated {done.updatedStudents} student(s) and {done.updatedStoppages} stoppage fee(s).</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Old fee (₹ / month)" required>
              <Input inputMode="decimal" value={form.oldFee} onChange={(e) => (setPreview(null), setForm((f) => ({ ...f, oldFee: e.target.value })))} />
            </FormField>
            <FormField label="New fee (₹ / month)" required>
              <Input inputMode="decimal" value={form.newFee} onChange={(e) => (setPreview(null), setForm((f) => ({ ...f, newFee: e.target.value })))} />
            </FormField>
          </div>
          {stoppages.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Only these stoppages (leave empty for all)</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {stoppages.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} /> {s.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {preview && (
            <Alert tone="info">
              {preview.matchedStudents} student(s) pay {formatINR(preview.payload.oldFeePaise)} and would move to {formatINR(preview.payload.newFeePaise)}; {preview.matchedStoppages} stoppage default(s) change too.
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button type="button" variant="outline" disabled={isLoading} onClick={() => run(true)}>
              Preview
            </Button>
            <Button type="button" disabled={isLoading || !preview || preview.matchedStudents + preview.matchedStoppages === 0} onClick={() => run(false)}>
              Update fees
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
