import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useFeeHeadsQuery, useFeePoliciesQuery, useUpdateFeePoliciesMutation } from '@/api/erpApi';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';

const POLICIES = [
  ['FULL_ANNUAL', 'Full annual fee — bill every month of the session'],
  ['REMAINING_MONTHS', 'Remaining months — bill only from the admission month'],
  ['PRORATED', 'Prorated — admission month by days, then full months'],
];

const toDraft = (p) => ({
  enabled: p.lateFee.enabled,
  perDay: paiseToRupeesInput(p.lateFee.perDayPaise),
  graceDays: String(p.lateFee.graceDays),
  maxCap: paiseToRupeesInput(p.lateFee.maxCapPaise),
  defaultPolicy: p.midSessionAdmission.defaultPolicy,
  overrides: p.midSessionAdmission.headOverrides,
});

/** Settings → Fee policies (Q-07/Q-08/Q-09): late fee and mid-session admission rules, per school. */
export function FeePoliciesPanel() {
  const { data: policies, isLoading, isError, error: loadError } = useFeePoliciesQuery();
  const { data: heads = [] } = useFeeHeadsQuery();
  const [save, { isLoading: saving }] = useUpdateFeePoliciesMutation();
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState(null);
  const values = draft ?? (policies ? toDraft(policies) : null);

  if (isLoading) return <Spinner className="py-12" />;
  if (isError) return <Alert>{loadError?.message ?? 'Could not load fee policies.'}</Alert>;
  if (!values) return null;

  const set = (patch) => {
    setStatus(null);
    setDraft({ ...values, ...patch });
  };

  const submit = async (e) => {
    e.preventDefault();
    const perDayPaise = values.enabled ? rupeesToPaise(values.perDay) : 0;
    const maxCapPaise = values.enabled ? rupeesToPaise(values.maxCap) : 0;
    const graceDays = Number(values.graceDays || 0);
    if ([perDayPaise, maxCapPaise].some((v) => v === undefined || Number.isNaN(v)) || !Number.isInteger(graceDays) || graceDays < 0) {
      return setStatus({ tone: 'error', message: 'Enter the amounts like 10 or 10.50 and grace days as a whole number.' });
    }
    try {
      const saved = await save({
        lateFee: { enabled: values.enabled, perDayPaise: perDayPaise ?? 0, graceDays, maxCapPaise: maxCapPaise ?? 0 },
        midSessionAdmission: { defaultPolicy: values.defaultPolicy, headOverrides: values.overrides.filter((o) => o.feeHeadId) },
      }).unwrap();
      setDraft(toDraft(saved));
      setStatus({ tone: 'success', message: 'Fee policies saved. They apply to bills generated from now on; late fee applies to all open bills.' });
    } catch (err) {
      setStatus({ tone: 'error', message: err.details?.[0]?.message ?? err.message });
    }
  };

  const setOverride = (index, patch) => set({ overrides: values.overrides.map((o, i) => (i === index ? { ...o, ...patch } : o)) });

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {status && <Alert tone={status.tone}>{status.message}</Alert>}

      <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Late fee">
        <div>
          <h2 className="font-semibold">Late fee</h2>
          <p className="mt-1 text-sm text-muted-foreground">Off until you switch it on. A maximum is always required so a bill can never grow without limit.</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={values.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Charge a late fee on bills paid after the due date
        </label>
        {values.enabled && (
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Late fee per day (₹)" required>
              <Input inputMode="decimal" value={values.perDay} onChange={(e) => set({ perDay: e.target.value })} />
            </FormField>
            <FormField label="Grace days" hint="Days after the due date with no late fee.">
              <Input inputMode="numeric" value={values.graceDays} onChange={(e) => set({ graceDays: e.target.value })} />
            </FormField>
            <FormField label="Maximum late fee per bill (₹)" required>
              <Input inputMode="decimal" value={values.maxCap} onChange={(e) => set({ maxCap: e.target.value })} />
            </FormField>
          </div>
        )}
        {values.enabled && rupeesToPaise(values.perDay) > 0 && rupeesToPaise(values.maxCap) > 0 && (
          <p className="text-sm text-muted-foreground">
            Example: {formatINR(rupeesToPaise(values.perDay))} per day after {values.graceDays || 0} grace day(s), never more than {formatINR(rupeesToPaise(values.maxCap))} per bill.
          </p>
        )}
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Mid-session admission">
        <div>
          <h2 className="font-semibold">Mid-session admission</h2>
          <p className="mt-1 text-sm text-muted-foreground">How a student who joins after the session started is billed for the months before and in the admission month.</p>
        </div>
        <FormField label="School default">
          <Select value={values.defaultPolicy} onChange={(e) => set({ defaultPolicy: e.target.value })}>
            {POLICIES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </FormField>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Different rule for a fee head</legend>
          {values.overrides.map((o, index) => (
            <div key={index} className="flex flex-wrap items-end gap-2">
              <FormField label={`Fee head ${index + 1}`}>
                <Select value={o.feeHeadId} onChange={(e) => setOverride(index, { feeHeadId: e.target.value })}>
                  <option value="">Choose head</option>
                  {heads.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label={`Rule for head ${index + 1}`}>
                <Select value={o.policy} onChange={(e) => setOverride(index, { policy: e.target.value })}>
                  {POLICIES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label.split(' — ')[0]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <Button type="button" variant="ghost" size="icon" onClick={() => set({ overrides: values.overrides.filter((_, i) => i !== index) })} aria-label={`Remove rule ${index + 1}`}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => set({ overrides: [...values.overrides, { feeHeadId: '', policy: 'REMAINING_MONTHS' }] })}>
            <Plus /> Add rule
          </Button>
        </fieldset>
      </section>

      <Button type="submit" disabled={saving}>
        <Save /> Save fee policies
      </Button>
    </form>
  );
}
