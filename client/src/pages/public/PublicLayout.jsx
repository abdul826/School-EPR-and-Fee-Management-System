import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { selectBranding } from '@/store/tenantSlice';
import { selectUser } from '@/store/authSlice';
import { homePathFor } from '@/lib/roles';
import { initials } from '@/lib/format';
import { Button } from '@/components/ui/button';

export function SchoolMonogram({ branding, className = 'size-10 text-sm' }) {
  if (branding?.logoUrl) return <img src={branding.logoUrl} alt="" className={`${className} rounded-xl object-cover`} />;
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-xl bg-primary font-bold text-primary-foreground ${className}`} aria-hidden="true">
      {branding?.shortCode || initials(branding?.name, 'S')}
    </span>
  );
}

/**
 * Public navbar (IMG-01): monogram + name, section links, Apply for Admission,
 * Register (→ Apply, decision Q-01) and Login. Section links only appear when
 * the school has published that section.
 */
export function PublicLayout({ sections = [], children }) {
  const branding = useSelector(selectBranding);
  const user = useSelector(selectUser);

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            <SchoolMonogram branding={branding} />
            <span className="min-w-0">
              <span className="block truncate font-bold">{branding?.name}</span>
              {branding?.tagline && <span className="hidden truncate text-xs text-muted-foreground sm:block">{branding.tagline}</span>}
            </span>
          </Link>
          {sections.length > 0 && (
            <nav aria-label="Sections" className="mx-auto hidden items-center gap-6 text-sm text-muted-foreground lg:flex">
              {sections.map((s) => (
                <a key={s.id} href={`/#${s.id}`} className="hover:text-foreground">
                  {s.label}
                </a>
              ))}
            </nav>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
              <Link to="/apply">Apply for Admission</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden md:inline-flex">
              <Link to="/register">Register</Link>
            </Button>
            {user ? (
              <Button asChild size="sm">
                <Link to={homePathFor(user.role)}>Go to dashboard</Link>
              </Button>
            ) : (
              <Button asChild size="sm">
                <Link to="/login">Login</Link>
              </Button>
            )}
          </div>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="mt-16 border-t">
        <div className="mx-auto max-w-6xl px-4 py-6 text-xs text-muted-foreground sm:px-6">
          © {new Date().getFullYear()} {branding?.name}
        </div>
      </footer>
    </div>
  );
}
