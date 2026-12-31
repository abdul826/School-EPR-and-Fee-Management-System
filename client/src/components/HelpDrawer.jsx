import { CircleHelp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

/** Basic contextual help (decision Q-10): shows guidance for the current page. */
export function HelpDrawer({ page }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-full" aria-label="Help (मदद)">
          <CircleHelp className="size-4" />
          <span lang="hi">मदद</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" closeLabel="Close help">
        <SheetHeader>
          <SheetTitle>Help — {page?.label ?? 'School ERP'}</SheetTitle>
          <SheetDescription>{page?.help ?? 'Choose a menu item to see help for that page.'}</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-5 text-sm text-muted-foreground">
          <p>Detailed step-by-step guides for this page will be added as the module is delivered.</p>
          <p>For urgent help, please contact your school office administrator.</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
