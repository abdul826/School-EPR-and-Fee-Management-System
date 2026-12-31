import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, ExternalLink, Plus, School, Search } from 'lucide-react';
import { useOnboardSchoolMutation, usePlatformSchoolsQuery, useSetSchoolStatusMutation } from './platformApi';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader, formatDate } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const STATUS_TONE = { ACTIVE: 'success', SUSPENDED: 'danger', PROVISIONING: 'warning', ARCHIVED: 'neutral' };
const FILTERS = ['ALL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'];
// Mirrors server/src/tenancy/slug.js (the server re-validates and rejects reserved names).
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'platform', 'static', 'assets', 'mail', 'localhost']);

export function slugify(name) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/g, '');
}

/** `school-a` → `http://school-a.localhost:5173` based on the current platform address. */
export function schoolUrl(slug) {
  const { protocol, hostname, port } = window.location;
  const base = hostname.replace(/^platform\./, '');
  return `${protocol}//${slug}.${base}${port ? `:${port}` : ''}`;
}

const onboardSchema = z.object({
  name: z.string().trim().min(2, 'Enter the school name').max(150),
  slug: z
    .string()
    .trim()
    .regex(SLUG, '3–30 characters: lowercase letters, digits and hyphens')
    .refine((v) => !RESERVED.has(v), 'This address is reserved'),
  contactEmail: z.union([z.literal(''), z.email('Enter a valid email address')]),
  contactPhone: z.string().trim().max(20),
  adminName: z.string().trim().min(2, "Enter the school owner's name").max(120),
  adminEmail: z.email('Enter a valid email address'),
});

