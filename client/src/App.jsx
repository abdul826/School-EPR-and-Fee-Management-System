import { Navigate, Route, Routes } from 'react-router';
import { TenantGate } from '@/components/TenantGate';
import { RequireAuth, RoleHomeRedirect, SessionWatcher } from '@/components/auth/RequireAuth';
import { StaffConsoleLayout } from '@/layouts/StaffConsoleLayout';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { ChangePasswordPage } from '@/pages/auth/ChangePasswordPage';
import { PortalPlaceholderPage } from '@/pages/portal/PortalPlaceholderPage';
import { staffNavigation } from '@/config/navigation';
import { STAFF_ROLES } from '@/lib/roles';

function consolePage(item) {
  const page = <ModulePlaceholderPage />;
  return item.roles ? <RequireAuth roles={item.roles}>{page}</RequireAuth> : page;
}

export function AppRoutes() {
  return (
    <TenantGate>
      <SessionWatcher />
      <Routes>
        <Route
          path="/"
          element={
            <RequireAuth>
              <RoleHomeRedirect />
            </RequireAuth>
          }
        />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/change-password"
          element={
            <RequireAuth allowPendingPasswordChange>
              <ChangePasswordPage />
            </RequireAuth>
          }
        />
        <Route
          path="/console"
          element={
            <RequireAuth roles={STAFF_ROLES}>
              <StaffConsoleLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          {staffNavigation.map((item) => (
            <Route key={item.key} path={item.path} element={consolePage(item)} />
          ))}
        </Route>
        <Route
          path="/teacher"
          element={
            <RequireAuth roles={['TEACHER']}>
              <PortalPlaceholderPage kind="teacher" />
            </RequireAuth>
          }
        />
        <Route
          path="/portal"
          element={
            <RequireAuth roles={['PARENT', 'STUDENT']}>
              <PortalPlaceholderPage kind="parent" />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </TenantGate>
  );
}
