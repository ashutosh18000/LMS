import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AccrualMode,
  EmploymentType,
  OrgStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { ClockService } from '../common/services/clock.service';
import { LeaveYearService } from './leave-year.service';
import {
  calculateMonthlyCredit,
  getQuotaFor,
  PriorAccrualMonth,
  roundTo2Decimals,
} from './leave-policy.util';

export const ACCRUAL_ELIGIBLE_ROLES: Role[] = [
  Role.staff,
  Role.manager,
  Role.hr_admin,
  Role.org_owner,
];

export interface AccrualUserResult {
  creditsCreated: number;
  totalCreditedDays: number;
  leaveYear?: number;
  monthIndex?: number;
}

export interface AccrualOrgResult {
  orgId: string;
  leaveYear: number;
  monthIndex: number;
  usersProcessed: number;
  creditsCreated: number;
  totalCreditedDays: number;
}

@Injectable()
export class AccrualService {
  private readonly logger = new Logger(AccrualService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly leaveYearService: LeaveYearService,
    private readonly clockService: ClockService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Acquires the per-user advisory lock used to serialize accrual catch-ups
   * and employment type transitions.
   */
  async acquireUserAccrualLock(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended('accrual:' || ${userId}, 0::bigint))`,
    );
  }

  /**
   * Runs idempotent monthly accrual catch-up for a single user up to `asOf` (defaults to org today).
   */
  async runForUser(userId: string, asOf?: string): Promise<AccrualUserResult> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        orgId: true,
        active: true,
        role: true,
        organization: { select: { timezone: true, status: true } },
      },
    });

    if (
      !user ||
      !user.active ||
      !user.orgId ||
      !user.organization ||
      user.organization.status !== OrgStatus.active ||
      !ACCRUAL_ELIGIBLE_ROLES.includes(user.role)
    ) {
      return { creditsCreated: 0, totalCreditedDays: 0 };
    }

    const effectiveAsOf =
      asOf ?? this.clockService.today(user.organization.timezone);

    return this.prisma.$transaction(async (tx) => {
      await this.acquireUserAccrualLock(tx, userId);
      return this.runForUserInTx(tx, userId, effectiveAsOf);
    });
  }

  /**
   * Runs idempotent monthly accrual catch-up inside an existing transaction.
   * Caller MUST already hold `acquireUserAccrualLock(tx, userId)`.
   *
   * When `options.settleIneligibleMonths` is true (used right before employmentType transition),
   * past months up to `currentMonthIndex` where the old employmentType was ineligible are recorded
   * with amount = 0 in LeaveAccrual so switching to an eligible type does not retroactively credit them.
   */
  async runForUserInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    asOfDateStr: string,
    options?: { settleIneligibleMonths?: boolean },
  ): Promise<AccrualUserResult> {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        orgId: true,
        active: true,
        role: true,
        employmentType: true,
        joinedOn: true,
        joiningDate: true,
        organization: {
          select: {
            timezone: true,
            financialYearStartMonth: true,
            status: true,
          },
        },
      },
    });

    if (
      !user ||
      !user.active ||
      !user.orgId ||
      !user.organization ||
      user.organization.status !== OrgStatus.active ||
      !ACCRUAL_ELIGIBLE_ROLES.includes(user.role)
    ) {
      return { creditsCreated: 0, totalCreditedDays: 0 };
    }

    const startMonth = user.organization.financialYearStartMonth;
    const leaveYear = this.leaveYearService.leaveYearOf(asOfDateStr, startMonth);
    const currentMonthIndex = this.leaveYearService.monthIndexOf(
      asOfDateStr,
      startMonth,
    );

    const startMonthIndex = this.leaveYearService.accrualStartMonthIndex(
      user.joinedOn,
      leaveYear,
      startMonth,
    );

    if (startMonthIndex === null || startMonthIndex > currentMonthIndex) {
      return {
        creditsCreated: 0,
        totalCreditedDays: 0,
        leaveYear,
        monthIndex: currentMonthIndex,
      };
    }

    const monthlyLeaveTypes = await tx.leaveType.findMany({
      where: {
        orgId: user.orgId,
        active: true,
        deductsBalance: true,
        isWfh: false,
        accrualMode: AccrualMode.monthly,
      },
      include: { policies: true },
      orderBy: { name: 'asc' },
    });

    if (monthlyLeaveTypes.length === 0) {
      return {
        creditsCreated: 0,
        totalCreditedDays: 0,
        leaveYear,
        monthIndex: currentMonthIndex,
      };
    }

    const typeIds = monthlyLeaveTypes.map((lt) => lt.id);
    const existingAccruals = await tx.leaveAccrual.findMany({
      where: {
        userId: user.id,
        leaveYear,
        leaveTypeId: { in: typeIds },
      },
      orderBy: { monthIndex: 'asc' },
    });

    const accrualsByType = new Map<
      string,
      Map<number, { amount: number; employmentType: EmploymentType }>
    >();
    for (const acc of existingAccruals) {
      const mMap =
        accrualsByType.get(acc.leaveTypeId) ??
        new Map<number, { amount: number; employmentType: EmploymentType }>();
      mMap.set(acc.monthIndex, {
        amount: Number(acc.amount),
        employmentType: acc.employmentType,
      });
      accrualsByType.set(acc.leaveTypeId, mMap);
    }

    let creditsCreated = 0;
    let totalCreditedDays = 0;

    for (const lt of monthlyLeaveTypes) {
      const currentQuota = getQuotaFor(
        { employmentType: user.employmentType },
        lt,
      );
      const monthMap =
        accrualsByType.get(lt.id) ??
        new Map<number, { amount: number; employmentType: EmploymentType }>();

      const settleZero =
        options?.settleIneligibleMonths === true &&
        (!currentQuota.eligible || currentQuota.daysPerYear === null);

      if (!currentQuota.eligible || currentQuota.daysPerYear === null) {
        if (!settleZero) {
          continue;
        }
      }

      for (let m = startMonthIndex; m <= currentMonthIndex; m++) {
        if (monthMap.has(m)) {
          continue;
        }

        let amountNum = 0;
        if (currentQuota.eligible && currentQuota.daysPerYear !== null) {
          const currentQuotaNum = Number(currentQuota.daysPerYear);
          const priorMonths: PriorAccrualMonth[] = [];
          if (m === 12) {
            for (const [prevMonth, prevRow] of monthMap.entries()) {
              if (prevMonth < 12) {
                const prevQuota = getQuotaFor(
                  { employmentType: prevRow.employmentType },
                  lt,
                );
                const prevQuotaNum =
                  prevQuota.eligible && prevQuota.daysPerYear !== null
                    ? Number(prevQuota.daysPerYear)
                    : 0;
                priorMonths.push({
                  monthIndex: prevMonth,
                  amount: prevRow.amount,
                  quota: prevQuotaNum,
                });
              }
            }
          }

          amountNum = calculateMonthlyCredit({
            monthIndex: m,
            currentQuota: currentQuotaNum,
            priorMonths,
          });
        }

        const amountDecimal = new Prisma.Decimal(amountNum.toFixed(2));
        const ledgerId = randomUUID();

        // Atomic P2002-safe insert: ON CONFLICT DO NOTHING ensures no duplicate credits
        // and never aborts the active PostgreSQL transaction.
        const inserted = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          INSERT INTO "LeaveAccrual" (
            "id", "orgId", "userId", "leaveTypeId", "leaveYear", "monthIndex", "amount", "employmentType", "createdAt"
          ) VALUES (
            ${ledgerId},
            ${user.orgId},
            ${user.id},
            ${lt.id},
            ${leaveYear},
            ${m},
            ${amountDecimal},
            ${user.employmentType}::"EmploymentType",
            NOW()
          )
          ON CONFLICT ("userId", "leaveTypeId", "leaveYear", "monthIndex") DO NOTHING
          RETURNING "id";
        `);

