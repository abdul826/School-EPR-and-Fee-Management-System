import { AppError, Errors } from '../../lib/errors.js';

/**
 * Bill lock (FR-021): a bill that has a payment cannot be changed or cancelled until the payment is
 * voided. `paidPaise` is kept in step with the active payment allocations inside the payment
 * transactions (Phase 5), so this one check is the single source of truth.
 */
export const isLocked = (invoice) => invoice.paidPaise > 0;

export function assertEditable(invoice) {
  if (!invoice.isLive) throw Errors.conflict('This bill is cancelled');
  if (isLocked(invoice)) throw new AppError(409, 'BILL_LOCKED', 'This bill has a payment. Void the payment first to change it.');
}
