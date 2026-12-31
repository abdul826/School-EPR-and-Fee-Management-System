import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react';
import { usePublicSchoolInfoQuery } from '@/api/erpApi';
import { selectBranding } from '@/store/tenantSlice';
import { useSession } from '@/components/auth/RequireAuth';
import { Button } from '@/components/ui/button';
import { Alert, Spinner } from '@/components/ui/form';
import { PublicLayout, SchoolMonogram } from './PublicLayout';

function formatPhone(phone) {
  return phone?.startsWith('+91') ? `+91 ${phone.slice(3, 8)} ${phone.slice(8)}` : phone;
}

/** Sections are rendered only when the school has configured their content (nothing is invented). */
function buildSections(branding, site) {
  const sections = [];
  if (site?.aboutText || branding?.leadership?.length) sections.push({ id: 'about', label: 'About' });
  if (site?.whyUs?.length) sections.push({ id: 'why-us', label: 'Why us' });
  if (site?.feesNote) sections.push({ id: 'fees', label: 'Fees' });
  if (branding?.address || branding?.phone || branding?.email) sections.push({ id: 'contact', label: 'Contact' });
  return sections;
}

export function PublicHomePage() {
  useSession();
  const contextBranding = useSelector(selectBranding);
  const { data, isLoading, isError } = usePublicSchoolInfoQuery();
  const branding = data?.branding ?? contextBranding;
  const site = data?.publicSite;
  const sections = buildSections(branding, site);
  const has = (id) => sections.some((s) => s.id === id);

  return (
    <PublicLayout sections={sections}>
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20">
        <div>
          {branding?.admissionsOpen && (
            <span className="inline-flex items-center rounded-full bg-[#fde7d9] px-3 py-1 text-xs font-medium text-[#9a3412]">Admissions open</span>
          )}
          <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
            Welcome to <span className="text-primary">{branding?.name}</span>
          </h1>
          {branding?.tagline && <p className="mt-4 text-lg text-muted-foreground">{branding.tagline}</p>}
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/login">
                Parent &amp; Staff Login <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/apply">Apply for Admission</Link>
            </Button>
          </div>
          {branding?.highlights?.length > 0 && (
            <ul className="mt-8 grid grid-cols-2 gap-3 sm:max-w-md" aria-label="School highlights">
              {branding.highlights.map((h) => (
                <li key={h} className="rounded-lg border bg-card px-3 py-2 text-sm font-medium">
                  {h}
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside className="self-start rounded-2xl border bg-card p-6 shadow-md" aria-label="School profile">
          <div className="flex items-center gap-4">
            <SchoolMonogram branding={branding} className="size-14 text-lg" />
            <div>
              <p className="text-lg font-bold">{branding?.name}</p>
              {branding?.tagline && <p className="text-sm text-muted-foreground">{branding.tagline}</p>}
            </div>
          </div>
          {branding?.leadership?.length > 0 && (
            <dl className="mt-6 space-y-3">
              {branding.leadership.map((l) => (
                <div key={`${l.role}-${l.name}`} className="rounded-lg bg-accent px-4 py-3">
                  <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{l.role}</dt>
                  <dd className="font-medium">{l.name}</dd>
                </div>
              ))}
            </dl>
          )}
        </aside>
      </section>

      {isLoading && <Spinner label="Loading school information…" className="py-8" />}
      {isError && (
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Alert tone="warning">Some school information could not be loaded. Please refresh the page.</Alert>
        </div>
      )}

      {has('about') && (
        <section id="about" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6" aria-labelledby="about-title">
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">About us</p>
          <h2 id="about-title" className="mt-2 text-3xl font-bold tracking-tight">
            {site?.aboutTitle || `About ${branding?.name}`}
          </h2>
          {site?.aboutText && <p className="mt-4 max-w-3xl whitespace-pre-line text-muted-foreground">{site.aboutText}</p>}
          {branding?.leadership?.length > 0 && (
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {branding.leadership.map((l) => (
                <article key={`${l.role}-${l.name}`} className="flex gap-4 rounded-xl border bg-card p-5">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-bold text-primary-foreground" aria-hidden="true">
                    {l.name.replace(/^(Mr|Mrs|Ms|Dr)\.?\s+/i, '').charAt(0)}
                  </span>
                  <div>
                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{l.role}</p>
                    <h3 className="font-semibold">{l.name}</h3>
                    {l.bio && <p className="mt-1 text-sm text-muted-foreground">{l.bio}</p>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {has('why-us') && (
        <section id="why-us" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6" aria-labelledby="why-title">
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">Why {branding?.name}</p>
          <h2 id="why-title" className="mt-2 text-3xl font-bold tracking-tight">
            {site.whyUsTitle || 'Why choose us'}
          </h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {site.whyUs.map((w) => (
              <article key={w.title} className="rounded-xl border bg-card p-5">
                <h3 className="font-semibold">{w.title}</h3>
                {w.text && <p className="mt-1 text-sm text-muted-foreground">{w.text}</p>}
              </article>
            ))}
          </div>
        </section>
      )}

      {has('fees') && (
        <section id="fees" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6" aria-labelledby="fees-title">
          <h2 id="fees-title" className="text-3xl font-bold tracking-tight">
            Fees
          </h2>
          <p className="mt-4 max-w-3xl whitespace-pre-line text-muted-foreground">{site.feesNote}</p>
        </section>
      )}

      {has('contact') && (
        <section id="contact" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6" aria-labelledby="contact-title">
          <h2 id="contact-title" className="text-3xl font-bold tracking-tight">
            Contact
          </h2>
          <ul className="mt-6 space-y-3 text-sm">
            {branding.address && (
              <li className="flex items-start gap-3">
                <MapPin className="mt-0.5 size-4 text-primary" aria-hidden="true" /> <span>{branding.address}</span>
              </li>
            )}
            {branding.phone && (
              <li className="flex items-center gap-3">
                <Phone className="size-4 text-primary" aria-hidden="true" /> <a href={`tel:${branding.phone}`}>{formatPhone(branding.phone)}</a>
              </li>
            )}
            {branding.email && (
              <li className="flex items-center gap-3">
                <Mail className="size-4 text-primary" aria-hidden="true" /> <a href={`mailto:${branding.email}`}>{branding.email}</a>
              </li>
            )}
          </ul>
        </section>
      )}
    </PublicLayout>
  );
}
