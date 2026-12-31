import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, Outlet, useLocation } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { onSessionExpired } from '@/api/client';
import { erpApi } from '@/api/erpApi';
import { fetchSession, selectAuth, sessionExpired } from '@/store/authSlice';
import { homePathFor } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/form';

/** Loads the session once and keeps the store in sync when a refresh fails. */
export function useSession() {
  const dispatch = useDispatch();
  const auth = useSelector(selectAuth);
  useEffect(() => {
    if (auth.status === 'idle') dispatch(fetchSession());
  }, [auth.status, dispatch]);
  return auth;
}

export function SessionWatcher() {
  const dispatch = useDispatch();
  useEffect(
    () =>
      onSessionExpired((prefix) => {
        if (prefix !== '/auth') return;
        dispatch(sessionExpired());
        dispatch(erpApi.util.resetApiState());
      }),
    [dispatch]
  );
  return null;
}

function SessionError({ error, onRetry }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div role="alert" className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
        <h1 className="text-lg font-semibold">Could not check your session</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error?.message ?? 'Please try again.'}</p>
        <Button className="mt-6" onClick={onRetry}>
          <RefreshCw /> Try again
        </Button>
      </div>
    </main>
  );
}

/**
 * Route guard: requires a signed-in school user, a completed password change
 * (unless `allowPendingPasswordChange`) and, optionally, one of `roles`.
 */
export function RequireAuth({ roles, allowPendingPasswordChange = false, children }) {
  const dispatch = useDispatch();
  const { status, user, error } = useSession();
  const location = useLocation();

  if (status === 'idle' || status === 'loading') return <Spinner label="Checking your session…" className="min-h-screen" />;
  if (status === 'failed') return <SessionError error={error} onRetry={() => dispatch(fetchSession())} />;
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  if (user.mustChangePassword && !allowPendingPasswordChange) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homePathFor(user.role)} replace />;
  return children ?? <Outlet />;
}

export function RoleHomeRedirect() {
  const user = useSelector((state) => state.auth.user);
  return <Navigate to={homePathFor(user?.role)} replace />;
}
