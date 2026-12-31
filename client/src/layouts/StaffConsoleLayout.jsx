import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { LogOut, Menu } from 'lucide-react';
import { navigationFor, findNavItem } from '@/config/navigation';
import { selectBranding } from '@/store/tenantSlice';
import { logout, selectUser } from '@/store/authSlice';
import { ROLE_LABELS } from '@/lib/roles';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { HelpDrawer } from '@/components/HelpDrawer';

function SchoolMark({ branding }) {
  const code = branding?.shortCode || initials(branding?.name, 'S');
  return (
    <div className="flex items-center gap-3">
      {branding?.logoUrl ? (
        <img src={branding.logoUrl} alt="" className="size-9 rounded-lg object-cover" />
      ) : (
        <span className="flex size-9 items-center justify-center rounded-lg bg-white/10 text-sm font-bold text-white" aria-hidden="true">
          {code}
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-white">{branding?.name}</p>
        <p className="text-xs text-sidebar-foreground">Staff Console</p>
      </div>
    </div>
  );
}

function SidebarNav({ items, onNavigate }) {
  return (
    <nav aria-label="Main menu" className="flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:#3a3f47_transparent] [scrollbar-width:thin]">
      <p className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-sidebar-foreground/70 uppercase">Menu</p>
      <ul className="space-y-1">
        {items.map(({ key, label, path, icon: Icon }) => (
          <li key={key}>
            <NavLink
              to={`/console/${path}`}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none',
                  isActive ? 'bg-primary font-medium text-white' : 'text-sidebar-foreground hover:bg-white/5 hover:text-white'
                )
              }
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SidebarBody({ branding, items, onNavigate }) {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="border-b border-sidebar-border px-4 py-4">
        <SchoolMark branding={branding} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col pt-4">
        <SidebarNav items={items} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

function UserMenu({ user }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right sm:block">
        <p className="text-sm font-medium">{user.fullName}</p>
        <p className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</p>
      </div>
      <span className="flex size-9 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" aria-hidden="true">
        {initials(user.fullName, 'U')}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Sign out"
        title="Sign out"
        onClick={() => dispatch(logout()).then(() => navigate('/login', { replace: true }))}
      >
        <LogOut />
      </Button>
    </div>
  );
}

export function StaffConsoleLayout() {
  const branding = useSelector(selectBranding);
  const user = useSelector(selectUser);
  const location = useLocation();
  const page = findNavItem(location.pathname);
  const items = navigationFor(user?.role);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 lg:block">
        <SidebarBody branding={branding} items={items} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-card px-4 sm:px-6">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 border-none p-0" closeLabel="Close menu" closeClassName="text-white">
              <SheetTitle className="sr-only">Main menu</SheetTitle>
              <SheetDescription className="sr-only">Navigate between Staff Console pages</SheetDescription>
              <SidebarBody branding={branding} items={items} />
            </SheetContent>
          </Sheet>
          <p className="truncate text-sm font-medium text-muted-foreground lg:hidden">{branding?.name}</p>

          <div className="ml-auto flex items-center gap-3">
            <HelpDrawer page={page} />
            {user && <UserMenu user={user} />}
          </div>
        </header>

        <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
