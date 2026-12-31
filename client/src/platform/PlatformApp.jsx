import { lazy, Suspense, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { History, KeyRound, LogIn, LogOut, School } from 'lucide-react';
import { onSessionExpired } from '@/api/client';
import { erpApi } from '@/api/erpApi';
import { AuthShell } from '@/components/auth/AuthShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, PasswordInput, Spinner } from '@/components/ui/form';
import { newPasswordRule } from '@/pages/auth/ChangePasswordPage';
import { loginErrorMessage } from '@/pages/auth/LoginPage';
import { safeRedirectPath } from '@/lib/roles';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  fetchPlatformSession,
  platformChangePassword,
  platformLogin,
  platformLogout,
  platformSessionExpired,
  selectPlatformAuth,
} from './platformAuthSlice';

const SchoolsPage = lazy(() => import('./SchoolsPage').then((m) => ({ default: m.SchoolsPage })));
const PlatformAuditPage = lazy(() => import('./PlatformAuditPage').then((m) => ({ default: m.PlatformAuditPage })));

/** Neutral SaaS branding: the platform console never shows a school's brand. */
export const PLATFORM_BRAND = { name: 'School ERP Platform', shortCode: 'ERP', primaryColor: '#2563EB' };

function usePlatformSession() {
  const dispatch = useDispatch();
  const auth = useSelector(selectPlatformAuth);
  useEffect(() => {
    if (auth.status === 'idle') dispatch(fetchPlatformSession());
  }, [auth.status, dispatch]);
  return auth;
}

function PlatformSessionWatcher() {
  const dispatch = useDispatch();
  useEffect(
    () =>
      onSessionExpired((prefix) => {
        if (prefix !== '/platform/auth') return;
        dispatch(platformSessionExpired());
        dispatch(erpApi.util.resetApiState());
      }),
    [dispatch]
  );
  return null;
}

function RequirePlatformAdmin({ allowPendingPasswordChange = false, children }) {
  const { status, admin } = usePlatformSession();
  const location = useLocation();
  if (status === 'idle' || status === 'loading') return <Spinner label="Checking your session…" className="min-h-screen" />;
  if (!admin) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin.mustChangePassword && !allowPendingPasswordChange) return <Navigate to="/change-password" replace />;
  return children;
}

const loginSchema = z.object({
  email: z.string().trim().min(1, 'Enter your email'),
  password: z.string().min(1, 'Enter your password'),
});

function PlatformLoginPage() {
  const dispatch = useDispatch();
  const location = useLocation();
  const { status, admin } = usePlatformSession();
  const [serverError, setServerError] = useState(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  if (status === 'idle' || status === 'loading') return <Spinner label="Checking your session…" className="min-h-screen" />;
  if (admin) {
    const from = safeRedirectPath(location.state?.from);
    return <Navigate to={admin.mustChangePassword ? '/change-password' : from ?? '/schools'} replace />;
  }

  const onSubmit = async (values) => {
    setServerError(null);
    try {
      await dispatch(platformLogin(values)).unwrap();
    } catch (error) {
      setServerError(loginErrorMessage(error).replace('email/mobile number', 'email'));
    }
  };

  return (
    <AuthShell brand={PLATFORM_BRAND} title="Platform sign in" subtitle="For SaaS operators only. School staff sign in on their school's address.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <Alert>{serverError}</Alert>}
        <FormField label="Email" error={errors.email?.message} required>
          <Input type="email" autoComplete="username" autoFocus {...register('email')} />
        </FormField>
        <FormField label="Password" error={errors.password?.message} required>
          <PasswordInput autoComplete="current-password" {...register('password')} />
        </FormField>
        <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
          <LogIn /> {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthShell>
  );
}

const changeSchema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: newPasswordRule, confirmPassword: z.string() })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

function PlatformChangePasswordPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { admin } = useSelector(selectPlatformAuth);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(changeSchema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' } });

  const onSubmit = async ({ currentPassword, newPassword }) => {
    try {
      await dispatch(platformChangePassword({ currentPassword, newPassword })).unwrap();
      navigate('/schools', { replace: true });
    } catch (error) {
      if (error.code === 'INVALID_CURRENT_PASSWORD') setError('currentPassword', { message: 'Current password is incorrect' });
      else for (const d of error.details ?? [{ path: 'newPassword', message: error.message }]) setError(d.path, { message: d.message });
    }
  };

  return (
    <AuthShell brand={PLATFORM_BRAND} title={admin?.mustChangePassword ? 'Set a new password' : 'Change password'}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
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
          <KeyRound /> Save new password
        </Button>
      </form>
    </AuthShell>
  );
}

function PlatformLayout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { admin } = useSelector(selectPlatformAuth);
  const links = [
    { to: '/schools', label: 'Schools', icon: School },
    { to: '/audit-log', label: 'Audit log', icon: History },
  ];
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b bg-sidebar text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-white/10 text-xs font-bold" aria-hidden="true">
              {PLATFORM_BRAND.shortCode}
            </span>
            <span className="hidden font-semibold sm:inline">{PLATFORM_BRAND.name}</span>
          </div>
          <nav aria-label="Platform menu" className="flex gap-1">
            {links.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', isActive ? 'bg-primary text-white' : 'text-sidebar-foreground hover:bg-white/5 hover:text-white')
                }
              >
                <Icon className="size-4" aria-hidden="true" /> {label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium">{admin?.fullName}</p>
              <p className="text-xs text-sidebar-foreground">Platform Admin</p>
            </div>
            <span className="flex size-9 items-center justify-center rounded-full bg-primary text-xs font-semibold" aria-hidden="true">
              {initials(admin?.fullName, 'A')}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="text-white hover:bg-white/10 hover:text-white"
              aria-label="Sign out"
              onClick={() => dispatch(platformLogout()).then(() => navigate('/login', { replace: true }))}
            >
              <LogOut />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">
        <Suspense fallback={<Spinner className="py-12" />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

/** Platform Super Admin console, rendered when the SPA is opened on platform.<base>. */
export function PlatformApp() {
  useEffect(() => {
    document.title = PLATFORM_BRAND.name;
  }, []);
  return (
    <>
      <PlatformSessionWatcher />
      <Routes>
        <Route path="/login" element={<PlatformLoginPage />} />
        <Route
          path="/change-password"
          element={
            <RequirePlatformAdmin allowPendingPasswordChange>
              <PlatformChangePasswordPage />
            </RequirePlatformAdmin>
          }
        />
        <Route
          element={
            <RequirePlatformAdmin>
              <PlatformLayout />
            </RequirePlatformAdmin>
          }
        >
          <Route path="/schools" element={<SchoolsPage />} />
          <Route path="/audit-log" element={<PlatformAuditPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/schools" replace />} />
      </Routes>
    </>
  );
}
