import { useState } from 'react';
import { KeyRound, Printer } from 'lucide-react';
import { useGrantClassAccessMutation, useStudentAccessMutation } from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Alert, FormField, PasswordInput } from '@/components/ui/form';
import { Select } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { newPasswordRule } from '@/pages/auth/ChangePasswordPage';
import { ClassSectionFields } from './shared';

function CredentialsTable({ credentials }) {
  return (
    <div className="max-h-64 overflow-y-auto rounded-lg border print:max-h-none">
      <table className="w-full text-sm" data-testid="parent-credentials">
        <thead className="sticky top-0 bg-muted text-left text-xs">
          <tr>
            <th className="px-2 py-1">Mobile (login)</th>
            <th className="px-2 py-1">Parent</th>
            <th className="px-2 py-1">Children</th>
            <th className="px-2 py-1">Temporary password</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {credentials.map((c) => (
            <tr key={c.phone}>
              <td className="px-2 py-1 font-mono">{c.phone}</td>
              <td className="px-2 py-1">{c.guardianName}</td>
              <td className="px-2 py-1">{c.students.join(', ')}</td>
              <td className="px-2 py-1 font-mono">{c.temporaryPassword}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Give class access": common password for the section, or a separate one per family (FR-005, Q-14). */
export function ClassAccessDialog({ open, onClose, masters }) {
  const [grant, { isLoading }] = useGrantClassAccessMutation();
  const [target, setTarget] = useState({ classId: '', sectionId: '' });
  const [mode, setMode] = useState('SHARED');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const submit = async () => {
    setError(null);
    if (mode === 'SHARED') {
      const check = newPasswordRule.safeParse(password);
      if (!check.success) return setError(check.error.issues[0].message);
    }
    try {
      setResult(await grant({ ...target, mode, ...(mode === 'SHARED' ? { password } : {}) }).unwrap());
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  };
  const close = () => {
    setResult(null);
    setPassword('');
    setError(null);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Give class access</DialogTitle>
        <DialogDescription>
          Creates parent logins (mobile number + password) for the active students of a section. Brothers and sisters share one login. Every parent must set their own password at first sign-in.
        </DialogDescription>
        {error && <Alert>{error}</Alert>}
        {result ? (
          <div className="space-y-3">
            <Alert tone="success">
              {result.parentsCreated} new parent login(s), {result.studentsLinked} student(s) linked, {result.alreadyHadAccess} already had access.
            </Alert>
            {result.skipped.length > 0 && (
              <Alert tone="warning">
                Skipped: {result.skipped.map((s) => `${s.name} (${s.reason})`).join('; ')}
              </Alert>
            )}
            {result.credentials.length > 0 && (
              <>
                <p className="text-sm">Hand these passwords over privately. They are shown only now.</p>
                <CredentialsTable credentials={result.credentials} />
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer /> Print
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <ClassSectionFields classes={masters.classes} classId={target.classId} sectionId={target.sectionId} onChange={setTarget} />
            <FormField label="Password">
              <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="SHARED">One common password for the class</option>
                <option value="INDIVIDUAL">A separate password for each family</option>
              </Select>
            </FormField>
            {mode === 'SHARED' && (
              <FormField label="Common password" hint="At least 10 characters with letters and digits; parents must change it.">
                <PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </FormField>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {result ? 'Done' : 'Cancel'}
          </Button>
          {!result && (
            <Button disabled={!target.sectionId || isLoading} onClick={submit}>
              <KeyRound /> Create logins
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Per-student buttons in the details drawer. */
export function StudentAccessActions({ student }) {
  const [act, { isLoading }] = useStudentAccessMutation();
  const [message, setMessage] = useState(null);
  const run = async (action) => {
    setMessage(null);
    try {
      const r = await act({ id: student.id, action }).unwrap();
      if (r.temporaryPassword) setMessage({ tone: 'success', text: `Login ${r.login} · temporary password ${r.temporaryPassword} (shown once)` });
      else if (r.linkedToExistingParent) setMessage({ tone: 'success', text: `Linked to the existing parent login ${r.login}.` });
      else setMessage({ tone: 'success', text: r.parentDisabled ? 'Access removed; the parent login is now disabled.' : 'Access removed for this student.' });
    } catch (err) {
      setMessage({ tone: 'error', text: err.message });
    }
  };
  if (student.status !== 'ACTIVE' && !student.hasAccess) return null;
  return (
    <>
      {student.hasAccess ? (
        <>
          <Button variant="outline" size="sm" disabled={isLoading} onClick={() => run('reset')}>
            <KeyRound /> Reset parent password
          </Button>
          <Button variant="ghost" size="sm" disabled={isLoading} onClick={() => run('revoke')}>
            Remove access
          </Button>
        </>
      ) : (
        <Button variant="outline" size="sm" disabled={isLoading} onClick={() => run('grant')}>
          <KeyRound /> Give access
        </Button>
      )}
      {message && (
        <Alert tone={message.tone} className="basis-full" data-testid="access-message">
          {message.text}
        </Alert>
      )}
    </>
  );
}
