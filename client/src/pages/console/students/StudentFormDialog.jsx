import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useCreateStudentMutation, useUpdateStudentMutation } from '@/api/erpApi';
import { paiseToRupeesInput, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Alert, FormField } from '@/components/ui/form';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { CATEGORIES, CATEGORY_LABELS, ClassSectionFields, MOBILE } from './shared';

const money = z.string().refine((v) => !Number.isNaN(rupeesToPaise(v)), 'Enter an amount like 1500 or 1500.50');

const baseSchema = z.object({
    firstName: z.string().trim().min(1, 'Enter the first name').max(60),
    lastName: z.string().trim().max(60),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER'], { message: 'Choose a gender' }),
    dob: z.string(),
    category: z.string(),
    subCategory: z.string().trim().max(40),
    address: z.string().max(300),
    guardianName: z.string().trim().min(1, "Enter the parent / guardian's name").max(120),
    fatherName: z.string().trim().max(120),
    motherName: z.string().trim().max(120),
    phone: z.string().trim().refine((v) => MOBILE.test(v), 'Enter a valid 10-digit mobile number'),
    email: z.union([z.literal(''), z.email('Enter a valid email address')]),
    admissionNo: z.string().trim().max(30),
    admissionDate: z.string(),
    previousDues: money,
    classId: z.string(),
    sectionId: z.string(),
    rollNo: z.string().refine((v) => !v || /^[1-9]\d{0,3}$/.test(v), 'Roll number must be 1–9999'),
    usesTransport: z.boolean(),
    modeId: z.string(),
    busId: z.string(),
    stoppageId: z.string(),
    transportFee: money,
});

const editSchema = baseSchema;
const createSchema = baseSchema.extend({
  classId: z.string().min(1, 'Choose a class'),
  sectionId: z.string().min(1, 'Choose a section'),
});

function toForm(student, defaults) {
  const s = student ?? {};
  return {
    firstName: s.firstName ?? '',
    lastName: s.lastName ?? '',
    gender: s.gender ?? '',
    dob: s.dob ?? '',
    category: s.category ?? '',
    subCategory: s.subCategory ?? '',
    address: s.address ?? '',
    guardianName: s.guardian?.name ?? '',
    fatherName: s.guardian?.fatherName ?? '',
    motherName: s.guardian?.motherName ?? '',
    phone: s.guardian?.phone ?? '',
    email: s.guardian?.email ?? '',
    admissionNo: s.admissionNo ?? '',
    admissionDate: s.admissionDate ?? '',
    previousDues: paiseToRupeesInput(s.previousDuesPaise || undefined),
    classId: student ? '' : defaults.classId ?? '',
    sectionId: student ? '' : defaults.sectionId ?? '',
    rollNo: '',
    usesTransport: Boolean(s.transport?.uses),
    modeId: s.transport?.modeId ?? '',
    busId: s.transport?.busId ?? '',
    stoppageId: s.transport?.stoppageId ?? '',
    transportFee: paiseToRupeesInput(s.transport?.monthlyFeePaise ?? undefined),
  };
}

function toPayload(v, editing) {
  const transport = v.usesTransport
    ? {
        uses: true,
        modeId: v.modeId || null,
        busId: v.busId || null,
        stoppageId: v.stoppageId || null,
        ...(v.transportFee ? { monthlyFeePaise: rupeesToPaise(v.transportFee) } : {}),
      }
    : { uses: false };
  const body = {
    firstName: v.firstName,
    lastName: v.lastName,
    gender: v.gender,
    dob: v.dob,
    category: v.category,
    subCategory: v.subCategory,
    address: v.address,
    guardian: { name: v.guardianName, fatherName: v.fatherName, motherName: v.motherName, phone: v.phone, email: v.email },
    previousDuesPaise: rupeesToPaise(v.previousDues) ?? 0,
    transport,
  };
  if (v.admissionDate) body.admissionDate = v.admissionDate;
  if (editing) {
    body.admissionNo = v.admissionNo;
    return body;
  }
  if (v.admissionNo) body.admissionNo = v.admissionNo;
  return { ...body, classId: v.classId, sectionId: v.sectionId, ...(v.rollNo ? { rollNo: Number(v.rollNo) } : {}) };
}

