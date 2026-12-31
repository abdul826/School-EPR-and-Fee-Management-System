import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound } from 'lucide-react';
import { changePassword, logout, selectUser } from '@/store/authSlice';
import { homePathFor } from '@/lib/roles';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { Alert, FormField, PasswordInput } from '@/components/ui/form';

// Mirrors the server policy (server/src/lib/password.js); the server remains authoritative.
export const newPasswordRule = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/[0-9]/, 'Include at least one digit');

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: newPasswordRule,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a password different from the current one' });

export function ChangePasswordPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' } });

  const forced = Boolean(user?.mustChangePassword);

  const onSubmit = async ({ currentPassword, newPassword }) => {
    setServerError(null);
    try {
      const updated = await dispatch(changePassword({ currentPassword, newPassword })).unwrap();
      navigate(homePathFor(updated.role), { replace: true });
    } catch (error) {
      if (error.code === 'INVALID_CURRENT_PASSWORD') setError('currentPassword', { message: 'Current password is incorrect' });
      else if (error.code === 'VALIDATION_ERROR' && error.details?.length) {
        for (const d of error.details) setError(d.path, { message: d.message });
      } else setServerError(error.message ?? 'Could not change the password. Please try again.');
    }
  };

  return (
    <AuthShell
      title={forced ? 'Set a new password' : 'Change password'}
      subtitle={
        forced
          ? `Welcome, ${user?.fullName}. For your security, replace the password you were given before continuing.`
          : 'Choose a new password for your account.'
      }
      footer={
        <button type="button" className="underline-offset-4 hover:underline" onClick={() => dispatch(logout()).then(() => navigate('/login', { replace: true }))}>
          Sign out
        </button>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <Alert>{serverError}</Alert>}
        <FormField label="Current password" error={errors.currentPassword?.message} required>
          <PasswordInput autoComplete="current-password" {...register('currentPassword')} />
        </FormField>
        <FormField label="New password" hint="At least 10 characters, with letters and digits." error={errors.newPassword?.message} required>
          <PasswordInput autoComplete="new-password" {...register('newPassword')} />
        </FormField>
        <FormField label="Confirm new password" error={errors.confirmPassword?.message} required>
          <PasswordInput autoComplete="new-password" {...register('confirmPassword')} />
        </FormField>
        <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
          <KeyRound /> {isSubmitting ? 'Saving…' : 'Save new password'}
        </Button>
      </form>
    </AuthShell>
  );
}
