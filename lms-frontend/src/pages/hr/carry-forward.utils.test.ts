import { describe, it, expect } from 'vitest';
import {
  buildCarryForwardPayload,
  calculateLapsedDays,
  deriveToYear,
  formatLeaveDays,
  summarizeCarryForwardPreview,
  summarizeCarryForwardRun,
} from './carry-forward.utils';

describe('carry-forward utils', () => {
  it('derives toYear as fromYear + 1 for valid integers', () => {
    expect(deriveToYear(2025)).toBe(2026);
    expect(deriveToYear(2026)).toBe(2027);
    expect(deriveToYear(2025.5)).toBeNull();
    expect(deriveToYear(Number.NaN)).toBeNull();
  });

  it('builds payload with only fromYear (never sends toYear)', () => {
    const payload = buildCarryForwardPayload(2025);
    expect(payload).toEqual({ fromYear: 2025 });
    expect(Object.keys(payload)).toEqual(['fromYear']);
  });

  it('computes lapsed days accurately without negative or floating-point drift', () => {
    expect(calculateLapsedDays('8', '5')).toBe(3);
    expect(calculateLapsedDays('4.5', '4.5')).toBe(0);
    expect(calculateLapsedDays('3', '5')).toBe(0);
    expect(calculateLapsedDays('7.3', '5.1')).toBe(2.2);
  });

  it('formats leave days cleanly', () => {
    expect(formatLeaveDays('5')).toBe('5');
    expect(formatLeaveDays('5.0')).toBe('5');
    expect(formatLeaveDays('2.5')).toBe('2.5');
    expect(formatLeaveDays(0)).toBe('0');
  });

  it('summarizes preview items accurately', () => {
    const summary = summarizeCarryForwardPreview([
      {
        userId: 'u1',
        name: 'Alice',
        leaveTypeId: 'lt1',
        typeName: 'Paid Leave',
        available: '8',
        carryForwardMax: '5',
        carry: '5',
      },
      {
        userId: 'u2',
        name: 'Bob',
        leaveTypeId: 'lt1',
        typeName: 'Paid Leave',
        available: '3.5',
        carryForwardMax: '5',
        carry: '3.5',
        skippedReason: 'toYear allocation missing',
      },
    ]);

    expect(summary).toEqual({
      recordCount: 2,
      positiveCarryCount: 2,
      missingAllocationCount: 1,
      totalAvailable: 11.5,
      totalCarry: 8.5,
      totalLapsed: 3,
    });
  });

  it('formats execution summary with changed balance count and total days', () => {
    expect(
      summarizeCarryForwardRun({
        message: 'Carry-forward executed successfully',
        fromYear: 2025,
        toYear: 2026,
        totalRows: 1,
        totalDays: '5',
      }),
    ).toBe('Carry-forward completed for 2025 -> 2026. Updated 1 balance (5 days carried forward).');

    expect(
      summarizeCarryForwardRun({
        message: 'Carry-forward executed successfully',
        fromYear: 2025,
        toYear: 2026,
        totalRows: 3,
        totalDays: '12.5',
      }),
    ).toBe('Carry-forward completed for 2025 -> 2026. Updated 3 balances (12.5 days carried forward).');
  });
});