/** Add / edit student (FR-006, FR-010). Class & section are chosen only when adding; moves happen in the drawer. */
export function StudentFormDialog({ student, masters, defaults = {}, onClose, onSaved }) {
  const editing = Boolean(student);
  const [create] = useCreateStudentMutation();
  const [update] = useUpdateStudentMutation();
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(editing ? editSchema : createSchema), defaultValues: toForm(student, defaults) });

  const usesTransport = watch('usesTransport');
  const classId = watch('classId');
  const sectionId = watch('sectionId');

  const onSubmit = async (values) => {
    setServerError(null);
    try {
      const saved = editing ? await update({ id: student.id, ...toPayload(values, true) }).unwrap() : await create(toPayload(values, false)).unwrap();
      onSaved?.(saved);
      onClose();
    } catch (err) {
      const map = { 'guardian.name': 'guardianName', 'guardian.phone': 'phone', 'guardian.email': 'email', previousDuesPaise: 'previousDues', 'transport.monthlyFeePaise': 'transportFee', 'transport.busId': 'busId', 'transport.stoppageId': 'stoppageId', 'transport.modeId': 'modeId' };
      if (err.code === 'VALIDATION_ERROR') for (const d of err.details ?? []) setError(map[d.path] ?? d.path, { message: d.message });
      setServerError(err.code === 'VALIDATION_ERROR' ? 'Please correct the highlighted fields.' : err.message);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogTitle>{editing ? `Edit ${student.fullName}` : 'Add student'}</DialogTitle>
        <DialogDescription>{editing ? 'Class and section changes are made from the student details.' : 'The admission number is generated automatically when left empty.'}</DialogDescription>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
          {serverError && <Alert>{serverError}</Alert>}
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Student</legend>
            <FormField label="First name" error={errors.firstName?.message} required>
              <Input {...register('firstName')} />
            </FormField>
            <FormField label="Last name" error={errors.lastName?.message}>
              <Input {...register('lastName')} />
            </FormField>
            <FormField label="Gender" error={errors.gender?.message} required>
              <Select {...register('gender')}>
                <option value="">Choose</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </Select>
            </FormField>
            <FormField label="Date of birth" error={errors.dob?.message}>
              <Input type="date" {...register('dob')} />
            </FormField>
            <FormField label="Category" error={errors.category?.message}>
              <Select {...register('category')}>
                <option value="">—</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Sub-category" error={errors.subCategory?.message}>
              <Input {...register('subCategory')} />
            </FormField>
            <FormField label="Admission number" error={errors.admissionNo?.message} required={editing}>
              <Input {...register('admissionNo')} placeholder={editing ? '' : 'Auto'} />
            </FormField>
            <FormField label="Admission date" hint={editing ? undefined : 'Today when empty'} error={errors.admissionDate?.message}>
              <Input type="date" {...register('admissionDate')} />
            </FormField>
            <FormField label="Previous session dues (₹)" error={errors.previousDues?.message}>
              <Input inputMode="decimal" {...register('previousDues')} />
            </FormField>
            {!editing && (
              <>
                <ClassSectionFields
                  classes={masters.classes}
                  classId={classId}
                  sectionId={sectionId}
                  errors={{ classId: errors.classId?.message, sectionId: errors.sectionId?.message }}
                  onChange={(v) => {
                    setValue('classId', v.classId);
                    setValue('sectionId', v.sectionId);
                  }}
                />
                <FormField label="Roll number" error={errors.rollNo?.message}>
                  <Input inputMode="numeric" {...register('rollNo')} />
                </FormField>
              </>
            )}
            <FormField label="Address" error={errors.address?.message} className="sm:col-span-3">
              <Textarea rows={2} {...register('address')} />
            </FormField>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Parent / guardian</legend>
            <FormField label="Guardian name" error={errors.guardianName?.message} required>
              <Input {...register('guardianName')} />
            </FormField>
            <FormField label="Mobile number" hint="Used for the parent login." error={errors.phone?.message} required>
              <Input type="tel" {...register('phone')} />
            </FormField>
            <FormField label="Email" error={errors.email?.message}>
              <Input type="email" {...register('email')} />
            </FormField>
            <FormField label="Father's name" error={errors.fatherName?.message}>
              <Input {...register('fatherName')} />
            </FormField>
            <FormField label="Mother's name" error={errors.motherName?.message}>
              <Input {...register('motherName')} />
            </FormField>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold">Transport</legend>
            <label className="flex items-center gap-2 text-sm sm:col-span-4">
              <input type="checkbox" {...register('usesTransport')} /> Uses school transport
            </label>
            {usesTransport && (
              <>
                <FormField label="Mode" error={errors.modeId?.message}>
                  <Select {...register('modeId')}>
                    <option value="">—</option>
                    {masters.modes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Bus" error={errors.busId?.message}>
                  <Select {...register('busId')}>
                    <option value="">—</option>
                    {masters.buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.busNumber}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Stoppage" error={errors.stoppageId?.message}>
                  <Select {...register('stoppageId')}>
                    <option value="">—</option>
                    {masters.stoppages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Monthly fee (₹)" hint="Stoppage default when empty." error={errors.transportFee?.message}>
                  <Input inputMode="decimal" {...register('transportFee')} />
                </FormField>
              </>
            )}
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : editing ? 'Save changes' : 'Add student'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
