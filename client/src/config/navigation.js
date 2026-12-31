import {
  BadgePercent,
  BookOpen,
  Bus,
  CalendarClock,
  CalendarPlus,
  ChartLine,
  ChartNoAxesColumn,
  ChartPie,
  ClipboardCheck,
  DatabaseBackup,
  FileText,
  GraduationCap,
  History,
  Inbox,
  KeyRound,
  LayoutGrid,
  MessageCircle,
  MessagesSquare,
  Receipt,
  Settings,
  ShoppingBag,
  Trash2,
  Trophy,
  UserSquare2,
  Users,
  Wallet,
  WalletCards,
} from 'lucide-react';

/**
 * Staff Console menu. Items 1–20 follow the order verified in the screenshots
 * (docs/09 §1). Items after "Office Logins" were below the scroll fold in the
 * recording, so their order is our choice, not verified.
 * `phase` = roadmap phase that delivers the page.
 */
// Roles matrix (docs/implementation/05): these pages are School Super Admin only.
const SUPER_ONLY = Object.freeze(['SCHOOL_SUPER_ADMIN']);

export const staffNavigation = [
  { key: 'dashboard', label: 'Dashboard', path: 'dashboard', icon: LayoutGrid, phase: 2, help: 'Overview of students, teachers, fee collection and quick actions.' },
  { key: 'students', label: 'Students', path: 'students', icon: GraduationCap, phase: 3, help: 'Add, import, export, promote and manage student records and academic history.' },
  { key: 'collect-fee', label: 'Collect Fee', path: 'collect-fee', icon: Wallet, phase: 5, help: 'Search a student, review dues and record Cash, UPI or Cheque payments with receipts.' },
  { key: 'fee-setup', label: 'Fee Setup', path: 'fee-setup', icon: FileText, phase: 4, help: 'Define fee heads and class-wise fee structures, including annual heads spread across months.' },
  { key: 'fee-generation', label: 'Fee Generation', path: 'fee-generation', icon: CalendarPlus, phase: 4, help: 'Generate monthly or multi-month invoices and undo a generation batch when allowed.' },
  { key: 'reports', label: 'Reports', path: 'reports', icon: ChartNoAxesColumn, phase: 5, help: 'Payments, voids, collection reports, items sold and defaulters.' },
  { key: 'concessions', label: 'Detailed Concessions', path: 'concessions', icon: BadgePercent, phase: 5, help: 'All concessions and write-offs with their financial records.' },
  { key: 'admissions', label: 'Admissions', path: 'admissions', icon: Inbox, phase: 2, help: 'Applications submitted from the public "Apply for Admission" form.' },
  { key: 'teachers', label: 'Teachers', path: 'teachers', icon: UserSquare2, phase: 3, help: 'Teacher directory and login access.' },
  { key: 'staff', label: 'Staff', path: 'staff', icon: Users, phase: 3, help: 'Non-teaching staff directory.' },
  { key: 'attendance', label: 'Attendance', path: 'attendance', icon: ClipboardCheck, phase: 7, help: 'Student and staff attendance, holidays and the attendance register.' },
  { key: 'subjects', label: 'Subjects', path: 'subjects', icon: BookOpen, phase: 3, help: 'Subject master used by timetables and exams.' },
  { key: 'transport', label: 'Transport', path: 'transport', icon: Bus, phase: 3, help: 'Buses, stoppages and transport modes.' },
  { key: 'exams', label: 'Exams & Results', path: 'exams', icon: Trophy, phase: 7, help: 'Define exams, enter marks, publish results, report cards and admit cards.' },
  { key: 'timetable', label: 'Timetable', path: 'timetable', icon: CalendarClock, phase: 7, help: 'Class and teacher timetables with clash prevention, and substitution cover.' },
  { key: 'analytics', label: 'Analytics', path: 'analytics', icon: ChartPie, phase: 8, help: 'Collection, students, services and concession analytics.' },
  { key: 'advanced-analytics', label: 'Advanced Analytics', path: 'advanced-analytics', icon: ChartLine, phase: 8, help: 'Detailed profit & loss: inflow, outflow and month-by-month breakdown.' },
  { key: 'whatsapp', label: 'WhatsApp', path: 'whatsapp', icon: MessageCircle, phase: 8, help: 'WhatsApp receipts and reminders (sandbox/test mode).' },
  { key: 'audit-log', label: 'Audit Log', path: 'audit-log', icon: History, phase: 8, roles: SUPER_ONLY, help: 'Immutable record of important actions in your school.' },
  { key: 'office-logins', label: 'Office Logins', path: 'office-logins', icon: KeyRound, phase: 2, roles: SUPER_ONLY, help: 'Create Principal / Director (School Admin) logins.' },
  { key: 'store', label: 'Store & Sales', path: 'store', icon: ShoppingBag, phase: 8, help: 'School store items and sales billed to students.' },
  { key: 'salaries', label: 'Salaries', path: 'salaries', icon: WalletCards, phase: 8, help: 'Teaching and non-teaching staff salaries, including bulk pay.' },
  { key: 'expenses', label: 'Expenses', path: 'expenses', icon: Receipt, phase: 8, help: 'Operational expenses such as fuel, maintenance and utilities.' },
  { key: 'messages', label: 'Messages', path: 'messages', icon: MessagesSquare, phase: 8, help: 'Real-time staff chat and school announcements.' },
  { key: 'recycle-bin', label: 'Recycle Bin', path: 'recycle-bin', icon: Trash2, phase: 3, roles: SUPER_ONLY, help: 'Restore records that were deleted by mistake.' },
  { key: 'backup', label: 'Backup & Restore', path: 'backup', icon: DatabaseBackup, phase: 9, roles: SUPER_ONLY, help: 'Download backups of your school data and request restores.' },
  { key: 'settings', label: 'Settings', path: 'settings', icon: Settings, phase: 2, help: 'School branding, fee policies, grading and integrations.' },
];

/** Menu items visible to a role (items without `roles` are visible to all staff). */
export function navigationFor(role) {
  return staffNavigation.filter((item) => !item.roles || item.roles.includes(role));
}

export function findNavItem(pathname) {
  const segment = pathname.split('/').filter(Boolean)[1];
  return staffNavigation.find((item) => item.path === segment) ?? null;
}
