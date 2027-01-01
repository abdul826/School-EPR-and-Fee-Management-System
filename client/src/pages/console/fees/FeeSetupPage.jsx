import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAcademicYearsQuery, useClassesQuery, useCreateFeeHeadMutation, useDeleteStructureMutation, useFeeHeadsQuery, useFeeStructuresQuery, useUpdateFeeHeadMutation } from '@/api/erpApi';
import { formatINR } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader } from '@/components/ui/misc';
import { BulkSetupDialog, StructureDialog, TransportFeeDialog } from './StructureDialogs';

const errorText = (err) => err.details?.[0]?.message ?? err.message ?? 'Something went wrong';

function FeeHeadsCard({ heads }) {
  const [create, { isLoading }] = useCreateFeeHeadMutation();
  const [update] = useUpdateFeeHeadMutation();
  const [form, setForm] = useState({ name: '', isTransport: false, spreadAnnually: false, newAdmissionConcessionOnly: false });
  const [error, setError] = useState(null);
  const flag = (key) => ({ checked: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.checked })) });

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await create(form).unwrap();
      setForm({ name: '', isTransport: false, spreadAnnually: false, newAdmissionConcessionOnly: false });
    } catch (err) {
      setError(errorText(err));
    }
  };
  const remove = async (head) => {
    setError(null);
    try {
      await update({ id: head.id, isActive: false }).unwrap();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Fee heads">
      <div>
        <h2 className="font-semibold">Fee heads</h2>
        <p className="mt-1 text-sm text-muted-foreground">Kinds of charge, for example Tuition, Exam, Transport.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      <form onSubmit={submit} className="space-y-3">
        <div className="flex items-end gap-2">
          <FormField label="New fee head" className="flex-1">
            <Input placeholder="e.g. Tuition, Transport" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} maxLength={60} />
          </FormField>
          <Button type="submit" size="icon" disabled={isLoading || !form.name.trim()} aria-label="Add fee head">
            <Plus />
          </Button>
        </div>
        <div className="space-y-1.5 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" {...flag('isTransport')} /> Optional service (e.g. Transport — only for students who use it)
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" disabled={form.isTransport} {...flag('spreadAnnually')} /> Spread across 12 months (e.g. Exam Fee, Lab Charge)
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" disabled={form.isTransport} {...flag('newAdmissionConcessionOnly')} /> Concession-only for new admissions (deducted, never charged)
          </label>
        </div>
      </form>
      {heads.length === 0 ? (
        <p className="text-sm text-muted-foreground">No fee heads yet. Add Tuition first.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm">
          {heads.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
              <span className="font-medium">{h.name}</span>
              {h.isOptional && <Badge tone="warning">Optional</Badge>}
              {h.spreadAnnually && <Badge>Spread /12</Badge>}
              {h.newAdmissionConcessionOnly && <Badge tone="primary">New admissions concession</Badge>}
              <Button variant="ghost" size="icon" className="ml-auto text-destructive" onClick={() => remove(h)} aria-label={`Remove ${h.name}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StructuresCard({ heads }) {
  const { data: years = [] } = useAcademicYearsQuery();
  const { data: classes = [] } = useClassesQuery();
  const current = years.find((y) => y.isCurrent) ?? years[0];
  const [yearId, setYearId] = useState('');
  const activeYear = yearId || current?.id || '';
  const { data: structures = [], isLoading } = useFeeStructuresQuery({ academicYearId: activeYear }, { skip: !activeYear });
  const [remove] = useDeleteStructureMutation();
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState(null);
  const yearName = years.find((y) => y.id === activeYear)?.name;
  const close = () => setDialog(null);

  const del = async (s) => {
    setError(null);
    try {
      await remove(s.id).unwrap();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Fee structures">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="font-semibold">Fee structures</h2>
          <p className="mt-1 text-sm text-muted-foreground">What each class pays in a session.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'transport' })}>
          Update Transport Fees
        </Button>
        <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'bulk' })} disabled={heads.length === 0}>
          Bulk setup
        </Button>
        <Button size="sm" onClick={() => setDialog({ kind: 'structure' })} disabled={heads.length === 0}>
          <Plus /> New Structure
        </Button>
      </div>
      {years.length > 1 && (
        <FormField label="Session" className="w-48">
          <Select value={activeYear} onChange={(e) => setYearId(e.target.value)}>
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      {error && <Alert>{error}</Alert>}
      {isLoading && <Spinner />}
      {!isLoading && structures.length === 0 && <EmptyState icon={Pencil} title="No fee structures yet">{heads.length ? 'Use Bulk setup to fill many classes at once.' : 'Add fee heads first.'}</EmptyState>}
      <ul className="space-y-2">
        {structures.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
            <div>
              <p className="font-medium">
                {s.className} Fees {s.academicYear}
              </p>
              <p className="text-sm text-muted-foreground tabular-amount">
                {formatINR(s.totals.monthlyPaise[0])}/mo (mandatory) · {s.items.length} item(s) · {formatINR(s.totals.annualPaise)} a year
              </p>
            </div>
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => setDialog({ kind: 'structure', structure: s })} aria-label={`Edit ${s.className} fees`}>
              <Pencil /> Edit
            </Button>
            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => del(s)} aria-label={`Delete ${s.className} fees`}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      {dialog?.kind === 'structure' && (
        <StructureDialog key={dialog.structure?.id ?? 'new'} open onClose={close} structure={dialog.structure} heads={heads} years={years} classes={classes} currentYearId={activeYear} />
      )}
      {dialog?.kind === 'bulk' && <BulkSetupDialog open onClose={close} heads={heads} years={years} classes={classes} currentYearId={activeYear} />}
      {dialog?.kind === 'transport' && <TransportFeeDialog open onClose={close} />}
      {yearName && structures.length > 0 && <p className="text-xs text-muted-foreground">Showing session {yearName}.</p>}
    </section>
  );
}

/** Fee Setup (IMG-09 / IMG-10): fee heads on the left, class fee structures on the right. */
export function FeeSetupPage() {
  const { data: heads = [], isLoading, isError, error } = useFeeHeadsQuery();
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Fee Setup" description="Define fee heads and class-wise fee structures. Annual heads can be spread over 12 months exactly." />
      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load fee heads.'}</Alert>}
      {!isLoading && !isError && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <FeeHeadsCard heads={heads} />
          <StructuresCard heads={heads} />
        </div>
      )}
    </section>
  );
}
