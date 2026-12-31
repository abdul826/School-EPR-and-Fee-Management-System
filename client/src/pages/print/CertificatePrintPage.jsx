import { useParams } from 'react-router';
import { Printer } from 'lucide-react';
import { useCertificateQuery } from '@/api/erpApi';
import { formatDate } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Alert, Spinner } from '@/components/ui/form';
import { CATEGORY_LABELS } from '@/pages/console/students/shared';

const relation = (gender) => ({ MALE: 'son', FEMALE: 'daughter' })[gender] ?? 'ward';
const pronoun = (gender) => ({ MALE: 'His', FEMALE: 'Her' })[gender] ?? 'Their';

function Field({ label, value }) {
  return (
    <tr className="border-b border-dotted border-gray-400">
      <td className="w-1/2 py-1.5 pr-4 align-top">{label}</td>
      <td className="py-1.5 font-semibold">{value || '—'}</td>
    </tr>
  );
}

function Header({ school, title, certNo, date }) {
  return (
    <header className="border-b-2 border-gray-800 pb-3 text-center">
      {school.logoUrl && <img src={school.logoUrl} alt="" className="mx-auto mb-2 h-16 w-16 object-contain" />}
      <h1 className="text-2xl font-bold uppercase">{school.name}</h1>
      {school.address && <p className="text-sm">{school.address}</p>}
      {(school.phone || school.email) && <p className="text-sm">{[school.phone, school.email].filter(Boolean).join(' · ')}</p>}
      <h2 className="mt-4 text-lg font-bold tracking-widest uppercase underline">{title}</h2>
      <div className="mt-2 flex justify-between text-sm">
        <span>No. {certNo}</span>
        <span>Date: {formatDate(date)}</span>
      </div>
    </header>
  );
}

function Signatures() {
  return (
    <footer className="mt-16 flex justify-between text-sm">
      <span className="border-t border-gray-700 px-6 pt-1">Prepared by</span>
      <span className="border-t border-gray-700 px-6 pt-1">Checked by</span>
      <span className="border-t border-gray-700 px-6 pt-1">Principal (seal)</span>
    </footer>
  );
}

/** A4 print view for TC / Bonafide, rendered from the frozen certificate snapshot. */
export function CertificatePrintPage() {
  const { id } = useParams();
  const { data: c, isLoading, isError, error } = useCertificateQuery(id);
  if (isLoading) return <Spinner className="min-h-screen" />;
  if (isError) return <Alert className="m-8">{error?.message ?? 'Certificate not found.'}</Alert>;
  const s = c.snapshot;
  const st = s.student;

  return (
    <div className="min-h-screen bg-white text-black print:p-0">
      <div className="mx-auto flex max-w-[210mm] justify-end gap-2 p-4 print:hidden">
        <Button onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      </div>
      <article className="relative mx-auto min-h-[297mm] max-w-[210mm] border border-gray-300 bg-white p-[18mm] print:border-0">
        {c.status === 'CANCELLED' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
            <span className="-rotate-30 text-7xl font-bold text-red-600/30">CANCELLED</span>
          </div>
        )}
        {c.status === 'CANCELLED' && <p className="mb-2 text-center font-semibold text-red-700">This certificate was cancelled: {c.cancelReason}</p>}
        {c.type === 'TC' ? (
          <>
            <Header school={s.school} title="Transfer Certificate" certNo={c.certNo} date={c.issuedAt} />
            <table className="mt-6 w-full text-sm">
              <tbody>
                <Field label="1. Name of the student" value={st.name} />
                <Field label="2. Admission number" value={st.admissionNo} />
                <Field label="3. Father's name" value={st.fatherName} />
                <Field label="4. Mother's name" value={st.motherName} />
                <Field label="5. Guardian's name" value={st.guardianName} />
                <Field label="6. Date of birth (as per admission register)" value={st.dob ? formatDate(st.dob) : null} />
                <Field label="7. Category" value={CATEGORY_LABELS[st.category]} />
                <Field label="8. Date of admission" value={formatDate(st.admissionDate)} />
                <Field label="9. Class in which last studied" value={`${s.className} – ${s.sectionName} (session ${s.academicYear})`} />
                <Field label="10. Date of leaving" value={formatDate(s.leftDate)} />
                <Field label="11. Reason for leaving" value={s.leavingReason} />
                <Field label="12. General conduct" value={s.conduct} />
                <Field label="13. Remarks" value={s.remarks} />
              </tbody>
            </table>
            <p className="mt-6 text-sm">Certified that the above information is in accordance with the school records.</p>
          </>
        ) : (
          <>
            <Header school={s.school} title="Bonafide Certificate" certNo={c.certNo} date={c.issuedAt} />
            <p className="mt-10 text-justify text-base leading-8">
              This is to certify that <strong>{st.name}</strong>, {relation(st.gender)} of <strong>{st.fatherName || st.guardianName}</strong>
              {st.motherName ? (
                <>
                  {' '}
                  and <strong>{st.motherName}</strong>
                </>
              ) : null}
              , is a bonafide student of this school, studying in <strong>{s.className} – {s.sectionName}</strong> during the academic session{' '}
              <strong>{s.academicYear}</strong>, admission number <strong>{st.admissionNo}</strong>.
              {st.dob && (
                <>
                  {' '}
                  {pronoun(st.gender)} date of birth as per the school record is <strong>{formatDate(st.dob)}</strong>.
                </>
              )}
            </p>
            <p className="mt-4 text-base leading-8">
              This certificate is issued on request for the purpose of <strong>{s.purpose}</strong>.
            </p>
          </>
        )}
        <Signatures />
      </article>
    </div>
  );
}
