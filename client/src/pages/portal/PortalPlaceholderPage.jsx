import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router';
import { Construction, LogOut, Wallet } from 'lucide-react';
import { logout, selectUser } from '@/store/authSlice';
import { selectBranding } from '@/store/tenantSlice';
import { ROLE_LABELS } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { TeacherClassList } from './TeacherClassList';

const portals = {
  teacher: { title: 'Teacher Portal', phase: 7, text: 'Timetable, attendance, homework, marks entry and messages.' },
  parent: { title: 'Parent Portal', phase: 7, text: 'Attendance, results, homework and timetable for your children. Fees and receipts are already available above.' },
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
        {kind === 'parent' && user?.role === 'PARENT' && (
          <Link to="/portal/fees" className="mt-6 flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm hover:bg-muted/50">
            <Wallet className="size-6 text-primary" aria-hidden="true" />
            <span>
              <span className="block font-medium">Fees &amp; receipts</span>
              <span className="block text-sm text-muted-foreground">See what is due, pay online and download receipts.</span>
            </span>
          </Link>
        )}
        <div className="mt-6 flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-sm">
          <Construction className="mb-3 size-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">The full {portal.title} is planned for Phase {portal.phase}.</p>
          <p className="mt-1 text-sm text-muted-foreground">{portal.text}</p>
        </div>
        {kind === 'teacher' && <TeacherClassList />}
      </main>
    </div>
  );
}
