import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSearchParams } from 'react-router';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useBrandingSettingsQuery, useUpdateBrandingSettingsMutation } from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { brandingUpdated } from '@/store/tenantSlice';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { AcademicSetupPanel } from './AcademicSetupPanel';
import { FeePoliciesPanel } from './fees/FeePoliciesPanel';
import { PaymentSettingsPanel } from './fees/PaymentSettingsPanel';
import { PaymentGatewayPanel } from './fees/PaymentGatewayPanel';
import { GradingPanel } from './academics/GradingPanel';

const text = (max) => z.string().max(max, `Use at most ${max} characters`);

const schema = z.object({
  branding: z.object({
    name: z.string().trim().min(2, 'Enter the school name').max(150),
    shortCode: z.string().trim().max(4).regex(/^[A-Za-z0-9]*$/, 'Letters and digits only'),
    tagline: text(200),
    logoUrl: z.string().trim().refine((v) => !v || /^https:\/\/\S+$/i.test(v), 'Logo URL must start with https://'),
    primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Colour must look like #2563EB'),
    address: text(300),
    phone: z.string().trim().refine((v) => !v || /^(\+?91[\s-]?)?0?[6-9]\d{4}[\s-]?\d{5}$/.test(v), 'Enter a valid 10-digit mobile number'),
    email: z.union([z.literal(''), z.email('Enter a valid email address')]),
    admissionsOpen: z.boolean(),
    highlights: z.array(z.object({ value: text(40) })).max(8),
    leadership: z.array(z.object({ role: text(60), name: text(120), bio: text(300) })).max(4),
  }),
  publicSite: z.object({
    aboutTitle: text(120),
    aboutText: text(2000),
    whyUsTitle: text(120),
    whyUs: z.array(z.object({ title: text(80), text: text(300) })).max(8),
    feesNote: text(1000),
  }),
});

function toForm({ branding, publicSite }) {
  const s = (v) => v ?? '';
  return {
    branding: {
      name: s(branding.name),
      shortCode: s(branding.shortCode),
      tagline: s(branding.tagline),
      logoUrl: s(branding.logoUrl),
      primaryColor: branding.primaryColor ?? '#2563EB',
      address: s(branding.address),
      phone: s(branding.phone),
      email: s(branding.email),
      admissionsOpen: Boolean(branding.admissionsOpen),
      highlights: branding.highlights.map((value) => ({ value })),
      leadership: branding.leadership.map((l) => ({ role: l.role, name: l.name, bio: s(l.bio) })),
    },
    publicSite: {
      aboutTitle: s(publicSite.aboutTitle),
      aboutText: s(publicSite.aboutText),
      whyUsTitle: s(publicSite.whyUsTitle),
      whyUs: publicSite.whyUs.map((w) => ({ title: w.title, text: s(w.text) })),
      feesNote: s(publicSite.feesNote),
    },
  };
}

/** Drops empty repeater rows so a half-filled form does not fail server validation. */
function toPayload(values) {
  const { branding, publicSite } = values;
  return {
    branding: {
      ...branding,
      highlights: branding.highlights.map((h) => h.value.trim()).filter(Boolean),
      leadership: branding.leadership.filter((l) => l.role.trim() || l.name.trim()),
    },
    publicSite: { ...publicSite, whyUs: publicSite.whyUs.filter((w) => w.title.trim()) },
  };
}

function Repeater({ legend, hint, fields, onAdd, onRemove, max, disabled, children }) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{legend}</legend>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {fields.map((field, index) => (
        <div key={field.id} className="flex items-start gap-2 rounded-lg border bg-background p-3">
          <div className="grid flex-1 gap-3 sm:grid-cols-2">{children(index)}</div>
          {!disabled && (
            <Button type="button" variant="ghost" size="icon" onClick={() => onRemove(index)} aria-label={`Remove ${legend} item ${index + 1}`}>
              <Trash2 />
            </Button>
          )}
        </div>
      ))}
      {!disabled && fields.length < max && (
        <Button type="button" variant="outline" size="sm" onClick={onAdd}>
          <Plus /> Add
        </Button>
      )}
    </fieldset>
  );
}

