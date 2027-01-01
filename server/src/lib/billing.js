/** Billing periods are `YYYY-MM`, business dates `YYYY-MM-DD` in Asia/Kolkata (ADR-010). */

export const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const monthNumber = (period) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;

const fromMonthNumber = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;

/** Every period from `from` to `to`, inclusive. */
export function periodsBetween(from, to) {
  const out = [];
  for (let n = monthNumber(from); n <= monthNumber(to); n += 1) out.push(fromMonthNumber(n));
  return out;
}

/** Months from the session's first month: April → 0 … March → 11. */
export const periodIndex = (sessionStartPeriod, period) => monthNumber(period) - monthNumber(sessionStartPeriod);

export const daysInMonth = (period) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate();

export const lastPeriodOf = (sessionStartPeriod) => fromMonthNumber(monthNumber(sessionStartPeriod) + 11);

const dayNumber = (date) => Math.floor(new Date(`${date}T00:00:00Z`).getTime() / 86_400_000);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

/**
 * Late fee on an unpaid balance (Q-08): `perDayPaise` for every day after the due date plus the grace
 * period, never more than `maxCapPaise`. Nothing when the policy is off or nothing is owed.
 */
export function computeLateFee({ policy, dueDate, balancePaise, asOf }) {
  if (!policy?.enabled || !dueDate || balancePaise <= 0) return { daysLate: 0, lateFeePaise: 0 };
  const late = daysBetween(dueDate, asOf) - policy.graceDays;
  if (!Number.isFinite(late)) return { daysLate: 0, lateFeePaise: 0 };
  const daysLate = Math.max(0, late);
  return { daysLate, lateFeePaise: Math.min(daysLate * policy.perDayPaise, policy.maxCapPaise) };
}
