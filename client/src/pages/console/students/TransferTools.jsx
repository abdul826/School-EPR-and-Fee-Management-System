import { useState } from 'react';
import { Download, FileJson, FileSpreadsheet, FileText, Plus, Trash2, Upload } from 'lucide-react';
import { useBulkAddStudentsMutation, useImportStudentsMutation } from '@/api/erpApi';
import { downloadFile, saveBlob } from '@/lib/download';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField } from '@/components/ui/form';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { ClassSectionFields } from './shared';

export const TEMPLATE_HEADERS = ['admissionNo', 'rollNo', 'firstName', 'lastName', 'gender', 'dob', 'category', 'subCategory', 'class', 'section', 'guardianName', 'fatherName', 'motherName', 'guardianPhone', 'guardianEmail', 'address', 'admissionDate', 'previousDues'];

function ErrorTable({ errors }) {
  if (!errors?.length) return null;
  return (
    <div className="max-h-56 overflow-y-auto rounded-lg border">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-muted text-left">
          <tr>
            <th className="px-2 py-1">Row</th>
            <th className="px-2 py-1">Field</th>
            <th className="px-2 py-1">Problem</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {errors.map((e, i) => (
            <tr key={i}>
              <td className="px-2 py-1">{e.row}</td>
              <td className="px-2 py-1 font-mono">{e.field}</td>
              <td className="px-2 py-1">{e.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Import CSV / JSON: check first (nothing saved), then import everything in one go. */
export function ImportDialog({ open, onClose }) {
  const [importStudents, { isLoading }] = useImportStudentsMutation();
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const run = async (dryRun) => {
    setError(null);
    try {
      const content = await file.text();
      const format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
      setResult({ ...(await importStudents({ format, content, dryRun }).unwrap()), dryRun });
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message ?? 'Could not read the file');
    }
  };
  const close = () => {
    setFile(null);
    setResult(null);
    setError(null);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Import students</DialogTitle>
        <DialogDescription>
          CSV or JSON, up to 1000 students. Columns match the export; class and section by name. Students join the current session. If any row has a problem, nothing is imported.
        </DialogDescription>
        <Button variant="link" className="h-auto w-fit p-0" onClick={() => saveBlob(new Blob([`${TEMPLATE_HEADERS.join(',')}\r\n`], { type: 'text/csv' }), 'students-template.csv')}>
          <Download /> Download CSV template
        </Button>
        {error && <Alert>{error}</Alert>}
        <FormField label="File">
          <Input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResult(null);
            }}
          />
        </FormField>
        {result && (
          <div className="space-y-2">
            {result.imported > 0 ? (
              <Alert tone="success">Imported {result.imported} students into {result.academicYear}.</Alert>
            ) : result.errorCount === 0 ? (
              <Alert tone="info">All {result.rows} rows are valid. Click Import to save them.</Alert>
            ) : (
              <Alert tone="warning">
                {result.errorCount} problem(s) in {result.rows - result.valid} of {result.rows} rows. Fix the file and check again.
              </Alert>
            )}
            <ErrorTable errors={result.errors} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {result?.imported ? 'Done' : 'Cancel'}
          </Button>
          {!result?.imported && (
            <>
              <Button variant="outline" disabled={!file || isLoading} onClick={() => run(true)}>
                Check file
              </Button>
              <Button disabled={!file || isLoading || !result || result.errorCount > 0} onClick={() => run(false)}>
                <Upload /> Import
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const emptyRow = () => ({ firstName: '', lastName: '', gender: '', guardianName: '', guardianPhone: '', rollNo: '' });

/** Bulk add: type several students for one class/section. */
export function BulkAddDialog({ open, onClose, masters }) {
  const [bulkAdd, { isLoading }] = useBulkAddStudentsMutation();
  const [target, setTarget] = useState({ classId: '', sectionId: '' });
  const [rows, setRows] = useState([emptyRow(), emptyRow(), emptyRow()]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const update = (i, key, value) => setRows((r) => r.map((row, j) => (j === i ? { ...row, [key]: value } : row)));
  const filled = rows.filter((r) => Object.values(r).some((v) => v.trim()));

  const submit = async () => {
    setError(null);
    try {
      const r = await bulkAdd({ ...target, students: filled.map((row) => ({ ...row, rollNo: row.rollNo || undefined })) }).unwrap();
      setResult(r);
      if (r.imported) setRows([emptyRow(), emptyRow(), emptyRow()]);
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && (setResult(null), onClose())}>
      <DialogContent className="max-w-4xl">
        <DialogTitle>Bulk add students</DialogTitle>
        <DialogDescription>Rows are numbered from 1 in error messages. Empty rows are ignored.</DialogDescription>
        {error && <Alert>{error}</Alert>}
        {result?.imported > 0 && <Alert tone="success">Added {result.imported} students.</Alert>}
        {result && result.errorCount > 0 && <ErrorTable errors={result.errors} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <ClassSectionFields classes={masters.classes} classId={target.classId} sectionId={target.sectionId} onChange={setTarget} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-1">#</th>
                <th className="px-1">First name *</th>
                <th className="px-1">Last name</th>
                <th className="px-1">Gender *</th>
                <th className="px-1">Guardian *</th>
                <th className="px-1">Mobile *</th>
                <th className="px-1">Roll</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  <td className="px-1 text-xs text-muted-foreground">{i + 1}</td>
                  {['firstName', 'lastName'].map((k) => (
                    <td key={k} className="px-1 py-1">
                      <Input aria-label={`Row ${i + 1} ${k}`} value={row[k]} onChange={(e) => update(i, k, e.target.value)} />
                    </td>
                  ))}
                  <td className="px-1 py-1">
                    <Select aria-label={`Row ${i + 1} gender`} value={row.gender} onChange={(e) => update(i, 'gender', e.target.value)}>
                      <option value="">—</option>
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                      <option value="OTHER">Other</option>
                    </Select>
                  </td>
                  {['guardianName', 'guardianPhone', 'rollNo'].map((k) => (
                    <td key={k} className="px-1 py-1">
                      <Input aria-label={`Row ${i + 1} ${k}`} value={row[k]} onChange={(e) => update(i, k, e.target.value)} className={k === 'rollNo' ? 'w-16' : ''} />
                    </td>
                  ))}
                  <td className="px-1">
                    <Button variant="ghost" size="icon" aria-label={`Remove row ${i + 1}`} onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Button variant="outline" size="sm" className="w-fit" onClick={() => setRows((r) => [...r, emptyRow()])} disabled={rows.length >= 200}>
          <Plus /> Add row
        </Button>
        <DialogFooter>
          <Button variant="outline" onClick={() => (setResult(null), onClose())}>
            Close
          </Button>
          <Button disabled={!target.sectionId || filled.length === 0 || isLoading} onClick={submit}>
            Add {filled.length} student{filled.length === 1 ? '' : 's'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Export / Import / Bulk add buttons for the Students toolbar (IMG-04 row 1). */
export function TransferToolbar({ params, masters, beforeBulkAdd }) {
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState(null);
  const exportAs = async (format) => {
    setError(null);
    const { page: _p, limit: _l, ...filters } = params;
    const err = await downloadFile('/students/export', { ...filters, format }, `students.${format}`);
    if (err) setError(err.message);
  };
  return (
    <>
      <Button variant="outline" onClick={() => setDialog('import')}>
        <Upload /> Import
      </Button>
      <Button variant="outline" onClick={() => exportAs('csv')}>
        <FileSpreadsheet /> Export CSV
      </Button>
      <Button variant="outline" onClick={() => exportAs('json')}>
        <FileJson /> JSON
      </Button>
      <Button variant="outline" onClick={() => exportAs('pdf')}>
        <FileText /> Export PDF
      </Button>
      {beforeBulkAdd}
      <Button variant="outline" onClick={() => setDialog('bulk')}>
        <Plus /> Bulk add
      </Button>
      {error && (
        <Alert className="basis-full" role="alert">
          {error}
        </Alert>
      )}
      <ImportDialog open={dialog === 'import'} onClose={() => setDialog(null)} />
      <BulkAddDialog open={dialog === 'bulk'} onClose={() => setDialog(null)} masters={masters} />
    </>
  );
}
