import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, KeyRound, Pencil, Plus, Search, UserRound } from 'lucide-react';
import { useCreateStaffMutation, useGrantTeacherAccessMutation, useRevokeTeacherAccessMutation, useStaffQuery, useUpdateStaffMutation } from '@/api/erpApi';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader, formatDate } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

const MOBILE = /^(\+?91[\s-]?)?0?[6-9]\d{4}[\s-]?\d{5}$/;

const schema = z.object({
  fullName: z.string().trim().min(1, 'Enter the full name').max(120),
  staffType: z.enum(['TEACHING', 'NON_TEACHING']),
  employeeCode: z.string().trim().max(30),
  designation: z.string().trim().max(80),
  phone: z.string().trim().refine((v) => !v || MOBILE.test(v), 'Enter a valid 10-digit mobile number'),
  email: z.union([z.literal(''), z.email('Enter a valid email address')]),
  gender: z.enum(['', 'MALE', 'FEMALE', 'OTHER']),
  joiningDate: z.string(),
  address: z.string().max(300),
  salary: z.string().refine((v) => !Number.isNaN(rupeesToPaise(v)), 'Enter an amount like 25000 or 25000.50'),
});

const toForm = (s, staffType) => ({
  fullName: s?.fullName ?? '',
  staffType: s?.staffType ?? staffType,
  employeeCode: s?.employeeCode ?? '',
  designation: s?.designation ?? '',
  phone: s?.phone ?? '',
  email: s?.email ?? '',
  gender: s?.gender ?? '',
  joiningDate: s?.joiningDate ?? '',
  address: s?.address ?? '',
  salary: paiseToRupeesInput(s?.monthlySalaryPaise),
});

