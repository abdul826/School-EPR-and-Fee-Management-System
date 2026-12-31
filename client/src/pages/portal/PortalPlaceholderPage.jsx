import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { Construction, LogOut } from 'lucide-react';
import { logout, selectUser } from '@/store/authSlice';
import { selectBranding } from '@/store/tenantSlice';
import { ROLE_LABELS } from '@/lib/roles';
import { Button } from '@/components/ui/button';

const portals = {
  teacher: { title: 'Teacher Portal', phase: 7, text: 'Timetable, attendance, homework, marks entry and messages.' },
  parent: { title: 'Parent Portal', phase: 7, text: 'Fees and receipts, attendance, results, homework and timetable for your children.' },
};

/** Honest placeholder for the Teacher / Parent portals until Phase 7 delivers them. */
export function PortalPlaceholderPage({ kind }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const branding = useSelector(selectBranding);
  const portal = portals[kind];

  return (
    <div className="min-h-screen">
      <header className="flex h-16 items-center gap-3 border-b bg-card px-4 sm:px-6">
        <p className="truncate font-semibold">{branding?.name}</p>
        <div className="ml-auto flex items-center gap-3">
          <div className="text-right">
            <p className="text-sm font-medium">{user?.fullName}</p>
            <p className="text-xs text-muted-foreground">{ROLE_LABELS[user?.role]}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => dispatch(logout()).then(() => navigate('/login', { replace: true }))}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-2xl p-4 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">{portal.title}</h1>
        <div className="mt-6 flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-sm">
          <Construction className="mb-3 size-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">The {portal.title} is planned for Phase {portal.phase}.</p>
          <p className="mt-1 text-sm text-muted-foreground">{portal.text}</p>
          <p className="mt-1 text-sm text-muted-foreground">Your login works; no data is shown until the portal is implemented and tested.</p>
        </div>
      </main>
    </div>
  );
}
