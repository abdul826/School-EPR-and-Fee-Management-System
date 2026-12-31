import { Navigate, Route, Routes } from 'react-router';
import { TenantGate } from '@/components/TenantGate';
import { StaffConsoleLayout } from '@/layouts/StaffConsoleLayout';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { staffNavigation } from '@/config/navigation';

export function AppRoutes() {
  return (
    <TenantGate>
      <Routes>
        {/* The public school website will own "/" in Phase 2. */}
        <Route path="/" element={<Navigate to="/console/dashboard" replace />} />
        <Route path="/console" element={<StaffConsoleLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          {staffNavigation.map((item) => (
            <Route key={item.key} path={item.path} element={<ModulePlaceholderPage />} />
          ))}
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </TenantGate>
  );
}
