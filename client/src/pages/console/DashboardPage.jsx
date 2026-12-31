import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { ArrowRight, Inbox, KeyRound, Settings } from 'lucide-react';
import { useAdmissionsQuery } from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { Spinner } from '@/components/ui/form';

function firstName(fullName = '') {
  return fullName.trim().split(/\s+/)[0] ?? '';
}

/**
 * Phase 2 dashboard: only real data that exists today (admission applications).
 * Student / fee KPIs (IMG-03) are added when those modules exist — no placeholder numbers.
 */
export function DashboardPage() {
  const user = useSelector(selectUser);
  const { data, isLoading } = useAdmissionsQuery({ limit: 1 });
  const counts = data?.meta?.byStatus;
  const isSuper = user?.role === 'SCHOOL_SUPER_ADMIN';

  const actions = [
    { to: '/console/admissions', icon: Inbox, label: 'Review admission applications' },
    ...(isSuper ? [{ to: '/console/office-logins', icon: KeyRound, label: 'Manage office logins' }] : []),
    { to: '/console/settings', icon: Settings, label: isSuper ? 'Update school branding & website' : 'View school settings' },
  ];

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <div>
        <h1 id="page-title" className="text-2xl font-bold tracking-tight">
          Dashboard
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">Welcome back, {firstName(user?.fullName)} 👋</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isLoading && <Spinner className="col-span-full py-6" />}
        {counts &&
          [
            ['New applications', counts.NEW],
            ['Contacted', counts.CONTACTED],
            ['Approved', counts.APPROVED],
            ['Rejected', counts.REJECTED],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border bg-card p-5 shadow-xs">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-bold tabular-amount">{value}</p>
            </div>
          ))}
      </div>

      <div className="rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Quick actions</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {actions.map(({ to, icon: Icon, label }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex items-center gap-3 rounded-lg border p-4 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Icon className="size-5 text-primary" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-sm text-muted-foreground">
        Student, teacher and fee figures (active students, collected, outstanding) appear here once the Students (Phase 3) and Fees (Phases 4–5) modules are live.
      </p>
    </section>
  );
}
