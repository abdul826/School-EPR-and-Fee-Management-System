import { useState } from 'react';
import { Link } from 'react-router';
import { FileBadge, LogOut, Printer, RotateCcw } from 'lucide-react';
import { useCancelCertificateMutation, useCertificatesQuery, useStudentActionMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Alert, FormField } from '@/components/ui/form';
import { Badge, formatDate } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function ActionDialog({ title, description, open, onClose, onSubmit, submitLabel, destructive, children, disabled }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy || disabled}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Mark Left / Undo Left / TC / Bonafide buttons for the student details drawer (FR-011, FR-013). */
export function LeavingActions({ student }) {
  const [act] = useStudentActionMutation();
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState({});
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const open = (name, initial = {}) => {
    setForm(initial);
    setDialog(name);
  };
  const close = () => setDialog(null);
  const call = (action, body) => act({ id: student.id, action, ...body }).unwrap();

  return (
    <>
      {student.status === 'ACTIVE' && (
        <>
          <Button variant="outline" size="sm" onClick={() => open('leave', { leftDate: today(), issueTc: true, reason: '', conduct: 'Good', remarks: '' })}>
            <LogOut /> Mark left
          </Button>
          <Button variant="outline" size="sm" onClick={() => open('bonafide', { purpose: '' })}>
            <FileBadge /> Bonafide
          </Button>
        </>
      )}
      {student.status === 'LEFT' && (
        <>
          <Button variant="outline" size="sm" onClick={() => open('undo', { reason: '' })}>
            <RotateCcw /> Undo left
          </Button>
          {!student.leftInfo?.tcCertificateId && (
            <Button variant="outline" size="sm" onClick={() => open('tc', { conduct: 'Good', remarks: '' })}>
              <FileBadge /> Issue TC
            </Button>
          )}
        </>
      )}

      <ActionDialog
        open={dialog === 'leave'}
        onClose={close}
        title={`Mark ${student.fullName} as left`}
        description="Closes the current enrollment. The student stays in records and can be restored with Undo left."
        submitLabel="Mark left"
        destructive
        disabled={(form.reason ?? '').trim().length < 3}
        onSubmit={() => call('leave', { leftDate: form.leftDate, reason: form.reason, issueTc: form.issueTc, conduct: form.conduct, remarks: form.remarks })}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Leaving date" required>
            <Input type="date" max={today()} value={form.leftDate ?? ''} onChange={set('leftDate')} />
          </FormField>
          <FormField label="Reason" required>
            <Input value={form.reason ?? ''} onChange={set('reason')} maxLength={300} />
          </FormField>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(form.issueTc)} onChange={set('issueTc')} /> Issue transfer certificate (TC) now
        </label>
        {form.issueTc && (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Conduct">
              <Input value={form.conduct ?? ''} onChange={set('conduct')} maxLength={60} />
            </FormField>
            <FormField label="Remarks">
              <Input value={form.remarks ?? ''} onChange={set('remarks')} maxLength={300} />
            </FormField>
          </div>
        )}
      </ActionDialog>

      <ActionDialog
        open={dialog === 'undo'}
        onClose={close}
        title="Undo left"
        description="The student becomes active again in the same class. An issued TC is cancelled (kept for the record)."
        submitLabel="Undo left"
        disabled={(form.reason ?? '').trim().length < 3}
        onSubmit={() => call('undo-leave', { reason: form.reason })}
      >
        <FormField label="Reason" required>
          <Textarea rows={2} value={form.reason ?? ''} onChange={set('reason')} maxLength={300} />
        </FormField>
      </ActionDialog>

      <ActionDialog open={dialog === 'tc'} onClose={close} title="Issue transfer certificate" description="Uses the leaving date and reason recorded for the student." submitLabel="Issue TC" onSubmit={() => call('tc', { conduct: form.conduct, remarks: form.remarks })}>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Conduct">
            <Input value={form.conduct ?? ''} onChange={set('conduct')} maxLength={60} />
          </FormField>
          <FormField label="Remarks">
            <Input value={form.remarks ?? ''} onChange={set('remarks')} maxLength={300} />
          </FormField>
        </div>
      </ActionDialog>

      <ActionDialog
        open={dialog === 'bonafide'}
        onClose={close}
        title="Bonafide certificate"
        description="Certifies that the student currently studies in this school."
        submitLabel="Issue certificate"
        disabled={(form.purpose ?? '').trim().length < 3}
        onSubmit={() => call('bonafide', { purpose: form.purpose })}
      >
        <FormField label="Purpose" required hint="For example: opening a bank account, scholarship application.">
          <Input value={form.purpose ?? ''} onChange={set('purpose')} maxLength={200} />
        </FormField>
      </ActionDialog>
    </>
  );
}

/** Certificates issued to the student, with print links and cancellation. */
export function CertificateList({ studentId }) {
  const { data: certs = [] } = useCertificatesQuery(studentId);
  const [cancel] = useCancelCertificateMutation();
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  if (!certs.length) return null;
  return (
    <section aria-labelledby="certs-title">
      <h3 id="certs-title" className="font-semibold">
        Certificates
      </h3>
      {error && <Alert className="mt-2">{error}</Alert>}
      <ul className="mt-2 divide-y rounded-lg border">
        {certs.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="font-mono text-xs">{c.certNo}</span>
            <span>{c.type === 'TC' ? 'Transfer certificate' : 'Bonafide'}</span>
            <span className="text-xs text-muted-foreground">{formatDate(c.issuedAt)}</span>
            {c.status === 'CANCELLED' ? (
              <Badge tone="danger" title={c.cancelReason ?? ''}>
                Cancelled
              </Badge>
            ) : (
              <span className="ml-auto flex gap-1">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/print/certificate/${c.id}`} target="_blank" rel="noreferrer">
                    <Printer /> Print
                  </Link>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => (setCancelling(c), setReason(''), setError(null))}>
                  Cancel
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {cancelling && (
        <div className="mt-2 space-y-2 rounded-lg border p-3">
          <FormField label={`Reason for cancelling ${cancelling.certNo}`} required>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setCancelling(null)}>
              Keep
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={reason.trim().length < 3}
              onClick={async () => {
                try {
                  await cancel({ id: cancelling.id, reason }).unwrap();
                  setCancelling(null);
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              Cancel certificate
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
