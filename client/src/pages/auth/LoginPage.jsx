import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, Navigate, useLocation } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { LogIn } from 'lucide-react';
import { login } from '@/store/authSlice';
import { homePathFor, safeRedirectPath } from '@/lib/roles';
import { AuthShell } from '@/components/auth/AuthShell';
import { useSession } from '@/components/auth/RequireAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, PasswordInput, Spinner } from '@/components/ui/form';

const schema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or mobile number'),
  password: z.string().min(1, 'Enter your password'),
});

export function loginErrorMessage(error) {
  switch (error?.code) {
    case 'INVALID_CREDENTIALS':
      return 'The email/mobile number or password is incorrect. After several failed attempts the account is locked for a short time.';
    case 'RATE_LIMITED': {
      const minutes = Math.ceil((error.details?.retryAfterSeconds ?? 60) / 60);
      return `Too many attempts. Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    }
    case 'VALIDATION_ERROR':
      return 'Please check the details you entered.';
    case 'CSRF_INVALID':
      return 'Your page expired. Please reload and try again.';
    default:
      return error?.message ?? 'Login failed. Please try again.';
  }
}

export function LoginPage() {
  const dispatch = useDispatch();
  const location = useLocation();
  const { status, user } = useSession();
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { identifier: '', password: '' } });

  if (status === 'idle' || status === 'loading') return <Spinner label="Checking your session…" className="min-h-screen" />;
  if (user) {
    // Single redirect point for both "already signed in" and "just signed in".
    const from = safeRedirectPath(location.state?.from);
    return <Navigate to={user.mustChangePassword ? '/change-password' : from ?? homePathFor(user.role)} replace />;
  }

  const onSubmit = async (values) => {
    setServerError(null);
    try {
      await dispatch(login(values)).unwrap();
    } catch (error) {
      setServerError(loginErrorMessage(error));
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle="Staff use their email. Teachers and parents use their mobile number."
      footer={
        <Link to="/" className="underline-offset-4 hover:underline">
          ← Back to school website
        </Link>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <Alert>{serverError}</Alert>}
        <FormField label="Email or mobile number" error={errors.identifier?.message} required>
          <Input autoComplete="username" autoFocus {...register('identifier')} />
        </FormField>
        <FormField label="Password" error={errors.password?.message} required>
          <PasswordInput autoComplete="current-password" {...register('password')} />
        </FormField>
        <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
          <LogIn /> {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-center text-xs text-muted-foreground">Forgot your password? Please contact the school office.</p>
      </form>
    </AuthShell>
  );
}
