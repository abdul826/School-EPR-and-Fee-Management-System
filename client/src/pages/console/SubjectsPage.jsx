import { useState } from 'react';
import { BookOpen, Pencil, Plus } from 'lucide-react';
import { useCreateSubjectMutation, useSubjectsQuery, useUpdateSubjectMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, EmptyState, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';

function errorText(err) {
  return err?.details?.[0]?.message ?? err?.message ?? 'Something went wrong';
}

function EditSubjectDialog({ subject, onClose }) {
  const [update, { isLoading }] = useUpdateSubjectMutation();
  const [name, setName] = useState(subject.name);
  const [code, setCode] = useState(subject.code ?? '');
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await update({ id: subject.id, name, code }).unwrap();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Edit subject</DialogTitle>
        <DialogDescription>Timetables and exams keep using this subject after the change.</DialogDescription>
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <FormField label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </FormField>
          <FormField label="Code" hint="Optional, e.g. MATH. Leave empty to remove.">
            <Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Subject master (used by timetables and exams in Phase 7). */
export function SubjectsPage() {
  const { data: subjects = [], isLoading, isError, error } = useSubjectsQuery();
  const [create, createState] = useCreateSubjectMutation();
  const [update] = useUpdateSubjectMutation();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [formError, setFormError] = useState(null);
  const [editing, setEditing] = useState(null);

  const add = async (e) => {
    e.preventDefault();
    setFormError(null);
    try {
      await create({ name, ...(code.trim() ? { code } : {}) }).unwrap();
      setName('');
      setCode('');
    } catch (err) {
      setFormError(errorText(err));
    }
  };

  const toggle = async (s) => {
    setFormError(null);
    try {
      await update({ id: s.id, isActive: !s.isActive }).unwrap();
    } catch (err) {
      setFormError(errorText(err));
    }
  };

  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Subjects" description="Subject master used by timetables and exams." />

      <form onSubmit={add} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <FormField label="Subject name" required className="min-w-56 flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </FormField>
        <FormField label="Code" className="w-32">
          <Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} placeholder="MATH" />
        </FormField>
        <Button type="submit" disabled={!name.trim() || createState.isLoading}>
          <Plus /> Add subject
        </Button>
      </form>
      {formError && <Alert>{formError}</Alert>}

      {isLoading && <Spinner className="py-12" />}
      {isError && <Alert>{error?.message ?? 'Could not load subjects.'}</Alert>}
      {!isLoading && !isError && subjects.length === 0 && <EmptyState icon={BookOpen} title="No subjects yet" />}

      {subjects.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Subject</th>
                <th scope="col" className="px-4 py-3 font-medium">Code</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {subjects.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{s.code ?? '—'}</td>
                  <td className="px-4 py-3">
                    <Badge tone={s.isActive ? 'success' : 'neutral'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}>
                        <Pencil /> Edit
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => toggle(s)} aria-label={`${s.isActive ? 'Deactivate' : 'Activate'} ${s.name}`}>
                        {s.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <EditSubjectDialog key={editing.id} subject={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
