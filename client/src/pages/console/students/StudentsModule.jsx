import { useState } from 'react';
import { ArrowUpCircle, IdCard, KeyRound, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StudentsPage } from './StudentsPage';
import { TransferToolbar } from './TransferTools';
import { ClassAccessDialog, StudentAccessActions } from './AccessTools';
import { PromoteDialog, UndoServicesDialog } from './PromotionTools';
import { LeavingActions } from './LeavingTools';
import { RecycleActions } from './RecycleTools';
import { IdCardAction, IdCardsDialog } from './IdCardTools';

/** Toolbar in the documented order (IMG-04): Import · Export CSV · JSON · Export PDF · Promote Class · Undo Services · Bulk add · Give class access · ID cards. */
function Toolbar({ params, masters }) {
  const [dialog, setDialog] = useState(null);
  return (
    <>
      <TransferToolbar
        params={params}
        masters={masters}
        beforeBulkAdd={
          <>
            <Button variant="outline" onClick={() => setDialog('promote')}>
              <ArrowUpCircle /> Promote Class
            </Button>
            <Button variant="outline" onClick={() => setDialog('undo')}>
              <RotateCcw /> Undo Services
            </Button>
          </>
        }
      />
      <Button variant="outline" onClick={() => setDialog('access')}>
        <KeyRound /> Give class access
      </Button>
      <Button variant="outline" onClick={() => setDialog('id-cards')}>
        <IdCard /> ID cards
      </Button>
      <IdCardsDialog open={dialog === 'id-cards'} onClose={() => setDialog(null)} masters={masters} />
      <ClassAccessDialog open={dialog === 'access'} onClose={() => setDialog(null)} masters={masters} />
      <PromoteDialog open={dialog === 'promote'} onClose={() => setDialog(null)} masters={masters} />
      <UndoServicesDialog open={dialog === 'undo'} onClose={() => setDialog(null)} />
    </>
  );
}

/** Students page with all Phase 3 student features plugged in. */
export function StudentsModule() {
  return (
    <StudentsPage
      toolbar={({ params, masters }) => <Toolbar params={params} masters={masters} />}
      detailActions={(student, { close }) => (
        <>
          <StudentAccessActions student={student} />
          <LeavingActions student={student} />
          <IdCardAction student={student} />
          <RecycleActions student={student} onDeleted={close} />
        </>
      )}
    />
  );
}
