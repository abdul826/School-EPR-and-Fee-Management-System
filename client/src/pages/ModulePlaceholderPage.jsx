import { useLocation } from 'react-router';
import { Construction } from 'lucide-react';
import { findNavItem } from '@/config/navigation';

/** Honest placeholder for modules that are planned but not yet built. */
export function ModulePlaceholderPage() {
  const page = findNavItem(useLocation().pathname);
  if (!page) return null;
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title" className="text-2xl font-bold tracking-tight">
        {page.label}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">{page.help}</p>
      <div className="mt-8 flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-sm">
        <Construction className="mb-3 size-8 text-muted-foreground" aria-hidden="true" />
        <p className="font-medium">This module is planned for Phase {page.phase}.</p>
        <p className="mt-1 text-sm text-muted-foreground">No data is shown until the module is implemented and tested.</p>
      </div>
    </section>
  );
}
