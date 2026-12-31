import { describe, expect, it } from 'vitest';
import { percentOf, prorate, splitAnnual, sum } from '../src/lib/money.js';

describe('splitAnnual (ADR-008)', () => {
  it('splits whole rupees so the parts add up exactly, extra rupees going to the first months', () => {
    const parts = splitAnnual(250_000); // ₹2,500
    expect(parts).toEqual([20_900, 20_900, 20_900, 20_900, 20_800, 20_800, 20_800, 20_800, 20_800, 20_800, 20_800, 20_800]);
    expect(sum(parts)).toBe(250_000);
  });

  it('is exact for an even split and for amounts that are not whole rupees', () => {
    expect(splitAnnual(120_000)).toEqual(Array(12).fill(10_000));
    const odd = splitAnnual(250_050);
    expect(sum(odd)).toBe(250_050);
    expect(Math.max(...odd) - Math.min(...odd)).toBeLessThanOrEqual(1);
  });

  it('adds up for every annual amount from ₹1 to ₹5,000', () => {
    for (let rupees = 1; rupees <= 5000; rupees += 1) expect(sum(splitAnnual(rupees * 100))).toBe(rupees * 100);
  });
});

describe('percentOf and prorate', () => {
  it('rounds to whole rupees for whole-rupee amounts', () => {
    expect(percentOf(100_000, 1250)).toBe(12_500); // 12.5% of ₹1,000
    expect(percentOf(33_300, 1000)).toBe(3_300); // 10% of ₹333 → ₹33
    expect(prorate(300_000, 10, 30)).toBe(100_000);
    expect(prorate(100_000, 1, 3)).toBe(33_300);
  });
});
