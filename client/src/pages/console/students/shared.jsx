import { useAcademicYearsQuery, useClassesQuery, useTransportListQuery } from '@/api/erpApi';
import { Select } from '@/components/ui/input';
import { FormField } from '@/components/ui/form';

export const CATEGORIES = ['GENERAL', 'OBC', 'SC', 'ST', 'EWS', 'OTHER'];
export const CATEGORY_LABELS = { GENERAL: 'General', OBC: 'OBC', SC: 'SC', ST: 'ST', EWS: 'EWS', OTHER: 'Other' };
export const GENDER_LABELS = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };
export const STATUS_LABELS = { ACTIVE: 'Active', LEFT: 'Left', PASSED_OUT: 'Passed out' };
export const STATUS_TONES = { ACTIVE: 'success', LEFT: 'danger', PASSED_OUT: 'primary' };
export const MOBILE = /^(\+?91[\s-]?)?0?[6-9]\d{4}[\s-]?\d{5}$/;

/** Sessions, classes (with sections) and transport masters used by the student screens. */
export function useStudentMasters() {
  const years = useAcademicYearsQuery();
  const classes = useClassesQuery();
  const buses = useTransportListQuery({ kind: 'buses' });
  const stoppages = useTransportListQuery({ kind: 'stoppages' });
  const modes = useTransportListQuery({ kind: 'modes' });
  return {
    years: years.data ?? [],
    currentYear: (years.data ?? []).find((y) => y.isCurrent) ?? null,
    classes: classes.data ?? [],
    buses: buses.data ?? [],
    stoppages: stoppages.data ?? [],
    modes: modes.data ?? [],
    isLoading: years.isLoading || classes.isLoading,
  };
}

export function sectionsOf(classes, classId) {
  return (classes.find((c) => c.id === classId)?.sections ?? []).filter((s) => s.isActive);
}

/** Class + section selects; changing the class clears an invalid section. */
export function ClassSectionFields({ classes, classId, sectionId, onChange, errors = {}, required = true, allowAll = false }) {
  const sections = sectionsOf(classes, classId);
  return (
    <>
      <FormField label="Class" error={errors.classId} required={required}>
        <Select
          value={classId}
          onChange={(e) => {
            const next = e.target.value;
            const keep = sectionsOf(classes, next).some((s) => s.id === sectionId);
            onChange({ classId: next, sectionId: keep ? sectionId : allowAll ? '' : (sectionsOf(classes, next)[0]?.id ?? '') });
          }}
        >
          <option value="">{allowAll ? 'All classes' : 'Choose class'}</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="Section" error={errors.sectionId} required={required}>
        <Select value={sectionId} onChange={(e) => onChange({ classId, sectionId: e.target.value })} disabled={!classId}>
          <option value="">{allowAll ? 'All sections' : 'Choose section'}</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </FormField>
    </>
  );
}
