import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { FormField } from '@/components/ui/form';
import { sectionsOf } from '../students/shared';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const errorText = (err) => err?.details?.[0]?.message ?? err?.message ?? 'Something went wrong';
export const openPdf = (path, params = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  window.open(`/api/v1${path}${query ? `?${query}` : ''}`, '_blank', 'noopener');
};
export const DAY_NAMES = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };

/** Class and section selects that report the chosen section id (empty until one is chosen). */
export function SectionPicker({ classes, value, onChange, label = '' }) {
  const [classId, setClassId] = useState(() => classes.find((c) => c.sections?.some((s) => s.id === value))?.id ?? '');
  const sections = sectionsOf(classes, classId);
  return (
    <>
      <FormField label={`${label}Class`} className="w-40">
        <Select
          value={classId}
          onChange={(e) => {
            setClassId(e.target.value);
            onChange(sectionsOf(classes, e.target.value)[0]?.id ?? '');
          }}
        >
          <option value="">Choose class</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label={`${label}Section`} className="w-32">
        <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={!classId}>
          <option value="">Choose section</option>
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

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 rounded-lg bg-muted p-1 sm:w-fit">
      {tabs.map((t) => (
        <Button key={t.key} role="tab" aria-selected={value === t.key} variant={value === t.key ? 'default' : 'ghost'} size="sm" onClick={() => onChange(t.key)}>
          {t.label}
        </Button>
      ))}
    </div>
  );
}