function OnboardDialog({ open, onOpenChange, onDone }) {
  const [onboard] = useOnboardSchoolMutation();
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    setValue,
    getFieldState,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(onboardSchema),
    defaultValues: { name: '', slug: '', contactEmail: '', contactPhone: '', adminName: '', adminEmail: '' },
  });

  const nameField = register('name');

  const onSubmit = async (v) => {
    setServerError(null);
    try {
      const result = await onboard({
        slug: v.slug,
        name: v.name,
        contact: { ...(v.contactEmail ? { email: v.contactEmail } : {}), ...(v.contactPhone ? { phone: v.contactPhone } : {}) },
        admin: { fullName: v.adminName, email: v.adminEmail },
      }).unwrap();
      reset();
      onOpenChange(false);
      onDone({ ...result, adminEmail: v.adminEmail });
    } catch (error) {
      if (error.code === 'VALIDATION_ERROR') {
        for (const d of error.details ?? []) setError(d.path === 'admin.email' ? 'adminEmail' : d.path === 'admin.fullName' ? 'adminName' : d.path, { message: d.message });
      }
      setServerError(error.status === 409 ? 'A school with this address already exists, or its database is not empty.' : error.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogTitle>Onboard a school</DialogTitle>
        <DialogDescription>Creates the school's own database, default settings and its first School Super Admin.</DialogDescription>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          {serverError && <Alert>{serverError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="School name" error={errors.name?.message} required className="sm:col-span-2">
              <Input
                {...nameField}
                onChange={(e) => {
                  nameField.onChange(e);
                  if (!getFieldState('slug').isDirty) setValue('slug', slugify(e.target.value));
                }}
              />
            </FormField>
            <FormField label="Web address" hint={`School URL: <address>.${window.location.hostname.replace(/^platform\./, '')}`} error={errors.slug?.message} required className="sm:col-span-2">
              <Input {...register('slug')} autoComplete="off" />
            </FormField>
            <FormField label="Office email" error={errors.contactEmail?.message}>
              <Input type="email" {...register('contactEmail')} />
            </FormField>
            <FormField label="Office phone" error={errors.contactPhone?.message}>
              <Input type="tel" {...register('contactPhone')} />
            </FormField>
            <FormField label="Owner (School Super Admin) name" error={errors.adminName?.message} required>
              <Input {...register('adminName')} />
            </FormField>
            <FormField label="Owner email (login)" error={errors.adminEmail?.message} required>
              <Input type="email" {...register('adminEmail')} />
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">A temporary password is generated and shown once. The owner must change it at first sign-in.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating school…' : 'Onboard school'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OnboardedDialog({ result, onClose }) {
  const [copied, setCopied] = useState(false);
  const url = result ? schoolUrl(result.school.slug) : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${url}\n${result.adminEmail}\n${result.temporaryPassword}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Dialog open={Boolean(result)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>{result?.school.name} is ready</DialogTitle>
        <DialogDescription>Share these sign-in details privately with the school owner. The password is shown only once.</DialogDescription>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Address</dt>
          <dd>
            <a href={url} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
              {url}
            </a>
          </dd>
          <dt className="text-muted-foreground">Login</dt>
          <dd>{result?.adminEmail}</dd>
          <dt className="text-muted-foreground">Temporary password</dt>
          <dd>
            <code className="rounded bg-muted px-2 py-1 font-mono" data-testid="school-temporary-password">
              {result?.temporaryPassword}
            </code>
          </dd>
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={copy}>
            <Copy /> {copied ? 'Copied' : 'Copy details'}
          </Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusDialog({ target, onClose }) {
  const [setStatus, { isLoading }] = useSetSchoolStatusMutation();
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const suspending = target?.next === 'SUSPENDED';

  const submit = async () => {
    setError(null);
    if (suspending && !reason.trim()) {
      setError('Please enter a reason for the suspension.');
      return;
    }
    try {
      await setStatus({ id: target.school.id, status: target.next, reason: reason.trim() || undefined }).unwrap();
      setReason('');
      onClose();
    } catch (err) {
      setError(err.message ?? 'Could not change the status.');
    }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>{suspending ? `Suspend ${target?.school.name}?` : `Activate ${target?.school.name}?`}</DialogTitle>
        <DialogDescription>
          {suspending
            ? 'Every user of this school is blocked immediately (website, logins and APIs). Data is kept.'
            : 'Users of this school can sign in again.'}
        </DialogDescription>
        {error && <Alert>{error}</Alert>}
        {suspending && (
          <FormField label="Reason" required>
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </FormField>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={suspending ? 'destructive' : 'default'} disabled={isLoading} onClick={submit}>
            {suspending ? 'Suspend school' : 'Activate school'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SchoolsPage() {
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [onboarded, setOnboarded] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);

  const params = { limit: 100, ...(status !== 'ALL' ? { status } : {}), ...(query ? { q: query } : {}) };
  const { data, isLoading, isError, error, isFetching } = usePlatformSchoolsQuery(params);
  const schools = data?.items ?? [];

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader
        title="Schools"
        description="Every school has its own database. Onboard, suspend or reactivate schools here."
        actions={
          <Button onClick={() => setOnboardOpen(true)}>
            <Plus /> Onboard school
          </Button>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={status === f}
              onClick={() => setStatus(f)}
              className={cn('rounded-md px-3 py-1.5 text-sm font-medium', status === f ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <form
          role="search"
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <Input aria-label="Search schools" placeholder="Search name or address" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
          <Button type="submit" variant="outline" aria-label="Search">
            <Search />
          </Button>
        </form>
      </div>

      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load schools.'}</Alert>}
      {!isLoading && !isError && schools.length === 0 && <EmptyState icon={School} title="No schools found" />}

      {schools.length > 0 && (
        <div className={cn('overflow-x-auto rounded-xl border bg-card', isFetching && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">School</th>
                <th scope="col" className="px-4 py-3 font-medium">Address</th>
                <th scope="col" className="px-4 py-3 font-medium">Database</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Onboarded</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {schools.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{s.name}</div>
                    {s.contact?.email && <div className="text-xs text-muted-foreground">{s.contact.email}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <a href={schoolUrl(s.slug)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                      {s.slug} <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{s.dbName}</td>
                  <td className="px-4 py-3">
                    <Badge tone={STATUS_TONE[s.status]}>{s.status.charAt(0) + s.status.slice(1).toLowerCase()}</Badge>
                    {s.suspendedReason && <div className="mt-1 text-xs text-muted-foreground">{s.suspendedReason}</div>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDate(s.activatedAt ?? s.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    {s.status === 'ACTIVE' && (
                      <Button variant="outline" size="sm" onClick={() => setStatusTarget({ school: s, next: 'SUSPENDED' })} aria-label={`Suspend ${s.name}`}>
                        Suspend
                      </Button>
                    )}
                    {s.status === 'SUSPENDED' && (
                      <Button size="sm" onClick={() => setStatusTarget({ school: s, next: 'ACTIVE' })} aria-label={`Activate ${s.name}`}>
                        Activate
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <OnboardDialog open={onboardOpen} onOpenChange={setOnboardOpen} onDone={setOnboarded} />
      <OnboardedDialog result={onboarded} onClose={() => setOnboarded(null)} />
      <StatusDialog target={statusTarget} onClose={() => setStatusTarget(null)} />
    </section>
  );
}
