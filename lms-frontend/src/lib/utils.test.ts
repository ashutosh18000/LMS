import { describe, it, expect } from 'vitest';
import {
  formatEmploymentTypeLabel,
  formatRoundedBalance,
} from './utils';

describe('frontend balance and employment type utils', () => {
  it('rounds fractional balances to 1 decimal place for display', () => {
    expect(formatRoundedBalance(0.83)).toBe('0.8');
    expect(formatRoundedBalance('1.25')).toBe('1.3');
    expect(formatRoundedBalance('5.00')).toBe('5');
    expect(formatRoundedBalance(0)).toBe('0');
    expect(formatRoundedBalance(null)).toBe('—');
  });

  it('formats employment type labels', () => {
    expect(formatEmploymentTypeLabel('intern')).toBe('Intern');
    expect(formatEmploymentTypeLabel('probation')).toBe('Probation');
    expect(formatEmploymentTypeLabel('permanent')).toBe('Permanent');
  });
});