function StaffFormDialog({ open, editing, staffType, onClose }) {
  const [create] = useCreateStaffMutation();
  const [update] = useUpdateStaffMutation();
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), values: toForm(editing, staffType) });

  const onSubmit = async ({ salary, employeeCode, ...values }) => {
    setServerError(null);
    const body = { ...values, monthlySalaryPaise: rupeesToPaise(salary) ?? '' };
    if (employeeCode) body.employeeCode = employeeCode;
    try {
      if (editing) await update({ id: editing.id, ...body }).unwrap();
      else await create(body).unwrap();
      onClose();
    } catch (err) {
      if (err.code === 'VALIDATION_ERROR') for (const d of err.details ?? []) setError(d.path === 'monthlySalaryPaise' ? 'salary' : d.path, { message: d.message });
      setServerError(err.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{editing ? `Edit ${editing.fullName}` : staffType === 'TEACHING' ? 'Add teacher' : 'Add staff member'}</DialogTitle>
        <DialogDescription>Employee code is generated automatically when left empty.</DialogDescription>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          {serverError && <Alert>{serverError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Full name" error={errors.fullName?.message} required>
              <Input {...register('fullName')} />
            </FormField>
            <FormField label="Type" error={errors.staffType?.message}>
              <Select {...register('staffType')}>
                <option value="TEACHING">Teaching</option>
                <option value="NON_TEACHING">Non-teaching</option>
              </Select>
            </FormField>
            <FormField label="Employee code" error={errors.employeeCode?.message}>
              <Input {...register('employeeCode')} placeholder="Auto" />
            </FormField>
            <FormField label="Designation" error={errors.designation?.message}>
              <Input {...register('designation')} placeholder="e.g. TGT Maths, Driver" />
            </FormField>
            <FormField label="Mobile number" hint="Teachers sign in with this number." error={errors.phone?.message}>
              <Input type="tel" {...register('phone')} />
            </FormField>
            <FormField label="Email" error={errors.email?.message}>
              <Input type="email" {...register('email')} />
            </FormField>
            <FormField label="Gender" error={errors.gender?.message}>
              <Select {...register('gender')}>
                <option value="">—</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </Select>
            </FormField>
            <FormField label="Joining date" error={errors.joiningDate?.message}>
              <Input type="date" {...register('joiningDate')} />
            </FormField>
            <FormField label="Monthly salary (₹)" hint="Used by Salaries later." error={errors.salary?.message}>
              <Input inputMode="decimal" {...register('salary')} />
            </FormField>
            <FormField label="Address" error={errors.address?.message} className="sm:col-span-2">
              <Textarea rows={2} {...register('address')} />
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CredentialDialog({ credential, onClose }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open={Boolean(credential)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>Login created for {credential?.name}</DialogTitle>
        <DialogDescription>Share privately. Sign in with {credential?.login}. The password is shown only once and must be changed at first sign-in.</DialogDescription>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg border bg-muted px-3 py-2 font-mono text-base" data-testid="teacher-temporary-password">
            {credential?.password}
          </code>
          <Button
            variant="outline"
            onClick={() =>
              navigator.clipboard
                ?.writeText(credential.password)
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }
          >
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

/** Teachers page (staffType TEACHING, with Give Access) and Staff page (NON_TEACHING). */
export function StaffDirectoryPage({ staffType }) {
  const teaching = staffType === 'TEACHING';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const { data: staff = [], isLoading, isError, error } = useStaffQuery({ staffType, ...(query ? { q: query } : {}), ...(showInactive ? { includeInactive: 'true' } : {}) });
  const [grant] = useGrantTeacherAccessMutation();
  const [revoke] = useRevokeTeacherAccessMutation();
  const [update] = useUpdateStaffMutation();
  const [form, setForm] = useState(null);
  const [credential, setCredential] = useState(null);
  const [actionError, setActionError] = useState(null);

  const act = async (promise, after) => {
    setActionError(null);
    try {
      const result = await promise.unwrap();
      after?.(result);
    } catch (err) {
      setActionError(err.details?.[0]?.message ?? err.message);
    }
  };

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader
        title={teaching ? 'Teachers' : 'Staff'}
        description={teaching ? 'Teacher directory and login access.' : 'Non-teaching staff directory.'}
        actions={
          <Button onClick={() => setForm({ editing: null })}>
            <Plus /> {teaching ? 'Add teacher' : 'Add staff member'}
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <form
          role="search"
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <Input aria-label={`Search ${teaching ? 'teachers' : 'staff'}`} placeholder="Search name, code or mobile" value={search} onChange={(e) => setSearch(e.target.value)} className="w-72" />
          <Button type="submit" variant="outline" aria-label="Search">
            <Search />
          </Button>
        </form>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
        </label>
      </div>
      {actionError && <Alert>{actionError}</Alert>}
      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load the directory.'}</Alert>}
      {!isLoading && !isError && staff.length === 0 && <EmptyState icon={UserRound} title={query ? 'No matches' : teaching ? 'No teachers yet' : 'No staff yet'} />}

      {staff.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Name</th>
                <th scope="col" className="px-4 py-3 font-medium">Code</th>
                <th scope="col" className="px-4 py-3 font-medium">Designation</th>
                <th scope="col" className="px-4 py-3 font-medium">Contact</th>
                <th scope="col" className="px-4 py-3 font-medium">Salary / month</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {staff.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{s.fullName}</div>
                    {s.joiningDate && <div className="text-xs text-muted-foreground">Joined {formatDate(s.joiningDate)}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{s.employeeCode}</td>
                  <td className="px-4 py-3">{s.designation ?? '—'}</td>
                  <td className="px-4 py-3">
                    <div>{s.phone ?? '—'}</div>
                    {s.email && <div className="text-xs text-muted-foreground">{s.email}</div>}
                  </td>
                  <td className="px-4 py-3 tabular-amount">{s.monthlySalaryPaise !== null ? formatINR(s.monthlySalaryPaise) : '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={s.isActive ? 'success' : 'neutral'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                      {teaching && s.access.hasLogin && s.access.isActive && <Badge tone="success">Login active</Badge>}
                      {teaching && s.access.hasLogin && s.access.mustChangePassword && s.access.isActive && <Badge tone="warning">Password change pending</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setForm({ editing: s })} aria-label={`Edit ${s.fullName}`}>
                        <Pencil /> Edit
                      </Button>
                      {teaching && s.isActive && (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`${s.access.hasLogin && s.access.isActive ? 'Reset login for' : 'Give access to'} ${s.fullName}`}
                          onClick={() => act(grant({ id: s.id }), (r) => setCredential({ name: s.fullName, login: s.phone ?? s.email, password: r.temporaryPassword }))}
                        >
                          <KeyRound /> {s.access.hasLogin && s.access.isActive ? 'Reset login' : 'Give access'}
                        </Button>
                      )}
                      {teaching && s.access.hasLogin && s.access.isActive && (
                        <Button variant="ghost" size="sm" onClick={() => act(revoke(s.id))} aria-label={`Remove login of ${s.fullName}`}>
                          Remove login
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => act(update({ id: s.id, isActive: !s.isActive }))} aria-label={`${s.isActive ? 'Deactivate' : 'Activate'} ${s.fullName}`}>
                        {s.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {form && <StaffFormDialog open editing={form.editing} staffType={staffType} onClose={() => setForm(null)} />}
      <CredentialDialog credential={credential} onClose={() => setCredential(null)} />
    </section>
  );
}

export const TeachersPage = () => <StaffDirectoryPage staffType="TEACHING" />;
export const StaffPage = () => <StaffDirectoryPage staffType="NON_TEACHING" />;
