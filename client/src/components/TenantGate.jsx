import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { RefreshCw, SearchX, ShieldAlert, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchTenantContext, selectTenant } from '@/store/tenantSlice';

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

const errorScreens = {
  TENANT_NOT_FOUND: {
    icon: SearchX,
    title: 'School not found',
    message: 'This address does not belong to any school on our platform. Please check the web address you were given.',
  },
  TENANT_SUSPENDED: {
    icon: ShieldAlert,
    title: 'School account suspended',
    message: 'Access to this school is temporarily unavailable. Please contact the school office.',
  },
  TENANT_REQUIRED: {
    icon: SearchX,
    title: 'Open your school’s address',
    message: 'Use the address provided by your school, for example https://your-school.<domain>.',
  },
  NETWORK_ERROR: {
    icon: WifiOff,
    title: 'Cannot reach the server',
    message: 'Please check your internet connection and try again.',
    retry: true,
  },
};

function TenantError({ error, onRetry }) {
  const screen = errorScreens[error?.code] ?? {
    icon: ShieldAlert,
    title: 'Something went wrong',
    message: 'We could not load your school. Please try again.',
    retry: true,
  };
  const Icon = screen.icon;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div role="alert" className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
        <Icon className="mx-auto mb-4 size-10 text-muted-foreground" aria-hidden="true" />
        <h1 className="text-lg font-semibold">{screen.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{screen.message}</p>
        {screen.retry && (
          <Button className="mt-6" onClick={onRetry}>
            <RefreshCw /> Try again
          </Button>
        )}
        {error?.requestId && <p className="mt-4 text-xs text-muted-foreground">Reference: {error.requestId}</p>}
      </div>
    </main>
  );
}

function TenantLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        Loading school…
      </div>
    </div>
  );
}

/** Loads the school's public branding once and blocks rendering until it is known. */
export function TenantGate({ children }) {
  const dispatch = useDispatch();
  const { status, branding, error } = useSelector(selectTenant);

  useEffect(() => {
    if (status === 'idle') dispatch(fetchTenantContext());
  }, [status, dispatch]);

  useEffect(() => {
    if (!branding) return;
    if (branding.name) document.title = branding.name;
    if (HEX_COLOR.test(branding.primaryColor ?? '')) {
      document.documentElement.style.setProperty('--primary', branding.primaryColor);
      document.documentElement.style.setProperty('--ring', branding.primaryColor);
    }
  }, [branding]);

  if (status === 'failed') return <TenantError error={error} onRetry={() => dispatch(fetchTenantContext())} />;
  if (status !== 'succeeded') return <TenantLoading />;
  return children;
}
