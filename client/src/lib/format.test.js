import { describe, expect, it } from 'vitest';
import { formatINR, initials } from './format';

describe('formatINR', () => {
  it('uses Indian lakh/crore grouping from paise', () => {
    expect(formatINR(143755400)).toBe('₹14,37,554');
    expect(formatINR(275967000)).toBe('₹27,59,670');
    expect(formatINR(0)).toBe('₹0');
  });

  it('shows paise only when present', () => {
    expect(formatINR(20833)).toBe('₹208.33');
  });

  it('refuses non-integer amounts instead of guessing', () => {
    expect(formatINR(10.5)).toBe('—');
    expect(formatINR('100')).toBe('—');
  });
});

describe('initials', () => {
  it('builds a monogram', () => {
    expect(initials('School Three')).toBe('ST');
    expect(initials('Alpha Public School')).toBe('AS');
    expect(initials('')).toBe('?');
  });
});
