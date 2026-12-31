import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, KeyRound, Plus, UserCog } from 'lucide-react';
import {
  useCreateOfficeLoginMutation,
  useOfficeLoginsQuery,
  useResetOfficeLoginPasswordMutation,
  useSetOfficeLoginActiveMutation,
} from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { ROLE_LABELS } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, PasswordInput, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader, formatDateTime } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { newPasswordRule } from '@/pages/auth/ChangePasswordPage';

const createSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter the full name').max(120),
    email: z.email('Enter a valid email address'),
    phone: z
      .string()
      .trim()
      .refine((v) => !v || /^(\+?91[\s-]?)?0?[6-9]\d{4}[\s-]?\d{5}$/.test(v), 'Enter a valid 10-digit mobile number')
      .optional(),
    passwordMode: z.enum(['generate', 'manual']),
    password: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.passwordMode !== 'manual') return;
    const result = newPasswordRule.safeParse(v.password ?? '');
    if (!result.success) ctx.addIssue({ code: 'custom', path: ['password'], message: result.error.issues[0].message });
  });

function TemporaryPasswordDialog({ credential, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(credential.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Dialog open={Boolean(credential)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Temporary password</DialogTitle>
        <DialogDescription>
          Share this password privately with {credential?.name}. It is shown only once; they must set their own password when they first sign in.
        </DialogDescription>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg border bg-muted px-3 py-2 font-mono text-base tracking-wider" data-testid="temporary-password">
            {credential?.password}
          </code>
          <Button variant="outline" onClick={copy} aria-label="Copy password">
            <Copy /> {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateLoginDialog({ open, onOpenChange, onCreated }) {
  const [createLogin] = useCreateOfficeLoginMutation();
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    watch,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(createSchema),
    defaultValues: { fullName: '', email: '', phone: '', passwordMode: 'generate', password: '' },
  });
  const mode = watch('passwordMode');

  const onSubmit = async ({ fullName, email, phone, passwordMode, password }) => {
    setServerError(null);
    try {
      const result = await createLogin({
        fullName,
        email,
        ...(phone ? { phone } : {}),
        ...(passwordMode === 'manual' ? { password } : {}),
      }).unwrap();
      reset();
      onOpenChange(false);
      onCreated(result);
    } catch (error) {
      if (error.code === 'VALIDATION_ERROR') for (const d of error.details ?? []) setError(d.path, { message: d.message });
      setServerError(error.code === 'CONFLICT' ? 'Another login already uses this email or mobile number.' : error.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Create office login</DialogTitle>
        <DialogDescription>Creates a School Admin login for a Principal or Director. They must change the password at first sign-in.</DialogDescription>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          {serverError && <Alert>{serverError}</Alert>}
          <FormField label="Full name" error={errors.fullName?.message} required>
            <Input {...register('fullName')} />
          </FormField>
          <FormField label="Email" error={errors.email?.message} required>
            <Input type="email" autoComplete="off" {...register('email')} />
          </FormField>
          <FormField label="Mobile number" hint="Optional. Allows signing in with the mobile number." error={errors.phone?.message}>
            <Input type="tel" autoComplete="off" {...register('phone')} />
          </FormField>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Initial password</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" value="generate" {...register('passwordMode')} /> Generate a temporary password (recommended)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" value="manual" {...register('passwordMode')} /> Set it myself
            </label>
          </fieldset>
          {mode === 'manual' && (
            <FormField label="Password" hint="At least 10 characters, with letters and digits." error={errors.password?.message} required>
              <PasswordInput autoComplete="new-password" {...register('password')} />
            </FormField>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create login'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog({ action, onCancel, onConfirm, busy, error }) {
  return (
    <Dialog open={Boolean(action)} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogTitle>{action?.title}</DialogTitle>
        <DialogDescription>{action?.description}</DialogDescription>
        {error && <Alert>{error}</Alert>}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant={action?.destructive ? 'destructive' : 'default'} disabled={busy} onClick={onConfirm}>
            {action?.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OfficeLoginsPage() {
  const me = useSelector(selectUser);
  const { data: logins = [], isLoading, isError, error, refetch } = useOfficeLoginsQuery();
  const [setActive, activeState] = useSetOfficeLoginActiveMutation();
  const [resetPassword, resetState] = useResetOfficeLoginPasswordMutation();
  const [createOpen, setCreateOpen] = useState(false);
  const [credential, setCredential] = useState(null);
  const [pending, setPending] = useState(null);
  const [actionError, setActionError] = useState(null);

  const confirm = async () => {
    setActionError(null);
    try {
      if (pending.kind === 'reset') {
        const result = await resetPassword({ id: pending.login.id }).unwrap();
        setCredential({ name: pending.login.fullName, password: result.temporaryPassword });
      } else {
        await setActive({ id: pending.login.id, isActive: pending.kind === 'activate' }).unwrap();
      }
      setPending(null);
    } catch (err) {
      setActionError(err.message ?? 'Action failed.');
    }
  };

  const ask = (kind, login) => {
    setActionError(null);
    const copy = {
      deactivate: {
        title: `Deactivate ${login.fullName}?`,
        description: 'They are signed out everywhere immediately and cannot sign in until reactivated.',
        confirmLabel: 'Deactivate',
        destructive: true,
      },
      activate: { title: `Reactivate ${login.fullName}?`, description: 'They will be able to sign in again.', confirmLabel: 'Reactivate' },
      reset: {
        title: `Reset password for ${login.fullName}?`,
        description: 'A new temporary password is generated, the account is unlocked and all their sessions end. They must set a new password at next sign-in.',
        confirmLabel: 'Reset password',
      },
    }[kind];
    setPending({ kind, login, ...copy });
  };

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader
        title="Office Logins"
        description="Principal / Director (School Admin) logins for your school."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus /> Create login
          </Button>
        }
      />

      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load logins.'} <Button variant="link" className="h-auto p-0" onClick={refetch}>Try again</Button></Alert>}
      {!isLoading && !isError && logins.length === 0 && <EmptyState icon={UserCog} title="No office logins yet" />}

      {logins.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Name</th>
                <th scope="col" className="px-4 py-3 font-medium">Email / mobile</th>
                <th scope="col" className="px-4 py-3 font-medium">Role</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Last sign-in</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {logins.map((l) => {
                const manageable = l.role === 'SCHOOL_ADMIN' && l.id !== me?.id;
                return (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-medium">
                      {l.fullName} {l.id === me?.id && <span className="text-xs text-muted-foreground">(you)</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div>{l.email}</div>
                      {l.phone && <div className="text-xs text-muted-foreground">{l.phone}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={l.role === 'SCHOOL_SUPER_ADMIN' ? 'primary' : 'neutral'}>{ROLE_LABELS[l.role]}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={l.isActive ? 'success' : 'danger'}>{l.isActive ? 'Active' : 'Deactivated'}</Badge>
                        {l.mustChangePassword && <Badge tone="warning">Password change pending</Badge>}
                        {l.locked && <Badge tone="danger">Locked</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{l.lastLoginAt ? formatDateTime(l.lastLoginAt) : 'Never'}</td>
                    <td className="px-4 py-3">
                      {manageable && (
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => ask('reset', l)} aria-label={`Reset password for ${l.fullName}`}>
                            <KeyRound /> Reset
                          </Button>
                          <Button
                            variant={l.isActive ? 'outline' : 'default'}
                            size="sm"
                            onClick={() => ask(l.isActive ? 'deactivate' : 'activate', l)}
                            aria-label={`${l.isActive ? 'Deactivate' : 'Reactivate'} ${l.fullName}`}
                          >
                            {l.isActive ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <CreateLoginDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(result) => result.temporaryPassword && setCredential({ name: result.login.fullName, password: result.temporaryPassword })}
      />
      <ConfirmDialog
        action={pending}
        onCancel={() => setPending(null)}
        onConfirm={confirm}
        busy={activeState.isLoading || resetState.isLoading}
        error={actionError}
      />
      <TemporaryPasswordDialog credential={credential} onClose={() => setCredential(null)} />
    </section>
  );
}
