import { EmploymentType, Prisma } from '@prisma/client';
import { LeaveYearService } from '../src/balances/leave-year.service';
import {
  calculateMonthlyCredit,
  getQuotaFor,
  roundTo1Decimal,
  roundTo2Decimals,
  roundToHalf,
} from '../src/balances/leave-policy.util';
import { ClockService } from '../src/common/services/clock.service';

describe('Leave Policy & Monthly Accrual Math (Unit Tests)', () => {
  const leaveYearService = new LeaveYearService();
  const clockService = new ClockService();

  afterEach(() => {
    clockService.setFixedToday(null);
  });

  function simulateAnnualAccrual(params: {
    joinedOn: string;
    leaveYear: number;
    startMonth: number;
    quotaByMonth: (monthIndex: number) => { eligible: boolean; quota: number };
  }) {
    const startIdx = leaveYearService.accrualStartMonthIndex(
      params.joinedOn,
      params.leaveYear,
      params.startMonth,
    );
    if (startIdx === null) {
      return {
        startIdx: null,
        credits: [] as Array<{ monthIndex: number; amount: number; quota: number }>,
        total: 0,
      };
    }

    const credits: Array<{ monthIndex: number; amount: number; quota: number }> = [];
    for (let m = startIdx; m <= 12; m++) {
      const { eligible, quota } = params.quotaByMonth(m);
      if (!eligible) continue;

      const amount = calculateMonthlyCredit({
        monthIndex: m,
        currentQuota: quota,
        priorMonths: credits,
      });
      credits.push({ monthIndex: m, amount, quota });
    }

    const total = roundTo2Decimals(
      credits.reduce((sum, c) => sum + c.amount, 0),
    );
    return { startIdx, credits, total };
  }

  describe('getQuotaFor', () => {
    const leaveType = {
      daysPerYear: new Prisma.Decimal(12),
      policies: [
        {
          employmentType: EmploymentType.intern,
          eligible: false,
          daysPerYear: null,
        },
        {
          employmentType: EmploymentType.probation,
          eligible: true,
          daysPerYear: new Prisma.Decimal(6),
        },
      ],
    };

    it('defaults to eligible=true and leaveType.daysPerYear when no policy row exists', () => {
      const permanentQuota = getQuotaFor(
        { employmentType: EmploymentType.permanent },
        leaveType,
      );
      expect(permanentQuota.eligible).toBe(true);
      expect(permanentQuota.daysPerYear?.toNumber()).toBe(12);

      const noPoliciesQuota = getQuotaFor(
        { employmentType: EmploymentType.intern },
        { daysPerYear: new Prisma.Decimal(15) },
      );
      expect(noPoliciesQuota.eligible).toBe(true);
      expect(noPoliciesQuota.daysPerYear?.toNumber()).toBe(15);
    });

    it('returns eligible=false and daysPerYear=null when policy marks ineligible', () => {
      const internQuota = getQuotaFor(
        { employmentType: EmploymentType.intern },
        leaveType,
      );
      expect(internQuota.eligible).toBe(false);
      expect(internQuota.daysPerYear).toBeNull();
    });

    it('returns policy daysPerYear override, or falls back to leaveType.daysPerYear when policy.daysPerYear is null', () => {
      const probationQuota = getQuotaFor(
        { employmentType: EmploymentType.probation },
        leaveType,
      );
      expect(probationQuota.eligible).toBe(true);
      expect(probationQuota.daysPerYear?.toNumber()).toBe(6);

      const fallbackType = {
        daysPerYear: new Prisma.Decimal(18),
        policies: [
          {
            employmentType: EmploymentType.probation,
            eligible: true,
            daysPerYear: null,
          },
        ],
      };
      const fallbackQuota = getQuotaFor(
        { employmentType: EmploymentType.probation },
        fallbackType,
      );
      expect(fallbackQuota.eligible).toBe(true);
      expect(fallbackQuota.daysPerYear?.toNumber()).toBe(18);
    });

    it('preserves 0 when policy daysPerYear override is 0', () => {
      const zeroQuota = getQuotaFor(
        { employmentType: EmploymentType.probation },
        {
          daysPerYear: new Prisma.Decimal(12),
          policies: [
            {
              employmentType: EmploymentType.probation,
              eligible: true,
              daysPerYear: new Prisma.Decimal(0),
            },
          ],
        },
      );
      expect(zeroQuota.eligible).toBe(true);
      expect(zeroQuota.daysPerYear?.toNumber()).toBe(0);
    });
  });

  describe('Monthly credit math (12, 15, 10 days & year-end total)', () => {
    it('accrues exact 1.00/month for 12 days and totals 12.00 at year end', () => {
      const res = simulateAnnualAccrual({
        joinedOn: '2026-04-01',
        leaveYear: 2026,
        startMonth: 4,
        quotaByMonth: () => ({ eligible: true, quota: 12 }),
      });
      expect(res.credits).toHaveLength(12);
      expect(res.credits.every((c) => c.amount === 1)).toBe(true);
      expect(res.total).toBe(12);
    });

    it('accrues exact 1.25/month for 15 days and totals 15.00 at year end', () => {
      const res = simulateAnnualAccrual({
        joinedOn: '2026-04-01',
        leaveYear: 2026,
        startMonth: 4,
        quotaByMonth: () => ({ eligible: true, quota: 15 }),
      });
      expect(res.credits).toHaveLength(12);
      expect(res.credits.every((c) => c.amount === 1.25)).toBe(true);
      expect(res.total).toBe(15);
    });

    it('accrues 0.83 for months 1..11 and 0.87 remainder in month 12 for 10 days', () => {
      const res = simulateAnnualAccrual({
        joinedOn: '2026-04-01',
        leaveYear: 2026,
        startMonth: 4,
        quotaByMonth: () => ({ eligible: true, quota: 10 }),
      });
      expect(res.credits).toHaveLength(12);
      for (let i = 0; i < 11; i++) {
        expect(res.credits[i].amount).toBe(0.83);
      }
      expect(res.credits[11].amount).toBe(0.87);
      expect(res.total).toBe(10);
    });

    it('adjusts credits cleanly after mid-year quota change', () => {
      // Months 1..6: probation (6 days -> 0.50/mo = 3.00)
      // Months 7..12: permanent (10 days -> 0.83/mo for 7..11, 0.85 for month 12)
      // Expected total: (6*6 + 6*10)/12 = 8.00
      const res = simulateAnnualAccrual({
        joinedOn: '2026-04-01',
        leaveYear: 2026,
        startMonth: 4,
        quotaByMonth: (m) => ({
          eligible: true,
          quota: m <= 6 ? 6 : 10,
        }),
      });
      expect(res.credits.slice(0, 6).every((c) => c.amount === 0.5)).toBe(true);
      expect(res.credits.slice(6, 11).every((c) => c.amount === 0.83)).toBe(true);
      expect(res.credits[11].amount).toBe(0.85);
      expect(res.total).toBe(8);
    });
  });

  describe('Pro-rata joiner rules (1st, 15th, 16th, December) & leave year start months (April, July)', () => {
    it('includes joining month when joined on 1st or 15th, excludes when joined on 16th (April start)', () => {
      expect(leaveYearService.accrualStartMonthIndex('2026-04-01', 2026, 4)).toBe(1);
      expect(leaveYearService.accrualStartMonthIndex('2026-04-15', 2026, 4)).toBe(1);
      expect(leaveYearService.accrualStartMonthIndex('2026-04-16', 2026, 4)).toBe(2);

      // December in April-start year is monthIndex 9 (Apr=1..Dec=9)
      expect(leaveYearService.accrualStartMonthIndex('2026-12-01', 2026, 4)).toBe(9);
      expect(leaveYearService.accrualStartMonthIndex('2026-12-15', 2026, 4)).toBe(9);
      expect(leaveYearService.accrualStartMonthIndex('2026-12-16', 2026, 4)).toBe(10);

      // Joined Dec 15 -> 4 months (Dec, Jan, Feb, Mar) of 12 days = 4.00
      const dec15 = simulateAnnualAccrual({
        joinedOn: '2026-12-15',
        leaveYear: 2026,
        startMonth: 4,
        quotaByMonth: () => ({ eligible: true, quota: 12 }),
      });
      expect(dec15.credits).toHaveLength(4);
      expect(dec15.total).toBe(4);

      // Joined Dec 16 -> 3 months (Jan, Feb, Mar) of 12 days = 3.00
      const dec16 = simulateAnnualAccrual({
        joinedOn: '2026-12-16',
        leaveYear: 2026,
        startMonth: 4,
        quotaByMonth: () => ({ eligible: true, quota: 12 }),
      });
      expect(dec16.credits).toHaveLength(3);
      expect(dec16.total).toBe(3);
    });

    it('handles July leave year start month and December joiners accurately', () => {
      // July start: Jul=1..Dec=6, Jan=7..Jun=12
      expect(leaveYearService.monthIndexOf('2026-07-01', 7)).toBe(1);
      expect(leaveYearService.monthIndexOf('2026-12-15', 7)).toBe(6);
      expect(leaveYearService.monthIndexOf('2027-01-01', 7)).toBe(7);
      expect(leaveYearService.monthIndexOf('2027-06-30', 7)).toBe(12);

      // Joined Dec 15 in July-start 2026 -> starts at month 6 (7 months left: Dec..Jun)
      expect(leaveYearService.accrualStartMonthIndex('2026-12-15', 2026, 7)).toBe(6);
      // Joined Dec 16 in July-start 2026 -> starts at month 7 (6 months left: Jan..Jun)
      expect(leaveYearService.accrualStartMonthIndex('2026-12-16', 2026, 7)).toBe(7);

      const julyDec16 = simulateAnnualAccrual({
        joinedOn: '2026-12-16',
        leaveYear: 2026,
        startMonth: 7,
        quotaByMonth: () => ({ eligible: true, quota: 10 }),
      });
      expect(julyDec16.credits).toHaveLength(6); // months 7..12
      expect(julyDec16.total).toBe(5); // exact 6/12 of 10
    });

    it('handles leave year boundaries accurately with fixed ClockService', () => {
      // April start: 2027-03-31 is still leaveYear 2026 month 12; 2027-04-01 is leaveYear 2027 month 1
      clockService.setFixedToday('2027-03-31');
      const marToday = clockService.today('Asia/Kolkata');
      expect(leaveYearService.leaveYearOf(marToday, 4)).toBe(2026);
      expect(leaveYearService.monthIndexOf(marToday, 4)).toBe(12);

      clockService.setFixedToday('2027-04-01');
      const aprToday = clockService.today('Asia/Kolkata');
      expect(leaveYearService.leaveYearOf(aprToday, 4)).toBe(2027);
      expect(leaveYearService.monthIndexOf(aprToday, 4)).toBe(1);

      // July start: 2027-06-30 is leaveYear 2026 month 12; 2027-07-01 is leaveYear 2027 month 1
      clockService.setFixedToday('2027-06-30');
      const junToday = clockService.today('Asia/Kolkata');
      expect(leaveYearService.leaveYearOf(junToday, 7)).toBe(2026);
      expect(leaveYearService.monthIndexOf(junToday, 7)).toBe(12);

      clockService.setFixedToday('2027-07-01');
      const julToday = clockService.today('Asia/Kolkata');
      expect(leaveYearService.leaveYearOf(julToday, 7)).toBe(2027);
      expect(leaveYearService.monthIndexOf(julToday, 7)).toBe(1);
    });

    it('rounds helpers cleanly', () => {
      expect(roundToHalf(2.25)).toBe(2.5);
      expect(roundToHalf(2.24)).toBe(2);
      expect(roundTo1Decimal(0.83)).toBe(0.8);
      expect(roundTo1Decimal(1.25)).toBe(1.3);
    });
  });
});