function BrandingSettings() {
  const dispatch = useDispatch();
  const user = useSelector(selectUser);
  const canEdit = user?.role === 'SCHOOL_SUPER_ADMIN';
  const { data, isLoading, isError, error } = useBrandingSettingsQuery();
  const [save] = useUpdateBrandingSettingsMutation();
  const [status, setStatus] = useState(null);

  const form = useForm({ resolver: zodResolver(schema) });
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = form;
  const highlights = useFieldArray({ control, name: 'branding.highlights' });
  const leadership = useFieldArray({ control, name: 'branding.leadership' });
  const whyUs = useFieldArray({ control, name: 'publicSite.whyUs' });

  useEffect(() => {
    if (data) reset(toForm(data));
  }, [data, reset]);

  const onSubmit = async (values) => {
    setStatus(null);
    try {
      const saved = await save(toPayload(values)).unwrap();
      dispatch(brandingUpdated(saved.branding));
      reset(toForm(saved));
      setStatus({ tone: 'success', message: 'Settings saved. The public website shows the new details now.' });
    } catch (err) {
      if (err.code === 'VALIDATION_ERROR') for (const d of err.details ?? []) setError(d.path, { message: d.message });
      setStatus({ tone: 'error', message: err.code === 'VALIDATION_ERROR' ? 'Please correct the highlighted fields.' : err.message });
    }
  };

  const b = errors.branding ?? {};
  const p = errors.publicSite ?? {};

  return (
    <div className="space-y-6">
      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load settings.'}</Alert>}
      {!canEdit && data && <Alert tone="info">Only the School Super Admin can change these settings. You are viewing them read-only.</Alert>}

      {data && (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
          {status && <Alert tone={status.tone}>{status.message}</Alert>}
          <fieldset disabled={!canEdit} className="space-y-6">
            <div className="space-y-4 rounded-xl border bg-card p-6">
              <h2 className="font-semibold">Branding</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="School name" error={b.name?.message} required className="sm:col-span-2">
                  <Input {...register('branding.name')} />
                </FormField>
                <FormField label="Short code" hint="Up to 4 letters shown as the monogram." error={b.shortCode?.message}>
                  <Input maxLength={4} {...register('branding.shortCode')} />
                </FormField>
                <FormField label="Primary colour" error={b.primaryColor?.message}>
                  <Input {...register('branding.primaryColor')} placeholder="#2563EB" />
                </FormField>
                <FormField label="Tagline" error={b.tagline?.message} className="sm:col-span-2">
                  <Input {...register('branding.tagline')} />
                </FormField>
                <FormField label="Logo URL" hint="Optional https:// link. Logo upload arrives with file storage." error={b.logoUrl?.message} className="sm:col-span-2">
                  <Input {...register('branding.logoUrl')} />
                </FormField>
                <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
                  <input type="checkbox" className="size-4" {...register('branding.admissionsOpen')} /> Admissions open (shows the badge and accepts online applications)
                </label>
              </div>
              <Repeater
                legend="Highlights"
                hint="Short facts shown on the home page, e.g. “Nursery – Class 10”. Up to 8."
                fields={highlights.fields}
                onAdd={() => highlights.append({ value: '' })}
                onRemove={highlights.remove}
                max={8}
                disabled={!canEdit}
              >
                {(i) => (
                  <FormField label={`Highlight ${i + 1}`} error={b.highlights?.[i]?.value?.message} className="sm:col-span-2">
                    <Input {...register(`branding.highlights.${i}.value`)} />
                  </FormField>
                )}
              </Repeater>
              <Repeater
                legend="Leadership"
                hint="Director / Principal cards. Up to 4."
                fields={leadership.fields}
                onAdd={() => leadership.append({ role: '', name: '', bio: '' })}
                onRemove={leadership.remove}
                max={4}
                disabled={!canEdit}
              >
                {(i) => (
                  <>
                    <FormField label="Role" error={b.leadership?.[i]?.role?.message}>
                      <Input {...register(`branding.leadership.${i}.role`)} placeholder="Principal" />
                    </FormField>
                    <FormField label="Name" error={b.leadership?.[i]?.name?.message}>
                      <Input {...register(`branding.leadership.${i}.name`)} />
                    </FormField>
                    <FormField label="Short bio" error={b.leadership?.[i]?.bio?.message} className="sm:col-span-2">
                      <Textarea rows={2} {...register(`branding.leadership.${i}.bio`)} />
                    </FormField>
                  </>
                )}
              </Repeater>
            </div>

            <div className="space-y-4 rounded-xl border bg-card p-6">
              <h2 className="font-semibold">Contact</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Phone" error={b.phone?.message}>
                  <Input type="tel" {...register('branding.phone')} />
                </FormField>
                <FormField label="Email" error={b.email?.message}>
                  <Input type="email" {...register('branding.email')} />
                </FormField>
                <FormField label="Address" error={b.address?.message} className="sm:col-span-2">
                  <Textarea rows={2} {...register('branding.address')} />
                </FormField>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border bg-card p-6">
              <h2 className="font-semibold">Public website</h2>
              <p className="text-sm text-muted-foreground">Sections without content are hidden from the website.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="About — heading" error={p.aboutTitle?.message} className="sm:col-span-2">
                  <Input {...register('publicSite.aboutTitle')} />
                </FormField>
                <FormField label="About — text" error={p.aboutText?.message} className="sm:col-span-2">
                  <Textarea rows={4} {...register('publicSite.aboutText')} />
                </FormField>
                <FormField label="Why us — heading" error={p.whyUsTitle?.message} className="sm:col-span-2">
                  <Input {...register('publicSite.whyUsTitle')} />
                </FormField>
              </div>
              <Repeater
                legend="Why us — points"
                fields={whyUs.fields}
                onAdd={() => whyUs.append({ title: '', text: '' })}
                onRemove={whyUs.remove}
                max={8}
                disabled={!canEdit}
              >
                {(i) => (
                  <>
                    <FormField label="Title" error={p.whyUs?.[i]?.title?.message}>
                      <Input {...register(`publicSite.whyUs.${i}.title`)} />
                    </FormField>
                    <FormField label="Description" error={p.whyUs?.[i]?.text?.message}>
                      <Input {...register(`publicSite.whyUs.${i}.text`)} />
                    </FormField>
                  </>
                )}
              </Repeater>
              <FormField label="Fees — note" hint="Shown in the Fees section, e.g. where parents can get fee details." error={p.feesNote?.message}>
                <Textarea rows={3} {...register('publicSite.feesNote')} />
              </FormField>
            </div>
          </fieldset>
          {canEdit && (
            <div className="flex justify-end">
              <Button type="submit" size="lg" disabled={isSubmitting || !isDirty}>
                <Save /> {isSubmitting ? 'Saving…' : 'Save settings'}
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

const TABS = [
  { key: 'branding', label: 'Branding & website' },
  { key: 'academic', label: 'Academic setup' },
  { key: 'fees', label: 'Fee policies' },
  { key: 'payments', label: 'Payments' },
  { key: 'grading', label: 'Results', superOnly: true },
  { key: 'gateway', label: 'Payment Gateway', superOnly: true },
];

export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const user = useSelector(selectUser);
  // Connecting a payment gateway is for the School Super Admin only.
  const tabs = TABS.filter((t) => !t.superOnly || user?.role === 'SCHOOL_SUPER_ADMIN');
  const tab = tabs.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'branding';
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Settings" description="School branding, public website, academic setup, fee policies and payments. Grading and integrations arrive with their modules." />
      <div role="tablist" aria-label="Settings sections" className="flex gap-1 rounded-lg bg-muted p-1 sm:w-fit">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setParams(t.key === 'branding' ? {} : { tab: t.key })}
            className={cn('rounded-md px-3 py-1.5 text-sm font-medium', tab === t.key ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'branding' ? <BrandingSettings /> : tab === 'academic' ? <AcademicSetupPanel /> : tab === 'payments' ? <PaymentSettingsPanel /> : tab === 'gateway' ? <PaymentGatewayPanel /> : tab === 'grading' ? <GradingPanel /> : <FeePoliciesPanel />}
    </section>
  );
}