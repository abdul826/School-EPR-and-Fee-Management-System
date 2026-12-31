import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { selectBranding } from '@/store/tenantSlice';
import { initials } from '@/lib/format';

/** Centered, school-branded card used by login and password screens. */
export function AuthShell({ title, subtitle, children, footer, brand }) {
  const tenantBranding = useSelector(selectBranding);
  // `brand` overrides the school branding (used by the platform console).
  const branding = brand ?? tenantBranding;
  const code = branding?.shortCode || initials(branding?.name, 'S');
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <Link to="/" className="mb-6 flex items-center gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        {branding?.logoUrl ? (
          <img src={branding.logoUrl} alt="" className="size-11 rounded-xl object-cover" />
        ) : (
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground" aria-hidden="true">
            {code}
          </span>
        )}
        <span className="text-lg font-bold">{branding?.name}</span>
      </Link>
      <section className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm sm:p-8" aria-labelledby="auth-title">
        <h1 id="auth-title" className="text-xl font-bold tracking-tight">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </section>
      {footer && <div className="mt-6 text-sm text-muted-foreground">{footer}</div>}
    </main>
  );
}
