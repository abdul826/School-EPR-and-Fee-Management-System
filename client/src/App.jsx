import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { TenantGate } from '@/components/TenantGate';
import { RequireAuth, RoleHomeRedirect, SessionWatcher } from '@/components/auth/RequireAuth';
import { Spinner } from '@/components/ui/form';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { staffNavigation } from '@/config/navigation';
import { STAFF_ROLES } from '@/lib/roles';

const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));

const StaffConsoleLayout = named(() => import('@/layouts/StaffConsoleLayout'), 'StaffConsoleLayout');
const LoginPage = named(() => import('@/pages/auth/LoginPage'), 'LoginPage');
const ChangePasswordPage = named(() => import('@/pages/auth/ChangePasswordPage'), 'ChangePasswordPage');
const ParentFeesPage = named(() => import('@/pages/portal/ParentFeesPage'), 'ParentFeesPage');
const TeacherPortalPage = named(() => import('@/pages/portal/TeacherPortalPage'), 'TeacherPortalPage');
const ParentPortalPage = named(() => import('@/pages/portal/ParentPortalPage'), 'ParentPortalPage');
const PublicHomePage = named(() => import('@/pages/public/PublicHomePage'), 'PublicHomePage');
const ApplyPage = named(() => import('@/pages/public/ApplyPage'), 'ApplyPage');
const DashboardPage = named(() => import('@/pages/console/DashboardPage'), 'DashboardPage');
const AdmissionsPage = named(() => import('@/pages/console/AdmissionsPage'), 'AdmissionsPage');
const OfficeLoginsPage = named(() => import('@/pages/console/OfficeLoginsPage'), 'OfficeLoginsPage');
const SettingsPage = named(() => import('@/pages/console/SettingsPage'), 'SettingsPage');
const StudentsPage = named(() => import('@/pages/console/students/StudentsModule'), 'StudentsModule');
const CertificatePrintPage = named(() => import('@/pages/print/CertificatePrintPage'), 'CertificatePrintPage');
const RecycleBinPage = named(() => import('@/pages/console/RecycleBinPage'), 'RecycleBinPage');
const IdCardPrintPage = named(() => import('@/pages/print/IdCardPrintPage'), 'IdCardPrintPage');
const SubjectsPage = named(() => import('@/pages/console/SubjectsPage'), 'SubjectsPage');
const TeachersPage = named(() => import('@/pages/console/StaffDirectoryPage'), 'TeachersPage');
const StaffPage = named(() => import('@/pages/console/StaffDirectoryPage'), 'StaffPage');
const TransportPage = named(() => import('@/pages/console/TransportPage'), 'TransportPage');
const FeeSetupPage = named(() => import('@/pages/console/fees/FeeSetupPage'), 'FeeSetupPage');
const FeeGenerationPage = named(() => import('@/pages/console/fees/FeeGenerationPage'), 'FeeGenerationPage');
const AttendancePage = named(() => import('@/pages/console/academics/AttendancePage'), 'AttendancePage');
const ExamsPage = named(() => import('@/pages/console/academics/ExamsPage'), 'ExamsPage');
const TimetablePage = named(() => import('@/pages/console/academics/TimetablePage'), 'TimetablePage');
const CollectFeePage = named(() => import('@/pages/console/fees/CollectFeePage'), 'CollectFeePage');
const ReportsPage = named(() => import('@/pages/console/reports/ReportsPage'), 'ReportsPage');
const ConcessionsPage = named(() => import('@/pages/console/reports/ConcessionsPage'), 'ConcessionsPage');
const ReceiptPrintPage = named(() => import('@/pages/print/ReceiptPrintPage'), 'ReceiptPrintPage');
const VerifyReceiptPage = named(() => import('@/pages/public/VerifyReceiptPage'), 'VerifyReceiptPage');

/** Console pages that are implemented; every other menu item shows the honest placeholder. */
const consolePages = {
  dashboard: DashboardPage,
  admissions: AdmissionsPage,
  'office-logins': OfficeLoginsPage,
  settings: SettingsPage,
  subjects: SubjectsPage,
  teachers: TeachersPage,
  staff: StaffPage,
  transport: TransportPage,
  students: StudentsPage,
  'recycle-bin': RecycleBinPage,
  'fee-setup': FeeSetupPage,
  'fee-generation': FeeGenerationPage,
  'collect-fee': CollectFeePage,
  attendance: AttendancePage,
  exams: ExamsPage,
  timetable: TimetablePage,
  reports: ReportsPage,
  concessions: ConcessionsPage,
};

function consolePage(item) {
  const Page = consolePages[item.key];
  const page = Page ? <Page /> : <ModulePlaceholderPage />;
  return item.roles ? <RequireAuth roles={item.roles}>{page}</RequireAuth> : page;
}

const loading = <Spinner className="min-h-[40vh]" />;

export function AppRoutes() {
  return (
    <TenantGate>
      <SessionWatcher />
      <Suspense fallback={loading}>
        <Routes>
          <Route path="/" element={<PublicHomePage />} />
          <Route path="/apply" element={<ApplyPage />} />
          {/* Decision Q-01: the public "Register" button leads to Apply for Admission. */}
          <Route path="/register" element={<Navigate to="/apply" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/verify/:token" element={<VerifyReceiptPage />} />
          <Route
            path="/home"
            element={
              <RequireAuth>
                <RoleHomeRedirect />
              </RequireAuth>
            }
          />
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
              <Route key={item.key} path={item.path} element={<Suspense fallback={loading}>{consolePage(item)}</Suspense>} />
            ))}
          </Route>
          <Route
            path="/print/certificate/:id"
            element={
              <RequireAuth roles={STAFF_ROLES}>
                <CertificatePrintPage />
              </RequireAuth>
            }
          />
          <Route
            path="/print/receipt/:id"
            element={
              <RequireAuth roles={STAFF_ROLES}>
                <ReceiptPrintPage />
              </RequireAuth>
            }
          />
          <Route
            path="/print/id-cards"
            element={
              <RequireAuth roles={STAFF_ROLES}>
                <IdCardPrintPage />
              </RequireAuth>
            }
          />
          <Route
            path="/teacher"
            element={
              <RequireAuth roles={['TEACHER']}>
                <TeacherPortalPage />
              </RequireAuth>
            }
          />
          <Route
            path="/portal/fees"
            element={
              <RequireAuth roles={['PARENT']}>
                <ParentFeesPage />
              </RequireAuth>
            }
          />
          <Route
            path="/portal"
            element={
              <RequireAuth roles={['PARENT', 'STUDENT']}>
                <ParentPortalPage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </TenantGate>
  );
}
