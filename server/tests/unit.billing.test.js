import { describe, expect, it } from 'vitest';
import { computeLateFee, daysBetween, daysInMonth, lastPeriodOf, periodIndex, periodsBetween } from '../src/lib/billing.js';
import { splitAnnual } from '../src/lib/money.js';
import { planInvoice, totalsFor } from '../src/modules/fees/generation.service.js';

describe('billing periods', () => {
  it('lists months inclusively across a year end and indexes them from the session start', () => {
    expect(periodsBetween('2026-11', '2027-03')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03']);
    expect(periodsBetween('2026-04', '2026-04')).toEqual(['2026-04']);
    expect(periodIndex('2026-04', '2026-04')).toBe(0);
    expect(periodIndex('2026-04', '2027-03')).toBe(11);
    expect(lastPeriodOf('2026-04')).toBe('2027-03');
    expect(daysInMonth('2027-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysBetween('2026-04-10', '2026-04-25')).toBe(15);
  });
});

describe('late fee (Q-08)', () => {
  const policy = { enabled: true, perDayPaise: 1000, graceDays: 3, maxCapPaise: 5000 };
  const base = { policy, dueDate: '2026-04-10', balancePaise: 100000 };

  it('charges nothing inside the grace period and counts days after it', () => {
    expect(computeLateFee({ ...base, asOf: '2026-04-10' })).toEqual({ daysLate: 0, lateFeePaise: 0 });
    expect(computeLateFee({ ...base, asOf: '2026-04-13' })).toEqual({ daysLate: 0, lateFeePaise: 0 });
    expect(computeLateFee({ ...base, asOf: '2026-04-15' })).toEqual({ daysLate: 2, lateFeePaise: 2000 });
  });

  it('never exceeds the cap', () => {
    expect(computeLateFee({ ...base, asOf: '2026-04-16' })).toEqual({ daysLate: 3, lateFeePaise: 3000 });
    expect(computeLateFee({ ...base, asOf: '2026-12-31' }).lateFeePaise).toBe(5000);
  });

  it('is zero for an impossible due date instead of NaN', () => {
    expect(computeLateFee({ ...base, dueDate: '2026-13-45', asOf: '2026-12-31' })).toEqual({ daysLate: 0, lateFeePaise: 0 });
  });

  it('is zero for an impossible due date instead of NaN', () => {
    expect(computeLateFee({ ...base, dueDate: '2026-13-45', asOf: '2026-12-31' })).toEqual({ daysLate: 0, lateFeePaise: 0 });
  });

  it('is zero when disabled, when nothing is owed, or before the due date', () => {
    expect(computeLateFee({ ...base, policy: { ...policy, enabled: false }, asOf: '2026-12-31' }).lateFeePaise).toBe(0);
    expect(computeLateFee({ ...base, balancePaise: 0, asOf: '2026-12-31' }).lateFeePaise).toBe(0);
    expect(computeLateFee({ ...base, asOf: '2026-04-01' }).lateFeePaise).toBe(0);
  });
});

const head = (id) => ({ feeHeadId: id, headName: id });
const structure = {
  items: [
    { ...head('tuition'), amountPaise: 100000, spread: false, installmentsPaise: Array(12).fill(100000) },
    { ...head('lab'), amountPaise: 250000, spread: true, installmentsPaise: splitAnnual(250000) },
    { ...head('bus'), isTransport: true, isOptional: true, amountPaise: 80000, spread: false, installmentsPaise: Array(12).fill(80000) },
    { ...head('discount'), newAdmissionConcessionOnly: true, percentBp: 1000, amountPaise: 0, installmentsPaise: [] },
  ],
};
const policies = (defaultPolicy = 'FULL_ANNUAL', headOverrides = []) => ({ lateFee: { enabled: false }, midSessionAdmission: { defaultPolicy, headOverrides } });
const plan = (over) => planInvoice({ structure, sessionStartPeriod: '2026-04', policies: policies(), newAdmission: false, student: { admissionDate: '2025-04-01', transport: { uses: false } }, period: '2026-04', ...over });
const amounts = (p) => Object.fromEntries(p.lines.map((l) => [l.headName, l.amountPaise]));

describe('planInvoice', () => {
  it('bills the month from the exact installments and leaves out transport for non-users', () => {
    expect(amounts(plan({ period: '2026-04' }))).toEqual({ tuition: 100000, lab: 20900 });
    expect(amounts(plan({ period: '2026-12' }))).toEqual({ tuition: 100000, lab: 20800 });
  });

  it('uses the student transport fee, falling back to the structure amount', () => {
    expect(amounts(plan({ student: { admissionDate: '2025-04-01', transport: { uses: true, monthlyFeePaise: 90000 } } })).bus).toBe(90000);
    expect(amounts(plan({ student: { admissionDate: '2025-04-01', transport: { uses: true } } })).bus).toBe(80000);
  });

  it('skips excluded heads (single-student regeneration without transport)', () => {
    const p = plan({ student: { admissionDate: '2025-04-01', transport: { uses: true, monthlyFeePaise: 90000 } }, excludedHeadIds: new Set(['bus']) });
    expect(amounts(p)).toEqual({ tuition: 100000, lab: 20900 });
  });

  it('turns the new-admission concession into an entry, never a lower price (percent of the charges, rounded to the rupee)', () => {
    const p = plan({ newAdmission: true, student: { admissionDate: '2026-04-05', transport: { uses: false } } });
    expect(p.concessions).toEqual([{ headId: 'discount', headName: 'discount', amountPaise: 12100, percentBp: 1000 }]);
    expect(totalsFor(p.lines, p.concessions)).toMatchObject({ grossPaise: 120900, concessionPaise: 12100, netPaise: 108800, balancePaise: 108800, status: 'UNPAID' });
    expect(plan({ newAdmission: false }).concessions).toEqual([]);
  });

  it('caps a flat concession at the charges so a bill never goes negative', () => {
    const flat = { items: [structure.items[0], { ...head('waiver'), newAdmissionConcessionOnly: true, amountPaise: 500000, spread: false, installmentsPaise: Array(12).fill(500000) }] };
    const p = plan({ structure: flat, newAdmission: true });
    expect(p.concessions[0].amountPaise).toBe(100000);
    expect(totalsFor(p.lines, p.concessions)).toMatchObject({ netPaise: 0, balancePaise: 0, status: 'PAID' });
  });

  describe('mid-session admission on 16 Aug 2026 (Q-09)', () => {
    const student = { admissionDate: '2026-08-16', transport: { uses: false } };
    const mid = (period, policy, headOverrides) => plan({ period, student, newAdmission: true, policies: policies(policy, headOverrides) });

    it('FULL_ANNUAL bills every month of the session', () => {
      expect(amounts(mid('2026-04', 'FULL_ANNUAL'))).toEqual({ tuition: 100000, lab: 20900 });
      expect(amounts(mid('2026-08', 'FULL_ANNUAL')).tuition).toBe(100000);
    });

    it('REMAINING_MONTHS bills nothing before the admission month and the full month after', () => {
      expect(mid('2026-07', 'REMAINING_MONTHS')).toBeNull();
      expect(amounts(mid('2026-08', 'REMAINING_MONTHS'))).toEqual({ tuition: 100000, lab: 20800 });
    });

    it('PRORATED charges the admission month by days, but spread heads in full', () => {
      expect(mid('2026-07', 'PRORATED')).toBeNull();
      expect(amounts(mid('2026-08', 'PRORATED'))).toEqual({ tuition: 51600, lab: 20800 }); // 16 of 31 days
      expect(amounts(mid('2026-09', 'PRORATED')).tuition).toBe(100000);
    });

    it('lets one head follow a different policy than the school default', () => {
      const overrides = [{ feeHeadId: 'lab', policy: 'FULL_ANNUAL' }];
      expect(amounts(mid('2026-04', 'REMAINING_MONTHS', overrides))).toEqual({ lab: 20900 });
    });

    it('does not treat a student admitted in the first month, or in an earlier session, as mid-session', () => {
      expect(amounts(plan({ student: { admissionDate: '2026-04-20', transport: { uses: false } }, newAdmission: true, policies: policies('REMAINING_MONTHS') }))).toEqual({ tuition: 100000, lab: 20900 });
      expect(amounts(plan({ student: { admissionDate: '2025-08-16', transport: { uses: false } }, newAdmission: false, policies: policies('REMAINING_MONTHS') }))).toEqual({ tuition: 100000, lab: 20900 });
    });
  });
});