        if (inserted.length === 0) {
          continue;
        }

        monthMap.set(m, {
          amount: amountNum,
          employmentType: user.employmentType,
        });

        // Do not create a LeaveBalance row when settling ineligible months
        if (!currentQuota.eligible || currentQuota.daysPerYear === null) {
          continue;
        }

        creditsCreated++;
        totalCreditedDays = roundTo2Decimals(totalCreditedDays + amountNum);

        await tx.leaveBalance.upsert({
          where: {
            userId_leaveTypeId_year: {
              userId: user.id,
              leaveTypeId: lt.id,
              year: leaveYear,
            },
          },
          create: {
            orgId: user.orgId,
            userId: user.id,
            leaveTypeId: lt.id,
            year: leaveYear,
            allocated: amountDecimal,
            used: new Prisma.Decimal(0),
            pending: new Prisma.Decimal(0),
          },
          update: {
            allocated: { increment: amountDecimal },
          },
        });
      }
    }

    return {
      creditsCreated,
      totalCreditedDays,
      leaveYear,
      monthIndex: currentMonthIndex,
    };
  }

  /**
   * Runs idempotent monthly accrual catch-up for all active balance-eligible users in an organization.
   */
  async runForOrg(
    orgId: string,
    asOf?: string,
    actorId?: string,
  ): Promise<AccrualOrgResult> {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        timezone: true,
        financialYearStartMonth: true,
        status: true,
      },
    });

    if (!org) {
      throw new NotFoundException('Organization not found');
    }

    const effectiveAsOf = asOf ?? this.clockService.today(org.timezone);
    const leaveYear = this.leaveYearService.leaveYearOf(
      effectiveAsOf,
      org.financialYearStartMonth,
    );
    const monthIndex = this.leaveYearService.monthIndexOf(
      effectiveAsOf,
      org.financialYearStartMonth,
    );

    const users = await this.prisma.user.findMany({
      where: {
        orgId,
        active: true,
        role: { in: ACCRUAL_ELIGIBLE_ROLES },
      },
      select: { id: true },
    });

    let creditsCreated = 0;
    let totalCreditedDays = 0;

    for (const u of users) {
      const res = await this.runForUser(u.id, effectiveAsOf);
      creditsCreated += res.creditsCreated;
      totalCreditedDays = roundTo2Decimals(
        totalCreditedDays + res.totalCreditedDays,
      );
    }

    if (actorId) {
      await this.auditService.log({
        orgId,
        actorId,
        action: AuditAction.MONTHLY_ACCRUAL_RUN,
        reason: `Monthly accrual catch-up executed for ${effectiveAsOf}`,
        metadata: {
          asOf: effectiveAsOf,
          leaveYear,
          monthIndex,
          usersProcessed: users.length,
          creditsCreated,
          totalCreditedDays,
        },
      });
    }

    return {
      orgId,
      leaveYear,
      monthIndex,
      usersProcessed: users.length,
      creditsCreated,
      totalCreditedDays,
    };
  }
}
