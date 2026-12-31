import { lazy, Suspense } from 'react';
import { AppRoutes } from '@/App';
import { Spinner } from '@/components/ui/form';

const PlatformApp = lazy(() => import('@/platform/PlatformApp').then((m) => ({ default: m.PlatformApp })));

/** The same SPA serves schools (<slug>.<base>) and the platform console (platform.<base>). */
export function isPlatformHost(hostname = window.location.hostname) {
  return hostname.toLowerCase().startsWith('platform.');
}

export function Root({ hostname }) {
  if (isPlatformHost(hostname)) {
    return (
      <Suspense fallback={<Spinner className="min-h-screen" />}>
        <PlatformApp />
      </Suspense>
    );
  }
  return <AppRoutes />;
}
