import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccrualMode, EmploymentType, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { ClockService } from '../common/services/clock.service';
import { LeaveYearService } from '../balances/leave-year.service';
import { getQuotaFor } from '../balances/leave-policy.util';
import { CreateLeaveTypeDto } from './dto/create-leave-type.dto';
import { UpdateLeaveTypeDto } from './dto/update-leave-type.dto';
import { LeaveTypePolicyItemDto } from './dto/leave-type-policy-item.dto';

@Injectable()
export class LeaveTypesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly clockService: ClockService,
    private readonly leaveYearService: LeaveYearService,
  ) {}

  private normalizePolicies(
    policies: LeaveTypePolicyItemDto[] | undefined,
    data: { isWfh: boolean; deductsBalance: boolean },
  ): Array<{
    employmentType: EmploymentType;
    eligible: boolean;
    daysPerYear: number | null;
  }> | null {
    if (!policies) return null;

    const seen = new Set<EmploymentType>();
    const normalized: Array<{
      employmentType: EmploymentType;
      eligible: boolean;
      daysPerYear: number | null;
    }> = [];

    for (const p of policies) {
      if (seen.has(p.employmentType)) {
        throw new BadRequestException(
          `Duplicate policy entry for employmentType: ${p.employmentType}`,
        );
      }
      seen.add(p.employmentType);

      if (!p.eligible) {
        // Ignore daysPerYear when ineligible
        normalized.push({
          employmentType: p.employmentType,
          eligible: false,
          daysPerYear: null,
        });
        continue;
      }

      if (p.daysPerYear != null) {
        if (data.isWfh || !data.deductsBalance) {
          throw new BadRequestException(
            'Policy daysPerYear cannot be set for WFH or non-balance-deducting leave types',
          );
        }
        if (p.daysPerYear < 0) {
          throw new BadRequestException(
            'Policy daysPerYear must be greater than or equal to 0',
          );
        }
      }

      normalized.push({
        employmentType: p.employmentType,
        eligible: true,
        daysPerYear: p.daysPerYear ?? null,
      });
    }

    return normalized;
  }

  private validateRules(data: {
    isWfh: boolean;
    deductsBalance: boolean;
    daysPerYear?: number | null;
    carryForwardMax?: number | null;
    accrualMode?: AccrualMode;
  }) {
    // 1. isWfh true -> deductsBalance must be false and daysPerYear must be null
    if (data.isWfh) {
      if (data.deductsBalance) {
        throw new BadRequestException(
          'WFH leave types cannot deduct balance (deductsBalance must be false)',
        );
      }
      if (data.daysPerYear != null) {
        throw new BadRequestException(
          'WFH leave types cannot have an annual quota (daysPerYear must be null)',
        );
      }
      if (data.carryForwardMax && data.carryForwardMax > 0) {
        throw new BadRequestException(
          'WFH leave types cannot have carry forward (carryForwardMax must be 0)',
        );
      }
    }

    // 2. deductsBalance true -> daysPerYear is required
    if (data.deductsBalance) {
      if (data.daysPerYear == null) {
        throw new BadRequestException(
          'daysPerYear is required when deductsBalance is true',
        );
      }
    }

    // 3. Monthly accrual requires balance deduction and non-WFH
    if (
      data.accrualMode === AccrualMode.monthly &&
      (data.isWfh || !data.deductsBalance)
    ) {
      throw new BadRequestException(
        'Monthly accrual is only supported for balance-deducting leave types',
      );
    }

    // 4. carryForwardMax cannot exceed daysPerYear
    if (
      data.carryForwardMax != null &&
      data.daysPerYear != null &&
      data.carryForwardMax > data.daysPerYear
    ) {
      throw new BadRequestException(
        'carryForwardMax cannot exceed daysPerYear',
      );
    }
  }

  /**
   * 1. POST /leave-types
   */
  async createLeaveType(
    creatorId: string,
    orgId: string,
    dto: CreateLeaveTypeDto,
  ) {
    const accrualMode = dto.accrualMode ?? AccrualMode.upfront;

    this.validateRules({
      isWfh: dto.isWfh,
      deductsBalance: dto.deductsBalance,
      daysPerYear: dto.daysPerYear,
      carryForwardMax: dto.carryForwardMax,
      accrualMode,
    });

    const normalizedPolicies = this.normalizePolicies(dto.policies, {
      isWfh: dto.isWfh,
      deductsBalance: dto.deductsBalance,
    });

    const existing = await this.prisma.leaveType.findUnique({
      where: {
        orgId_name: {
          orgId,
          name: dto.name,
        },
      },
    });

    if (existing) {
      throw new ConflictException(
        'A leave type with this name already exists in this organization',
      );
    }

    const leaveType = await this.prisma.$transaction(async (tx) => {
      const created = await tx.leaveType.create({
        data: {
          orgId,
          name: dto.name,
          paid: dto.paid,
          daysPerYear: dto.daysPerYear ?? null,
          monthlyLimit: dto.monthlyLimit ?? null,
          deductsBalance: dto.deductsBalance,
          isWfh: dto.isWfh,
          halfDayAllowed: dto.halfDayAllowed,
          minNoticeDays: dto.minNoticeDays ?? 0,
          carryForwardMax: dto.carryForwardMax ?? 0,
          accrualMode,
          active: true,
        },
      });

      if (normalizedPolicies && normalizedPolicies.length > 0) {
        await tx.leaveTypePolicy.createMany({
          data: normalizedPolicies.map((p) => ({
            orgId,
            leaveTypeId: created.id,
            employmentType: p.employmentType,
            eligible: p.eligible,
            daysPerYear: p.daysPerYear,
          })),
        });
      }

      return tx.leaveType.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          policies: { orderBy: { employmentType: 'asc' } },
        },
      });
    });

    await this.auditService.log({
      orgId,
      actorId: creatorId,
      action: AuditAction.LEAVE_TYPE_CREATED,
      reason: 'Leave type created by HR',
      metadata: {
        leaveTypeId: leaveType.id,
        name: leaveType.name,
        accrualMode: leaveType.accrualMode,
        policies: normalizedPolicies ?? undefined,
      },
    });

    return leaveType;
  }

  /**
   * 2. GET /leave-types
   * Open to all logged-in users.
   * Non-HR roles receive sanitized projection filtered by their employmentType eligibility.
   * HR/owner roles receive full entity (including policies), optionally filtered via `applicableToMe` or `forUserId`.
   */
  async getLeaveTypes(
    orgId: string,
    userRole: Role,
    userId?: string,
    options?: {
      includeInactive?: boolean;
      applicableToMe?: boolean;
      forUserId?: string;
    },
  ) {
    const isHrOrAbove =
      userRole === Role.hr_admin ||
      userRole === Role.org_owner ||
      userRole === Role.root;

    const where: any = { orgId };
    if (!isHrOrAbove || !options?.includeInactive || options?.applicableToMe || options?.forUserId) {
      where.active = true;
    }

    const shouldFilterByUser =
      !isHrOrAbove || options?.applicableToMe || Boolean(options?.forUserId);

    let targetEmploymentType: EmploymentType | null = null;
    if (shouldFilterByUser) {
      const lookupUserId =
        isHrOrAbove && options?.forUserId ? options.forUserId : userId;
      if (lookupUserId) {
        const targetUser = await this.prisma.user.findFirst({
          where: { id: lookupUserId, orgId },
          select: { employmentType: true },
        });
        if (isHrOrAbove && options?.forUserId && !targetUser) {
          throw new NotFoundException('Target user not found in this organization');
        }
        targetEmploymentType = targetUser?.employmentType ?? null;
      }
    }

    const types = await this.prisma.leaveType.findMany({
      where,
      include: {
        policies: { orderBy: { employmentType: 'asc' } },
      },
      orderBy: { name: 'asc' },
    });

    const filteredTypes =
      targetEmploymentType !== null
        ? types.filter(
            (lt) => getQuotaFor({ employmentType: targetEmploymentType }, lt).eligible,
          )
        : types;

    if (!isHrOrAbove) {
      // Non-HR users: return only essential sanitized fields
      return filteredTypes.map((lt) => ({
        id: lt.id,
        name: lt.name,
        isWfh: lt.isWfh,
        deductsBalance: lt.deductsBalance,
        halfDayAllowed: lt.halfDayAllowed,
        minNoticeDays: lt.minNoticeDays,
        accrualMode: lt.accrualMode,
      }));
    }

    return filteredTypes;
  }

  /**
   * 2b. GET /leave-types/:id
   */
  async getLeaveTypeById(orgId: string, id: string, userRole: Role) {
    const leaveType = await this.prisma.leaveType.findFirst({
      where: { id, orgId },
      include: {
        policies: { orderBy: { employmentType: 'asc' } },
      },
    });

    if (!leaveType) {
      throw new NotFoundException('Leave type not found');
    }

    const isHrOrAbove =
      userRole === Role.hr_admin ||
      userRole === Role.org_owner ||
      userRole === Role.root;

    if (!isHrOrAbove) {
      if (!leaveType.active) {
        throw new NotFoundException('Leave type not found');
      }
      return {
        id: leaveType.id,
        name: leaveType.name,
        isWfh: leaveType.isWfh,
        deductsBalance: leaveType.deductsBalance,
        halfDayAllowed: leaveType.halfDayAllowed,
        minNoticeDays: leaveType.minNoticeDays,
        accrualMode: leaveType.accrualMode,
      };
    }

    return leaveType;
  }

  /**
   * 3. PATCH /leave-types/:id
   */
  async updateLeaveType(
    actorId: string,
    orgId: string,
    id: string,
    dto: UpdateLeaveTypeDto,
  ) {
    const leaveType = await this.prisma.leaveType.findFirst({
      where: { id, orgId },
      include: { policies: true },
    });

    if (!leaveType) {
      throw new NotFoundException('Leave type not found');
    }

    // isWfh cannot be changed after creation
    if (dto.isWfh !== undefined && dto.isWfh !== leaveType.isWfh) {
      throw new BadRequestException('isWfh cannot be modified after creation');
    }

    if (dto.name && dto.name !== leaveType.name) {
      const existing = await this.prisma.leaveType.findUnique({
        where: { orgId_name: { orgId, name: dto.name } },
      });
      if (existing) {
        throw new ConflictException(
          'A leave type with this name already exists in this organization',
        );
      }
    }

    const targetDaysPerYear =
      dto.daysPerYear !== undefined
        ? dto.daysPerYear
        : leaveType.daysPerYear
          ? Number(leaveType.daysPerYear)
          : null;
    const targetCarryForwardMax =
      dto.carryForwardMax !== undefined
        ? dto.carryForwardMax
        : Number(leaveType.carryForwardMax);
    const targetDeductsBalance =
      dto.deductsBalance !== undefined
        ? dto.deductsBalance
        : leaveType.deductsBalance;
    const targetAccrualMode = dto.accrualMode ?? leaveType.accrualMode;

    this.validateRules({
      isWfh: leaveType.isWfh,
      deductsBalance: targetDeductsBalance,
      daysPerYear: targetDaysPerYear,
      carryForwardMax: targetCarryForwardMax,
      accrualMode: targetAccrualMode,
    });

    const normalizedPolicies = this.normalizePolicies(dto.policies, {
      isWfh: leaveType.isWfh,
      deductsBalance: targetDeductsBalance,
    });

    const accrualModeChanging =
      dto.accrualMode !== undefined &&
      dto.accrualMode !== leaveType.accrualMode;

    if (accrualModeChanging) {
      const org = await this.prisma.organization.findUnique({
        where: { id: orgId },
        select: { timezone: true, financialYearStartMonth: true },
      });
      const todayStr = this.clockService.today(org?.timezone ?? 'Asia/Kolkata');
      const currentYear = this.leaveYearService.leaveYearOf(
        todayStr,
        org?.financialYearStartMonth ?? 4,
      );

      const allocatedBalance = await this.prisma.leaveBalance.findFirst({
        where: {
          orgId,
          leaveTypeId: id,
          year: currentYear,
          allocated: { gt: 0 },
        },
        select: { id: true },
      });

      if (allocatedBalance) {
        throw new ConflictException({
          statusCode: 409,
          code: 'ACCRUAL_MODE_CHANGE_BLOCKED',
          message:
            'Cannot change accrual mode while leave balances have already been allocated for the current leave year',
        });
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.leaveType.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.paid !== undefined && { paid: dto.paid }),
          ...(dto.daysPerYear !== undefined && { daysPerYear: dto.daysPerYear }),
          ...(dto.monthlyLimit !== undefined && {
            monthlyLimit: dto.monthlyLimit,
          }),
          ...(dto.deductsBalance !== undefined && {
            deductsBalance: dto.deductsBalance,
          }),
          ...(dto.halfDayAllowed !== undefined && {
            halfDayAllowed: dto.halfDayAllowed,
          }),
          ...(dto.minNoticeDays !== undefined && {
            minNoticeDays: dto.minNoticeDays,
          }),
          ...(dto.carryForwardMax !== undefined && {
            carryForwardMax: dto.carryForwardMax,
          }),
          ...(dto.accrualMode !== undefined && {
            accrualMode: dto.accrualMode,
          }),
        },
      });

      if (normalizedPolicies) {
        for (const p of normalizedPolicies) {
          await tx.leaveTypePolicy.upsert({
            where: {
              leaveTypeId_employmentType: {
                leaveTypeId: id,
                employmentType: p.employmentType,
              },
            },
            create: {
              orgId,
              leaveTypeId: id,
              employmentType: p.employmentType,
              eligible: p.eligible,
              daysPerYear: p.daysPerYear,
            },
            update: {
              eligible: p.eligible,
              daysPerYear: p.daysPerYear,
            },
          });
        }
      }

      return tx.leaveType.findUniqueOrThrow({
        where: { id },
        include: {
          policies: { orderBy: { employmentType: 'asc' } },
        },
      });
    });

    await this.auditService.log({
      orgId,
      actorId,
      action: AuditAction.LEAVE_TYPE_UPDATED,
      reason: 'Leave type updated by HR',
      metadata: { leaveTypeId: id, updatedFields: dto },
    });

    if (accrualModeChanging) {
      await this.auditService.log({
        orgId,
        actorId,
        action: AuditAction.LEAVE_TYPE_ACCRUAL_MODE_CHANGED,
        reason: `Leave type accrual mode changed from ${leaveType.accrualMode} to ${dto.accrualMode}`,
        metadata: {
          leaveTypeId: id,
          previousAccrualMode: leaveType.accrualMode,
          newAccrualMode: dto.accrualMode,
        },
      });
    }

    if (normalizedPolicies) {
      await this.auditService.log({
        orgId,
        actorId,
        action: AuditAction.LEAVE_TYPE_POLICY_UPDATED,
        reason: 'Leave type employment policies updated by HR',
        metadata: {
          leaveTypeId: id,
          policies: normalizedPolicies,
        },
      });
    }

    return updated;
  }

  /**
   * 4. PATCH /leave-types/:id/deactivate
   */
  async deactivateLeaveType(actorId: string, orgId: string, id: string) {
    const leaveType = await this.prisma.leaveType.findFirst({
      where: { id, orgId },
    });

    if (!leaveType) {
      throw new NotFoundException('Leave type not found');
    }

    const updated = await this.prisma.leaveType.update({
      where: { id },
      data: { active: false },
    });

    await this.auditService.log({
      orgId,
      actorId,
      action: AuditAction.LEAVE_TYPE_DEACTIVATED,
      reason: 'Leave type deactivated by HR',
      metadata: { leaveTypeId: id },
    });

    return updated;
  }

  /**
   * 4. PATCH /leave-types/:id/reactivate
   */
  async reactivateLeaveType(actorId: string, orgId: string, id: string) {
    const leaveType = await this.prisma.leaveType.findFirst({
      where: { id, orgId },
    });

    if (!leaveType) {
      throw new NotFoundException('Leave type not found');
    }

    const updated = await this.prisma.leaveType.update({
      where: { id },
      data: { active: true },
    });

    await this.auditService.log({
      orgId,
      actorId,
      action: AuditAction.LEAVE_TYPE_REACTIVATED,
      reason: 'Leave type reactivated by HR',
      metadata: { leaveTypeId: id },
    });

    return updated;
  }
}
