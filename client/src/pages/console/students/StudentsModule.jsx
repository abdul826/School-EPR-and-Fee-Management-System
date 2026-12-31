import { StudentsPage } from './StudentsPage';
import { TransferToolbar } from './TransferTools';

/** Students page with all Phase 3 student features plugged in. */
export function StudentsModule() {
  return <StudentsPage toolbar={({ params, masters }) => <TransferToolbar params={params} masters={masters} />} />;
}
