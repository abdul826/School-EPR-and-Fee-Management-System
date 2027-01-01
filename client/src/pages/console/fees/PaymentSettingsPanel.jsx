import { useState } from 'react';
import { Save } from 'lucide-react';
import { usePaymentSettingsQuery, useUpdatePaymentSettingsMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';

/** Settings → Payments: the school's own UPI ID (for the QR on Collect Fee) and the receipt number prefix. */
export function PaymentSettingsPanel() {
  const { data, isLoading, isError, error } = usePaymentSettingsQuery();
  const [save, { isLoading: saving }] = useUpdatePaymentSettingsMutation();
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState(null);
  if (isLoading) return <Spinner className="py-12" />;
  if (isError) return <Alert>{error?.message ?? 'Could not load payment settings.'}</Alert>;
  const v = draft ?? { upiVpa: data.upiVpa ?? '', upiPayeeName: data.upiPayeeName ?? '', receiptPrefix: data.receiptPrefix };
  const set = (patch) => {
    setStatus(null);
    setDraft({ ...v, ...patch });
  };

  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const saved = await save({ upiVpa: v.upiVpa.trim() || null, upiPayeeName: v.upiPayeeName.trim() || null, receiptPrefix: v.receiptPrefix.trim() || 'RCP' }).unwrap();
          setDraft({ upiVpa: saved.upiVpa ?? '', upiPayeeName: saved.upiPayeeName ?? '', receiptPrefix: saved.receiptPrefix });
          setStatus({ tone: 'success', message: 'Payment settings saved.' });
        } catch (err) {
          setStatus({ tone: 'error', message: err.details?.[0]?.message ?? err.message });
        }
      }}
    >
      {status && <Alert tone={status.tone}>{status.message}</Alert>}
      <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="UPI">
        <div>
          <h2 className="font-semibold">UPI QR for fee collection</h2>
          <p className="mt-1 text-sm text-muted-foreground">When a UPI ID is set, Collect Fee shows a QR code for the exact amount. Leave it empty to turn the QR off.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="School UPI ID" hint="For example school@okbank">
            <Input value={v.upiVpa} onChange={(e) => set({ upiVpa: e.target.value })} maxLength={100} />
          </FormField>
          <FormField label="Name shown on the QR">
            <Input value={v.upiPayeeName} onChange={(e) => set({ upiPayeeName: e.target.value })} maxLength={100} />
          </FormField>
        </div>
      </section>
      <section className="space-y-4 rounded-xl border bg-card p-6" aria-label="Receipts">
        <div>
          <h2 className="font-semibold">Receipt numbers</h2>
          <p className="mt-1 text-sm text-muted-foreground">Receipts are numbered one after another in each session, for example RCP-00102.</p>
        </div>
        <FormField label="Prefix" hint="Letters and digits, up to 8." className="w-40">
          <Input value={v.receiptPrefix} onChange={(e) => set({ receiptPrefix: e.target.value })} maxLength={8} />
        </FormField>
      </section>
      <Button type="submit" disabled={saving}>
        <Save /> Save payment settings
      </Button>
    </form>
  );
}
