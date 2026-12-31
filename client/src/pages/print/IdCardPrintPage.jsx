import { useSearchParams } from 'react-router';
import { useSelector } from 'react-redux';
import { Printer } from 'lucide-react';
import { useAcademicYearsQuery, useStaffQuery, useStudentQuery, useStudentsQuery } from '@/api/erpApi';
import { selectBranding } from '@/store/tenantSlice';
import { formatDate } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Alert, Spinner } from '@/components/ui/form';

const PER_PAGE = 10;
const COLS = 2;
const MAX_STUDENTS = 500;

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** Back sides are mirrored per row so they line up with the fronts when printed double-sided (long-edge flip). */
export function mirrorRows(page) {
  const padded = [...page, ...Array((COLS - (page.length % COLS)) % COLS).fill(null)];
  return chunk(padded, COLS).flatMap((row) => [...row].reverse());
}

function Row({ label, value }) {
  return (
    <div className="flex gap-1 leading-tight">
      <span className="w-[19mm] shrink-0 text-gray-500">{label}</span>
      <span className="truncate font-semibold">{value || '—'}</span>
    </div>
  );
}

function CardShell({ school, children }) {
  return (
    <div className="flex h-[54mm] w-[85.6mm] flex-col overflow-hidden rounded-[3mm] border border-gray-400 bg-white text-[8pt] break-inside-avoid">
      <div className="flex items-center gap-2 px-[3mm] py-[1.5mm] text-white" style={{ backgroundColor: school.primaryColor || '#2563EB' }}>
        {school.logoUrl && <img src={school.logoUrl} alt="" className="size-[8mm] rounded-sm bg-white object-contain" />}
        <div className="min-w-0">
          <p className="truncate text-[9pt] font-bold uppercase">{school.name}</p>
          {school.address && <p className="truncate text-[6.5pt] opacity-90">{school.address}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function Front({ school, card }) {
  return (
    <CardShell school={school}>
      <div className="flex flex-1 gap-[3mm] p-[3mm]">
        <div className="flex h-[26mm] w-[21mm] shrink-0 items-center justify-center rounded-sm border border-gray-300 bg-gray-100 text-[14pt] font-bold text-gray-500" aria-hidden="true">
          {initials(card.name)}
        </div>
        <div className="min-w-0 flex-1 space-y-[0.6mm]">
          <p className="truncate text-[10pt] font-bold">{card.name}</p>
          {card.rows.map(([label, value]) => (
            <Row key={label} label={label} value={value} />
          ))}
        </div>
      </div>
      <div className="flex justify-between px-[3mm] pb-[1.5mm] text-[6.5pt] text-gray-600">
        <span className="font-semibold uppercase">{card.badge}</span>
        <span className="border-t border-gray-500 px-2">Principal</span>
      </div>
    </CardShell>
  );
}

function Back({ school, card }) {
  return (
    <CardShell school={school}>
      <div className="flex-1 space-y-[0.8mm] p-[3mm]">
        {card.back.map(([label, value]) => (
          <Row key={label} label={label} value={value} />
        ))}
      </div>
      <p className="px-[3mm] pb-[2mm] text-center text-[6.5pt] text-gray-600">
        If found, please return to the school{school.phone ? ` · ${school.phone}` : ''}
      </p>
    </CardShell>
  );
}

function Sheet({ children, label }) {
  return (
    <section aria-label={label} className="mx-auto mb-6 grid w-[210mm] grid-cols-2 content-start justify-center gap-x-[6mm] gap-y-[1.5mm] bg-white px-[10mm] py-[8mm] shadow print:mb-0 print:break-after-page print:shadow-none">
      {children}
    </section>
  );
}

function studentCard(s, session) {
  const e = s.enrollment ?? {};
  return {
    id: s.id,
    name: s.fullName,
    badge: 'Student',
    rows: [
      ['Adm. no.', s.admissionNo],
      ['Class', e.className ? `${e.className} – ${e.sectionName}` : null],
      ['Roll no.', e.rollNo],
      ["Father's name", s.guardian?.fatherName || s.guardian?.name],
      ['Date of birth', s.dob ? formatDate(s.dob) : null],
      ['Session', session],
    ],
    back: [
      ['Guardian', s.guardian?.name],
      ['Phone', s.guardian?.phone],
      ['Address', s.address],
    ],
  };
}

function staffCard(s) {
  return {
    id: s.id,
    name: s.fullName,
    badge: s.staffType === 'TEACHING' ? 'Teacher' : 'Staff',
    rows: [
      ['Emp. code', s.employeeCode],
      ['Designation', s.designation],
      ['Phone', s.phone],
      ['Joined', s.joiningDate ? formatDate(s.joiningDate) : null],
    ],
    back: [
      ['Email', s.email],
      ['Address', s.address],
    ],
  };
}

function useCards(params) {
  const who = params.get('who') === 'staff' ? 'staff' : 'students';
  const studentId = params.get('studentId');
  const filters = { status: 'ACTIVE', limit: MAX_STUDENTS };
  if (params.get('classId')) filters.classId = params.get('classId');
  if (params.get('sectionId')) filters.sectionId = params.get('sectionId');
  const staffFilters = params.get('staffType') ? { staffType: params.get('staffType') } : {};

  const list = useStudentsQuery(filters, { skip: who !== 'students' || Boolean(studentId) });
  const one = useStudentQuery(studentId, { skip: !studentId });
  const years = useAcademicYearsQuery(undefined, { skip: !studentId });
  const staff = useStaffQuery(staffFilters, { skip: who !== 'staff' });

  const active = who === 'staff' ? staff : studentId ? one : list;
  if (active.isLoading || (studentId && years.isLoading)) return { isLoading: true };
  if (active.isError) return { error: active.error };
  if (who === 'staff') return { cards: (staff.data ?? []).map(staffCard), title: 'Staff ID cards' };
  if (studentId) {
    const session = years.data?.find((y) => y.id === one.data.enrollment?.academicYearId)?.name;
    return { cards: [studentCard(one.data, session)], title: `ID card · ${one.data.fullName}` };
  }
  const { items, meta } = list.data;
  const truncated = meta.total > items.length;
  return { cards: items.map((s) => studentCard(s, meta.academicYear?.name)), title: 'Student ID cards', truncated, total: meta.total };
}

/** Print preview for student / staff ID cards: credit-card size (85.6 × 54 mm), 10 per A4 page. */
export function IdCardPrintPage() {
  const [params] = useSearchParams();
  const school = useSelector(selectBranding) ?? {};
  const withBack = params.get('back') === '1';
  const { cards, title, isLoading, error, truncated, total } = useCards(params);

  if (isLoading) return <Spinner className="min-h-screen" />;
  if (error) return <Alert className="m-8">{error.message ?? 'Could not load the ID cards.'}</Alert>;

  const pages = chunk(cards, PER_PAGE);
  return (
    <div className="min-h-screen bg-gray-100 text-black print:bg-white">
      <style>{'@page { size: A4; margin: 0; } @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }'}</style>
      <div className="mx-auto flex w-[210mm] flex-wrap items-center gap-3 py-4 print:hidden">
        <h1 className="text-lg font-semibold">{title}</h1>
        <span className="text-sm text-gray-600">
          {cards.length} card{cards.length === 1 ? '' : 's'} · {withBack ? 'Front + Back' : 'Front only'}
        </span>
        <Button className="ml-auto" onClick={() => window.print()} disabled={!cards.length}>
          <Printer /> Print
        </Button>
        {truncated && (
          <Alert className="basis-full">
            Only the first {cards.length} of {total} students are shown. Choose a class to print the rest.
          </Alert>
        )}
        {withBack && cards.length > 0 && <p className="basis-full text-xs text-gray-600">Print double-sided (flip on long edge). Back pages are mirrored so each back lines up with its front.</p>}
      </div>
      {cards.length === 0 && <p className="py-16 text-center text-gray-600 print:hidden">No active records match. Nothing to print.</p>}
      {pages.map((page, i) => (
        <div key={i}>
          <Sheet label={`Page ${i + 1} front`}>
            {page.map((card) => (
              <Front key={card.id} school={school} card={card} />
            ))}
          </Sheet>
          {withBack && (
            <Sheet label={`Page ${i + 1} back`}>
              {mirrorRows(page).map((card, j) => (card ? <Back key={card.id} school={school} card={card} /> : <div key={`blank-${j}`} className="h-[54mm] w-[85.6mm]" />))}
            </Sheet>
          )}
        </div>
      ))}
    </div>
  );
}
