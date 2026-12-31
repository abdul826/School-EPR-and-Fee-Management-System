import { useState } from 'react';
import { IdCard } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { FormField } from '@/components/ui/form';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { ClassSectionFields } from './shared';

export function idCardUrl({ who, classId, sectionId, staffType, studentId, back }) {
  const params = new URLSearchParams({ who });
  if (classId) params.set('classId', classId);
  if (sectionId) params.set('sectionId', sectionId);
  if (staffType) params.set('staffType', staffType);
  if (studentId) params.set('studentId', studentId);
  if (back) params.set('back', '1');
  return `/print/id-cards?${params}`;
}

const openPrint = (url) => window.open(url, '_blank', 'noopener');

/** Bulk ID cards (FR-015): students of a class/section, or teachers & staff; Front only / Front + Back. */
export function IdCardsDialog({ open, onClose, masters }) {
  const [form, setForm] = useState({ who: 'students', classId: '', sectionId: '', staffType: '', back: true });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>Print ID cards</DialogTitle>
        <DialogDescription>Opens a print preview with credit-card sized cards (10 per A4 page).</DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            openPrint(idCardUrl(form));
            onClose();
          }}
        >
          <FormField label="Cards for">
            <Select value={form.who} onChange={(e) => set({ who: e.target.value })}>
              <option value="students">Students</option>
              <option value="staff">Teachers &amp; staff</option>
            </Select>
          </FormField>
          {form.who === 'students' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <ClassSectionFields classes={masters.classes} classId={form.classId} sectionId={form.sectionId} onChange={set} required={false} allowAll />
            </div>
          ) : (
            <FormField label="Staff type">
              <Select value={form.staffType} onChange={(e) => set({ staffType: e.target.value })}>
                <option value="">All staff</option>
                <option value="TEACHING">Teachers</option>
                <option value="NON_TEACHING">Non-teaching staff</option>
              </Select>
            </FormField>
          )}
          <FormField label="Sides">
            <Select value={form.back ? 'both' : 'front'} onChange={(e) => set({ back: e.target.value === 'both' })}>
              <option value="both">Front + Back</option>
              <option value="front">Front only</option>
            </Select>
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">
              <IdCard /> Open print preview
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Single student ID card from the details drawer. */
export function IdCardAction({ student }) {
  if (student.status !== 'ACTIVE') return null;
  return (
    <Button variant="outline" size="sm" onClick={() => openPrint(idCardUrl({ who: 'students', studentId: student.id, back: true }))}>
      <IdCard /> ID card
    </Button>
  );
}
