import { EmploymentType, Prisma } from '@prisma/client';

export interface LeaveTypePolicyInput {
  employmentType: EmploymentType;
  eligible: boolean;
  daysPerYear: Prisma.Decimal | number | string | null;
}

export interface LeaveTypeQuotaInput {
  daysPerYear: Prisma.Decimal | number | string | null;
  policies?: LeaveTypePolicyInput[];
}

export interface ResolvedLeaveQuota {
  eligible: boolean;
  daysPerYear: Prisma.Decimal | null;
}

export interface PriorAccrualMonth {
  monthIndex: number;
  amount: number;
  quota: number;
}

/**
 * Single source of truth for resolving leave eligibility and annual quota
 * for a given user's employmentType and leave type policies.
 * Defaults to { eligible: true, daysPerYear: leaveType.daysPerYear } when no policy row exists.
 */
export function getQuotaFor(
  user: { employmentType: EmploymentType },
  leaveType: LeaveTypeQuotaInput,
): ResolvedLeaveQuota {
  const policy = leaveType.policies?.find(
    (p) => p.employmentType === user.employmentType,
  );

  if (policy) {
    if (!policy.eligible) {
      return { eligible: false, daysPerYear: null };
    }
    const effectiveDays =
      policy.daysPerYear !== null && policy.daysPerYear !== undefined
        ? new Prisma.Decimal(policy.daysPerYear)
        : leaveType.daysPerYear !== null && leaveType.daysPerYear !== undefined
          ? new Prisma.Decimal(leaveType.daysPerYear)
          : null;
    return { eligible: true, daysPerYear: effectiveDays };
  }

  const defaultDays =
    leaveType.daysPerYear !== null && leaveType.daysPerYear !== undefined
      ? new Prisma.Decimal(leaveType.daysPerYear)
      : null;

  return { eligible: true, daysPerYear: defaultDays };
}

/**
 * Rounds a numeric value to 2 decimal places (used for exact monthly accrual storage).
 */
export function roundTo2Decimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Rounds a numeric value to 1 decimal place (used for displaying fractional balances).
 */
export function roundTo1Decimal(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

/**
 * Rounds a positive value to the nearest 0.5 day unit (half-up).
 */
export function roundToHalf(value: number): number {
  if (value <= 0) {
    return 0;
  }
  return Math.floor(value * 2 + 0.5) / 2;
}

/**
 * Computes the monthly accrual credit for `monthIndex` (1..12).
 * - Months 1..11: roundTo2Decimals(currentQuota / 12)
 * - Month 12: remainder to match exact annual/pro-rata total of active months.
 */
export function calculateMonthlyCredit(params: {
  monthIndex: number;
  currentQuota: number;
  priorMonths?: PriorAccrualMonth[];
}): number {
  const { monthIndex, currentQuota, priorMonths = [] } = params;
  if (currentQuota <= 0) {
    if (monthIndex < 12) {
      return 0;
    }
  }

  if (monthIndex < 12) {
    return Math.max(0, roundTo2Decimals(currentQuota / 12));
  }

  const totalQuotaSum =
    priorMonths.reduce((sum, m) => sum + m.quota, 0) + Math.max(0, currentQuota);
  const expectedYearTotal = roundTo2Decimals(totalQuotaSum / 12);
  const priorAccrued = roundTo2Decimals(
    priorMonths.reduce((sum, m) => sum + m.amount, 0),
  );
  const remainder = roundTo2Decimals(expectedYearTotal - priorAccrued);

  return Math.max(0, remainder);
}
