import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StudentsPage } from './StudentsPage';
import { TransferToolbar } from './TransferTools';
import { ClassAccessDialog, StudentAccessActions } from './AccessTools';

function Toolbar({ params, masters }) {
  const [dialog, setDialog] = useState(null);
  return (
    <>
      <TransferToolbar params={params} masters={masters} />
      <Button variant="outline" onClick={() => setDialog('access')}>
        <KeyRound /> Give class access
      </Button>
      <ClassAccessDialog open={dialog === 'access'} onClose={() => setDialog(null)} masters={masters} />
    </>
  );
}

/** Students page with all Phase 3 student features plugged in. */
export function StudentsModule() {
  return (
    <StudentsPage
      toolbar={({ params, masters }) => <Toolbar params={params} masters={masters} />}
      detailActions={(student) => <StudentAccessActions student={student} />}
    />
  );
}
