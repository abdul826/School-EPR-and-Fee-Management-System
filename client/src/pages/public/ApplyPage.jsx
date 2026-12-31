import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, Send } from 'lucide-react';
import { usePublicSchoolInfoQuery, useSubmitAdmissionMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { PublicLayout } from './PublicLayout';

const today = () => new Date().toISOString().slice(0, 10);

// Mirrors server validation (server/src/modules/admissions/admissions.service.js).
const schema = z.object({
  studentName: z.string().trim().min(2, "Enter the student's full name").max(120),
  dateOfBirth: z
    .string()
    .optional()
    .refine((v) => !v || v < today(), 'Date of birth must be in the past'),
  gender: z.enum(['', 'MALE', 'FEMALE', 'OTHER']).optional(),
  classApplied: z.string().trim().min(1, 'Enter the class you are applying for').max(40),
  parentName: z.string().trim().min(2, "Enter the parent's / guardian's name").max(120),
  phone: z
    .string()
    .trim()
    .refine((v) => /^(\+?91[\s-]?)?0?[6-9]\d{4}[\s-]?\d{5}$/.test(v), 'Enter a valid 10-digit mobile number'),
  email: z.union([z.literal(''), z.email('Enter a valid email address')]).optional(),
  address: z.string().max(300).optional(),
  previousSchool: z.string().max(150).optional(),
  message: z.string().max(1000).optional(),
  website: z.string().optional(),
});

const defaults = {
  studentName: '',
  dateOfBirth: '',
  gender: '',
  classApplied: '',
  parentName: '',
  phone: '',
  email: '',
  address: '',
  previousSchool: '',
  message: '',
  website: '',
};

function submitErrorMessage(error) {
  if (error?.code === 'ADMISSIONS_CLOSED') return 'Admissions are currently closed. Please contact the school office.';
  if (error?.code === 'RATE_LIMITED') return 'Too many applications were sent from this connection. Please try again later.';
  if (error?.code === 'VALIDATION_ERROR') return 'Please correct the highlighted fields.';
  return error?.message ?? 'Could not submit the application. Please try again.';
}

/** "Apply for Admission" (FR-002). `/register` also lands here (decision Q-01). */
export function ApplyPage() {
  const { data: info, isLoading } = usePublicSchoolInfoQuery();
  const [submitAdmission] = useSubmitAdmissionMutation();
  const [result, setResult] = useState(null);
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: defaults });

  const onSubmit = async (values) => {
    setServerError(null);
    try {
      const data = await submitAdmission(values).unwrap();
      setResult(data);
      reset(defaults);
    } catch (error) {
      if (error.code === 'VALIDATION_ERROR') for (const d of error.details ?? []) setError(d.path, { message: d.message });
      setServerError(submitErrorMessage(error));
    }
  };

  const open = info?.branding?.admissionsOpen;

  return (
    <PublicLayout>
      <section className="mx-auto max-w-2xl px-4 py-10 sm:px-6" aria-labelledby="apply-title">
        <h1 id="apply-title" className="text-3xl font-bold tracking-tight">
          Apply for Admission
        </h1>
        <p className="mt-2 text-muted-foreground">
          Send your details to {info?.branding?.name ?? 'the school'}. The admissions office will contact you.
        </p>

        {isLoading && <Spinner className="py-10" />}

        {!isLoading && !open && (
          <Alert tone="warning" className="mt-6">
            Admissions are currently closed. Please contact the school office for more information.
          </Alert>
        )}

        {result && (
          <div className="mt-6 rounded-xl border border-success/30 bg-success-soft p-5" role="status">
            <p className="flex items-center gap-2 font-semibold text-success">
              <CheckCircle2 className="size-5" aria-hidden="true" /> Application submitted
            </p>
            {result.applicationNo && (
              <p className="mt-2 text-sm">
                Your application number is <strong className="tabular-amount">{result.applicationNo}</strong>. Please keep it for reference.
              </p>
            )}
            <Button variant="link" className="mt-2 h-auto p-0" onClick={() => setResult(null)}>
              Submit another application
            </Button>
          </div>
        )}

        {!isLoading && open && !result && (
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-5 rounded-xl border bg-card p-6 shadow-sm">
            {serverError && <Alert>{serverError}</Alert>}
            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Student</legend>
              <FormField label="Student's full name" error={errors.studentName?.message} required className="sm:col-span-2">
                <Input autoComplete="off" {...register('studentName')} />
              </FormField>
              <FormField label="Class applying for" hint="For example: Nursery, Class 1" error={errors.classApplied?.message} required>
                <Input {...register('classApplied')} />
              </FormField>
              <FormField label="Date of birth" error={errors.dateOfBirth?.message}>
                <Input type="date" max={today()} {...register('dateOfBirth')} />
              </FormField>
              <FormField label="Gender" error={errors.gender?.message}>
                <Select {...register('gender')}>
                  <option value="">Prefer not to say</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </Select>
              </FormField>
              <FormField label="Previous school" error={errors.previousSchool?.message}>
                <Input {...register('previousSchool')} />
              </FormField>
            </fieldset>

            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Parent / guardian</legend>
              <FormField label="Parent / guardian name" error={errors.parentName?.message} required className="sm:col-span-2">
                <Input autoComplete="name" {...register('parentName')} />
              </FormField>
              <FormField label="Mobile number" error={errors.phone?.message} required>
                <Input type="tel" inputMode="tel" autoComplete="tel" {...register('phone')} />
              </FormField>
              <FormField label="Email" error={errors.email?.message}>
                <Input type="email" autoComplete="email" {...register('email')} />
              </FormField>
              <FormField label="Address" error={errors.address?.message} className="sm:col-span-2">
                <Textarea rows={2} autoComplete="street-address" {...register('address')} />
              </FormField>
              <FormField label="Message for the school" error={errors.message?.message} className="sm:col-span-2">
                <Textarea rows={3} {...register('message')} />
              </FormField>
            </fieldset>

            {/* Honeypot: hidden from people and assistive technology. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label>
                Website
                <input tabIndex={-1} autoComplete="off" {...register('website')} />
              </label>
            </div>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Link to="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
                ← Back to home
              </Link>
              <Button type="submit" size="lg" disabled={isSubmitting}>
                <Send /> {isSubmitting ? 'Submitting…' : 'Submit application'}
              </Button>
            </div>
          </form>
        )}
      </section>
    </PublicLayout>
  );
}
