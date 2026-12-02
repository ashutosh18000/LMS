import type {
  CarryForwardPreviewItem,
  CarryForwardRequestPayload,
  CarryForwardRunResponse,
} from '../../types/api';

/**
 * Derives the destination financial year from the source year (always fromYear + 1).
 */
export function deriveToYear(fromYear: number): number | null {
  if (!Number.isInteger(fromYear)) {
    return null;
  }
  return fromYear + 1;
}

/**
 * Builds the request payload matching backend CarryForwardDto ({ fromYear }).
 */
export function buildCarryForwardPayload(fromYear: number): CarryForwardRequestPayload {
  return { fromYear };
}

/**
 * Calculates days that will lapse (expire) because of the carry-forward cap.
 */
export function calculateLapsedDays(
  available: string | number | null | undefined,
  carry: string | number | null | undefined,
): number {
  const availNum = Number(available ?? 0);
  const carryNum = Number(carry ?? 0);
  if (!Number.isFinite(availNum) || !Number.isFinite(carryNum)) {
    return 0;
  }
  const diff = Math.max(0, availNum - carryNum);
  return Math.round(diff * 10) / 10;
}

/**
 * Formats leave day counts cleanly (e.g. 5 -> "5", 2.5 -> "2.5").
 */
export function formatLeaveDays(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) {
    return '0';
  }
  const rounded = Math.round(num * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Summarizes preview totals across all preview rows.
 */
export function summarizeCarryForwardPreview(items: CarryForwardPreviewItem[]) {
  let totalAvailable = 0;
  let totalCarry = 0;
  let totalLapsed = 0;
  let missingAllocationCount = 0;
  let positiveCarryCount = 0;

  for (const item of items) {
    const avail = Number(item.available ?? 0);
    const carry = Number(item.carry ?? 0);
    const lapsed = calculateLapsedDays(avail, carry);

    if (Number.isFinite(avail)) totalAvailable += avail;
    if (Number.isFinite(carry)) {
      totalCarry += carry;
      if (carry > 0) positiveCarryCount++;
    }
    totalLapsed += lapsed;
    if (item.skippedReason) missingAllocationCount++;
  }

  return {
    recordCount: items.length,
    positiveCarryCount,
    missingAllocationCount,
    totalAvailable: Math.round(totalAvailable * 10) / 10,
    totalCarry: Math.round(totalCarry * 10) / 10,
    totalLapsed: Math.round(totalLapsed * 10) / 10,
  };
}

/**
 * Builds a concise summary message from a successful carry-forward run response.
 */
export function summarizeCarryForwardRun(data: CarryForwardRunResponse): string {
  const changedCount = data.totalRows ?? 0;
  const totalDays = formatLeaveDays(data.totalDays);
  const recordWord = changedCount === 1 ? 'balance' : 'balances';
  const dayWord = Number(totalDays) === 1 ? 'day' : 'days';
  return `Carry-forward completed for ${data.fromYear} -> ${data.toYear}. Updated ${changedCount} ${recordWord} (${totalDays} ${dayWord} carried forward).`;
}
