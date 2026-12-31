import { useState } from 'react';
import { useSelector } from 'react-redux';
import { Pencil } from 'lucide-react';
import { useStudentQuery, useUpdateEnrollmentMutation } from '@/api/erpApi';
import { selectUser } from '@/store/authSlice';
import { formatINR } from '@/lib/format';
import { STAFF_ROLES } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, formatDate } from '@/components/ui/misc';
import { SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { CATEGORY_LABELS, ClassSectionFields, GENDER_LABELS, STATUS_LABELS, STATUS_TONES } from './shared';
import { CertificateList } from './LeavingTools';
import { StudentFeeLedger } from '../fees/StudentFeeLedger';

function Row({ label, children }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children ?? '—'}</dd>
    </div>
  );
}

function MoveForm({ student, masters, onDone }) {
  const [update, { isLoading }] = useUpdateEnrollmentMutation();
  const [value, setValue] = useState({ classId: student.enrollment.classId, sectionId: student.enrollment.sectionId });
  const [rollNo, setRollNo] = useState(student.enrollment.rollNo ? String(student.enrollment.rollNo) : '');
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await update({ id: student.id, ...value, rollNo: rollNo ? Number(rollNo) : null }).unwrap();
      onDone();
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border p-3">
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        <ClassSectionFields classes={masters.classes} classId={value.classId} sectionId={value.sectionId} onChange={setValue} />
        <FormField label="Roll number">
          <Input inputMode="numeric" value={rollNo} onChange={(e) => setRollNo(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </FormField>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isLoading}>
          Save
        </Button>
      </div>
    </form>
  );
}

/**
 * Student details with academic history. `actions(student)` lets later features
 * (access, leaving, certificates, recycle bin) add their buttons.
 */
export function StudentDetails({ studentId, masters, onEdit, actions, onClose }) {
  const user = useSelector(selectUser);
  const isStaff = STAFF_ROLES.includes(user?.role);
  const { data: s, isLoading, isError, error } = useStudentQuery(studentId);
  const [moving, setMoving] = useState(false);
  if (isLoading) return <Spinner className="py-12" />;
  if (isError) return <Alert className="m-5">{error?.message ?? 'Could not load the student.'}</Alert>;

  const nameOf = (list, id, key = 'name') => list.find((x) => x.id === id)?.[key] ?? null;
  const canMove = isStaff && s.status === 'ACTIVE' && s.enrollment?.status === 'ENROLLED' && s.enrollment.academicYearId === masters.currentYear?.id;

  return (
    <>
      <SheetHeader>
        <SheetTitle>{s.fullName}</SheetTitle>
        <SheetDescription>
          {s.admissionNo} · <Badge tone={STATUS_TONES[s.status]}>{STATUS_LABELS[s.status]}</Badge> {s.hasAccess && <Badge tone="success">Parent login</Badge>}{' '}
          {s.teacherReport?.isFlagged && <Badge tone="warning">Reported to office</Badge>}
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 overflow-y-auto px-5 pb-6 text-sm">
        {isStaff && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => onEdit(s)}>
              <Pencil /> Edit details
            </Button>
            {canMove && !moving && (
              <Button variant="outline" size="sm" onClick={() => setMoving(true)}>
                Change class / roll no.
              </Button>
            )}
            {actions?.(s, { close: onClose })}
          </div>
        )}
        {moving && <MoveForm student={s} masters={masters} onDone={() => setMoving(false)} />}
        {s.teacherReport?.isFlagged && (
          <Alert tone="warning">
            Reported by class teacher: {s.teacherReport.reason} ({formatDate(s.teacherReport.reportedAt)})
          </Alert>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <Row label="Class">{s.enrollment ? `${s.enrollment.className} – ${s.enrollment.sectionName}` : null}</Row>
          <Row label="Roll no.">{s.enrollment?.rollNo}</Row>
          <Row label="Gender">{GENDER_LABELS[s.gender]}</Row>
          <Row label="Date of birth">{s.dob ? formatDate(s.dob) : null}</Row>
          <Row label="Category">{[CATEGORY_LABELS[s.category], s.subCategory].filter(Boolean).join(' · ') || null}</Row>
          <Row label="Admission date">{formatDate(s.admissionDate)}</Row>
          <Row label="Guardian">{s.guardian.name}</Row>
          <Row label="Father / mother">{[s.guardian.fatherName, s.guardian.motherName].filter(Boolean).join(' / ') || null}</Row>
          <Row label="Mobile">{s.guardian.phone}</Row>
          <Row label="Email">{s.guardian.email}</Row>
          <Row label="Address">{s.address}</Row>
          <Row label="Transport">
            {s.transport.uses
              ? [nameOf(masters.modes, s.transport.modeId), nameOf(masters.buses, s.transport.busId, 'busNumber'), nameOf(masters.stoppages, s.transport.stoppageId), s.transport.monthlyFeePaise !== null ? `${formatINR(s.transport.monthlyFeePaise)}/month` : null]
                  .filter(Boolean)
                  .join(' · ') || 'Yes'
              : 'No'}
          </Row>
          <Row label="Previous dues">{formatINR(s.previousDuesPaise)}</Row>
          {s.leftInfo && <Row label="Left school">{`${formatDate(s.leftInfo.leftDate)} — ${s.leftInfo.reason ?? ''}`}</Row>}
        </dl>

        <section aria-labelledby="history-title">
          <h3 id="history-title" className="font-semibold">
            Academic history
          </h3>
          <table className="mt-2 w-full">
            <thead className="text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="py-1">Session</th>
                <th className="py-1">Class</th>
                <th className="py-1">Roll</th>
                <th className="py-1">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {s.history.map((h) => (
                <tr key={h.id}>
                  <td className="py-1.5">{h.academicYear}</td>
                  <td className="py-1.5">
                    {h.className} – {h.sectionName}
                  </td>
                  <td className="py-1.5">{h.rollNo ?? '—'}</td>
                  <td className="py-1.5">{h.status.charAt(0) + h.status.slice(1).toLowerCase().replace('_', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {isStaff && <CertificateList studentId={s.id} />}
        {isStaff && <StudentFeeLedger studentId={s.id} />}
      </div>
    </>
  );
}
