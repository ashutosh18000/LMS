import {
  AccrualMode,
  EmploymentType,
  PrismaClient,
  Role,
  SaturdayMode,
  OrgStatus,
  RequestStatus,
  SegmentStatus,
  Portion,
  SkipReason,
} from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';
import { NotificationsService } from '../src/notifications/notifications.service';
import { AccrualService } from '../src/balances/accrual.service';
import { LeaveYearService } from '../src/balances/leave-year.service';
import { ClockService } from '../src/common/services/clock.service';
import { AuditService } from '../src/audit/audit.service';
import { getQuotaFor } from '../src/balances/leave-policy.util';
import { deriveRequestStatus } from '../src/common/utils/request-status.util';

dotenv.config();

if (process.env.NODE_ENV === 'production') {
  console.error('❌ ERROR: Demo seed script cannot be executed in production environment!');
  process.exit(1);
}

const directUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const prisma = new PrismaClient({
  datasources: directUrl ? { db: { url: directUrl } } : undefined,
});

export const DEMO_PASSWORD = 'DemoPassword123!';

async function seedDemoData() {
  console.log('--- STARTING DEMO DATA SEEDING ---');

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  // 1. Demo Organization: Acme Technologies
  console.log('1. Upserting Demo Organization: Acme Technologies...');
  let org = await prisma.organization.findFirst({
    where: { name: 'Acme Technologies' },
  });

  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: 'Acme Technologies',
        status: OrgStatus.active,
        timezone: 'Asia/Kolkata',
        financialYearStartMonth: 4, // April - March financial year
        workingDays: [1, 2, 3, 4, 5], // Monday - Friday default
        backdateAllowedDays: 7,
      },
    });
  }
  console.log(`✓ Organization ready (ID: ${org.id})`);

  // 2. Demo Users
  console.log('2. Upserting Demo Users...');
  const usersToSeed = [
    {
      email: 'owner@acme.com',
      name: 'Alice Owner',
      role: Role.org_owner,
      department: 'Executive',
      managerId: null,
    },
    {
      email: 'hr@acme.com',
      name: 'Harry HR Admin',
      role: Role.hr_admin,
      department: 'Human Resources',
      managerId: null,
    },
    {
      email: 'manager1@acme.com',
      name: 'Maya Engineering Manager',
      role: Role.manager,
      department: 'Engineering',
      managerId: null,
    },
    {
      email: 'manager2@acme.com',
      name: 'Mohan Design Manager',
      role: Role.manager,
      department: 'Design & Support',
      managerId: null,
    },
  ];

  const userMap = new Map<string, any>();

  for (const u of usersToSeed) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        role: u.role,
        department: u.department,
        active: true,
        mustChangePassword: false,
        passwordHash,
      },
      create: {
        orgId: org.id,
        email: u.email,
        name: u.name,
        role: u.role,
        department: u.department,
        active: true,
        mustChangePassword: false,
        passwordHash,
      },
    });
    userMap.set(u.email, user);
  }

  const manager1 = userMap.get('manager1@acme.com');
  const manager2 = userMap.get('manager2@acme.com');

  const staffToSeed = [
    {
      email: 'staff1@acme.com',
      name: 'Sam Staff',
      role: Role.staff,
      department: 'Engineering',
      managerId: manager1.id,
    },
    {
      email: 'staff2@acme.com',
      name: 'Sara Staff',
      role: Role.staff,
      department: 'Engineering',
      managerId: manager1.id,
    },
    {
      email: 'staff3@acme.com',
      name: 'Steve Staff',
      role: Role.staff,
      department: 'Engineering',
      managerId: manager1.id,
    },
    {
      email: 'staff4@acme.com',
      name: 'Sonia Staff',
      role: Role.staff,
      department: 'Design & Support',
      managerId: manager2.id,
    },
    {
      email: 'staff5@acme.com',
      name: 'Sean Staff',
      role: Role.staff,
      department: 'Design & Support',
      managerId: manager2.id,
    },
  ];

  for (const u of staffToSeed) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        role: u.role,
        department: u.department,
        managerId: u.managerId,
        active: true,
        mustChangePassword: false,
        passwordHash,
      },
      create: {
        orgId: org.id,
        email: u.email,
        name: u.name,
        role: u.role,
        department: u.department,
        managerId: u.managerId,
        active: true,
        mustChangePassword: false,
        passwordHash,
      },
    });
    userMap.set(u.email, user);
  }
  console.log(`✓ 9 Demo Users upserted (Owner, HR, 2 Managers, 5 Staff)`);

  // 3. Schedule Templates
  console.log('3. Upserting Schedule Templates...');
  const templatesToSeed = [
    {
      name: 'Standard 5-day (Mon-Fri)',
      saturdayMode: SaturdayMode.off,
      alternateOffWeeks: [],
    },
    {
      name: 'Saturday Half-Day Shift',
      saturdayMode: SaturdayMode.half,
      alternateOffWeeks: [],
    },
    {
      name: 'Alternate Saturdays (1st & 3rd Off)',
      saturdayMode: SaturdayMode.alternate,
      alternateOffWeeks: [1, 3],
    },
    {
      name: 'Alternate Saturdays (2nd & 4th Off)',
      saturdayMode: SaturdayMode.alternate,
      alternateOffWeeks: [2, 4],
    },
  ];

  const templateMap = new Map<string, any>();
  for (const t of templatesToSeed) {
    const tpl = await prisma.workScheduleTemplate.upsert({
      where: {
        orgId_name: {
          orgId: org.id,
          name: t.name,
        },
      },
      update: {
        saturdayMode: t.saturdayMode,
        alternateOffWeeks: t.alternateOffWeeks,
        active: true,
      },
      create: {
        orgId: org.id,
        name: t.name,
        saturdayMode: t.saturdayMode,
        alternateOffWeeks: t.alternateOffWeeks,
        active: true,
      },
    });
    templateMap.set(t.name, tpl);
  }
  console.log(`✓ 4 Schedule Templates upserted`);

  // 4. Assign Employee Schedules (Showcase Saturday Availability)
  console.log('4. Assigning Work Schedules to Staff & Managers...');
  const effectiveDate = new Date('2026-01-01T00:00:00.000Z');
  const hrUser = userMap.get('hr@acme.com');

  const assignments = [
    { userEmail: 'manager1@acme.com', templateName: 'Standard 5-day (Mon-Fri)' },
    { userEmail: 'manager2@acme.com', templateName: 'Standard 5-day (Mon-Fri)' },
    { userEmail: 'staff1@acme.com', templateName: 'Standard 5-day (Mon-Fri)' },
    { userEmail: 'staff2@acme.com', templateName: 'Saturday Half-Day Shift' },
    { userEmail: 'staff3@acme.com', templateName: 'Alternate Saturdays (1st & 3rd Off)' },
    { userEmail: 'staff4@acme.com', templateName: 'Alternate Saturdays (2nd & 4th Off)' },
    // staff5 left unassigned to demonstrate org default workingDays fallback!
  ];

  for (const a of assignments) {
    const u = userMap.get(a.userEmail);
    const t = templateMap.get(a.templateName);
    await prisma.employeeSchedule.upsert({
      where: {
        userId_effectiveFrom: {
          userId: u.id,
          effectiveFrom: effectiveDate,
        },
      },
      update: {
        templateId: t.id,
      },
      create: {
        orgId: org.id,
        userId: u.id,
        templateId: t.id,
        effectiveFrom: effectiveDate,
        createdBy: hrUser.id,
      },
    });
  }
  console.log(`✓ Work schedule assignments configured`);

  // 5. Leave Types
  console.log('5. Upserting Leave Types...');
  const leaveTypesToSeed = [
    {
      name: 'Casual Leave',
      paid: true,
      daysPerYear: new Decimal(12.0),
      monthlyLimit: null,
      deductsBalance: true,
      isWfh: false,
      halfDayAllowed: true,
      carryForwardMax: new Decimal(0),
    },
    {
      name: 'Sick Leave',
      paid: true,
      daysPerYear: new Decimal(8.0),
      monthlyLimit: null,
      deductsBalance: true,
      isWfh: false,
      halfDayAllowed: true,
      carryForwardMax: new Decimal(0),
    },
    {
      name: 'Earned Leave',
      paid: true,
      daysPerYear: new Decimal(15.0),
      monthlyLimit: null,
      deductsBalance: true,
      isWfh: false,
      halfDayAllowed: false,
      carryForwardMax: new Decimal(5.0),
    },
    {
      name: 'Work From Home',
      paid: true,
      daysPerYear: null, // Unlimited annual quota
      monthlyLimit: new Decimal(2.0), // Cap at 2 per month
      deductsBalance: false,
      isWfh: true,
      halfDayAllowed: true,
      carryForwardMax: new Decimal(0),
    },
  ];

  const leaveTypeMap = new Map<string, any>();
  for (const lt of leaveTypesToSeed) {
    const existing = await prisma.leaveType.findFirst({
      where: { orgId: org.id, name: lt.name },
    });

    if (existing) {
      const updated = await prisma.leaveType.update({
        where: { id: existing.id },
        data: lt,
      });
      leaveTypeMap.set(lt.name, updated);
    } else {
      const created = await prisma.leaveType.create({
        data: {
          orgId: org.id,
          ...lt,
        },
      });
      leaveTypeMap.set(lt.name, created);
    }
  }
  console.log(`✓ 4 Leave Types upserted (Casual, Sick, Earned, WFH)`);

  // 6. Organization Holidays
  console.log('6. Upserting Organization Holidays...');
  const holidaysToSeed = [
    { name: 'Republic Day', date: '2026-01-26' },
    { name: 'Independence Day', date: '2026-08-15' },
    { name: 'Gandhi Jayanti', date: '2026-10-02' },
    { name: 'Diwali', date: '2026-11-11' },
    { name: 'Christmas', date: '2026-12-25' },
  ];

  for (const h of holidaysToSeed) {
    const dateObj = new Date(`${h.date}T00:00:00.000Z`);
    await prisma.holiday.upsert({
      where: {
        orgId_date: {
          orgId: org.id,
          date: dateObj,
        },
      },
      update: {
        name: h.name,
        active: true,
      },
      create: {
        orgId: org.id,
        name: h.name,
        date: dateObj,
        active: true,
      },
    });
  }
  console.log(`✓ 5 Holidays upserted`);

  // 7. Balances for Current Leave Year (2026)
  console.log('7. Allocating Leave Balances for 2026...');
  const currentLeaveYear = 2026;
  const balanceLeaveTypes = ['Casual Leave', 'Sick Leave', 'Earned Leave'];
  const eligibleUsers = [
    ...usersToSeed,
    ...staffToSeed,
  ];

  for (const eu of eligibleUsers) {
    const user = userMap.get(eu.email);
    for (const ltName of balanceLeaveTypes) {
      const lt = leaveTypeMap.get(ltName);
      if (!lt || !lt.daysPerYear) continue;

      await prisma.leaveBalance.upsert({
        where: {
          userId_leaveTypeId_year: {
            userId: user.id,
            leaveTypeId: lt.id,
            year: currentLeaveYear,
          },
        },
        update: {
          allocated: lt.daysPerYear,
        },
        create: {
          orgId: org.id,
          userId: user.id,
          leaveTypeId: lt.id,
          year: currentLeaveYear,
          allocated: lt.daysPerYear,
          used: new Decimal(0),
          pending: new Decimal(0),
        },
      });
    }
  }
  console.log(`✓ Balances allocated for current leave year ${currentLeaveYear}`);

  // 8. Sample Leave Requests & Notifications (Idempotent, relative working dates)
  console.log('8. Seeding Sample Leave Requests & Notifications...');
  const notificationsService = new NotificationsService(prisma as any);
  const holidayIsoSet = new Set(holidaysToSeed.map((h) => h.date));

  function getNextWorkingDates(startFrom: Date, count: number): Date[] {
    const dates: Date[] = [];
    const cur = new Date(Date.UTC(startFrom.getUTCFullYear(), startFrom.getUTCMonth(), startFrom.getUTCDate()));
    while (dates.length < count) {
      cur.setUTCDate(cur.getUTCDate() + 1);
      const day = cur.getUTCDay();
      const iso = cur.toISOString().slice(0, 10);
      if (day !== 0 && day !== 6 && !holidayIsoSet.has(iso)) {
        dates.push(new Date(cur));
      }
    }
    return dates;
  }

  const upcomingWorkdays = getNextWorkingDates(new Date(), 10);
  const ownerUser = userMap.get('owner@acme.com');
  const staff1 = userMap.get('staff1@acme.com');
  const staff2 = userMap.get('staff2@acme.com');
  const casualLeave = leaveTypeMap.get('Casual Leave');
  const sickLeave = leaveTypeMap.get('Sick Leave');
  const earnedLeave = leaveTypeMap.get('Earned Leave');

  interface SeedSegmentSpec {
    leaveType: any;
    dates: Date[];
    status: SegmentStatus;
    comment?: string;
  }

  interface SeedRequestSpec {
    user: any;
    reason: string;
    segments: SeedSegmentSpec[];
  }

  const sampleRequests: SeedRequestSpec[] = [
    {
      user: staff1,
      reason: '[seed-demo:approved] Family trip (approved)',
      segments: [
        {
          leaveType: casualLeave,
          dates: [upcomingWorkdays[0], upcomingWorkdays[1]],
          status: SegmentStatus.approved,
          comment: 'Approved for family trip',
        },
      ],
    },
    {
      user: staff1,
      reason: '[seed-demo:partially_approved] Personal & medical split (partially approved)',
      segments: [
        {
          leaveType: casualLeave,
          dates: [upcomingWorkdays[2]],
          status: SegmentStatus.approved,
          comment: 'First day approved',
        },
        {
          leaveType: sickLeave,
          dates: [upcomingWorkdays[3]],
          status: SegmentStatus.rejected,
          comment: 'Team coverage needed on second day',
        },
      ],
    },
    {
      user: staff1,
      reason: '[seed-demo:rejected] Extended break (rejected)',
      segments: [
        {
          leaveType: earnedLeave,
          dates: [upcomingWorkdays[4]],
          status: SegmentStatus.rejected,
          comment: 'Release freeze week',
        },
      ],
    },
    {
      user: staff1,
      reason: '[seed-demo:pending] Upcoming personal errand (pending)',
      segments: [
        {
          leaveType: casualLeave,
          dates: [upcomingWorkdays[5]],
          status: SegmentStatus.pending,
        },
      ],
    },
    {
      user: staff2,
      reason: '[seed-demo:staff2-pending] Dentist appointment (pending)',
      segments: [
        {
          leaveType: casualLeave,
          dates: [upcomingWorkdays[6]],
          status: SegmentStatus.pending,
        },
      ],
    },
    {
      user: ownerUser,
      reason: '[seed-demo:owner-approved] Executive offsite & personal time',
      segments: [
        {
          leaveType: casualLeave,
          dates: [upcomingWorkdays[7], upcomingWorkdays[8]],
          status: SegmentStatus.approved,
        },
      ],
    },
  ];

  for (const spec of sampleRequests) {
    const existingReq = await prisma.leaveRequest.findFirst({
      where: { orgId: org.id, userId: spec.user.id, reason: spec.reason },
    });
    if (existingReq) continue;

    const derivedStatus = deriveRequestStatus(spec.segments.map((s) => s.status));
    const allDates = spec.segments.flatMap((s) => s.dates);
    const minDate = allDates[0];
    const maxDate = allDates[allDates.length - 1];
    const spanDays = Math.round((maxDate.getTime() - minDate.getTime()) / 86400_000) + 1;
    const totalCountedDays = spec.segments.reduce((acc, s) => acc + s.dates.length, 0);
    const isDecided = derivedStatus !== RequestStatus.pending;
    const isOwnerAutoApproved = spec.user.role === Role.org_owner;

    await prisma.$transaction(async (tx) => {
      const req = await tx.leaveRequest.create({
        data: {
          orgId: org.id,
          userId: spec.user.id,
          reason: spec.reason,
          status: derivedStatus,
          spanDays,
          countedDays: new Decimal(totalCountedDays),
          createdBy: spec.user.id,
          decidedBy: isOwnerAutoApproved ? null : isDecided ? hrUser.id : null,
          decidedAt: isDecided ? new Date() : null,
        },
      });

      const notifSegments: any[] = [];
      for (const segSpec of spec.segments) {
        const segStart = segSpec.dates[0];
        const segEnd = segSpec.dates[segSpec.dates.length - 1];
        const seg = await tx.leaveSegment.create({
          data: {
            requestId: req.id,
            orgId: org.id,
            userId: spec.user.id,
            leaveTypeId: segSpec.leaveType.id,
            startDate: segStart,
            endDate: segEnd,
            portion: Portion.full,
            countedDays: new Decimal(segSpec.dates.length),
            status: segSpec.status,
            decidedBy: isOwnerAutoApproved
              ? null
              : segSpec.status !== SegmentStatus.pending
                ? hrUser.id
                : null,
            decidedAt: segSpec.status !== SegmentStatus.pending ? new Date() : null,
            decisionComment: segSpec.comment ?? null,
          },
        });

        for (const d of segSpec.dates) {
          await tx.leaveSegmentDay.create({
            data: {
              segmentId: seg.id,
              requestId: req.id,
              orgId: org.id,
              userId: spec.user.id,
              leaveTypeId: segSpec.leaveType.id,
              date: d,
              occupancy: segSpec.status === SegmentStatus.rejected ? new Decimal(0) : new Decimal(1),
              countedWeight: new Decimal(1),
              skipReason: SkipReason.none,
            },
          });
        }

        if (segSpec.status !== SegmentStatus.pending) {
          notifSegments.push({
            id: seg.id,
            isWfh: segSpec.leaveType.isWfh,
            startDate: segStart,
            endDate: segEnd,
            portion: Portion.full,
            status: segSpec.status,
            comment: segSpec.comment ?? null,
          });
        }
      }

      if (isOwnerAutoApproved && notifSegments.length > 0) {
        await tx.auditLog.create({
          data: {
            orgId: org.id,
            actorId: spec.user.id,
            targetUserId: spec.user.id,
            action: 'LEAVE_AUTO_APPROVED',
            metadata: {
              requestId: req.id,
              countedDays: totalCountedDays,
              source: 'seed-demo',
            },
          },
        });
        await notificationsService.createOwnerAutoApprovedNotifications(tx as any, {
          orgId: org.id,
          requestId: req.id,
          owner: {
            id: spec.user.id,
            name: spec.user.name,
          },
          segments: notifSegments.map((s) => ({
            startDate: s.startDate,
            endDate: s.endDate,
            portion: s.portion,
          })),
        });
      } else if (isDecided && notifSegments.length > 0) {
        await notificationsService.createDecisionNotifications(tx as any, {
          orgId: org.id,
          requestId: req.id,
          requestStatus: derivedStatus,
          actorId: hrUser.id,
          requester: {
            id: spec.user.id,
            name: spec.user.name,
            managerId: spec.user.managerId,
          },
          segments: notifSegments,
        });
      }
    });
  }
  console.log(`✓ Sample leave requests & matching notifications ready`);

  // 9. Reconcile Balances (allocated - used - pending) from LeaveSegments
  console.log('9. Reconciling Leave Balances from segments...');
  const yearStart = new Date(Date.UTC(currentLeaveYear, 0, 1));
  const yearEnd = new Date(Date.UTC(currentLeaveYear, 11, 31));
  for (const eu of eligibleUsers) {
    const user = userMap.get(eu.email);
    for (const ltName of balanceLeaveTypes) {
      const lt = leaveTypeMap.get(ltName);
      if (!lt || !lt.daysPerYear) continue;

      const segments = await prisma.leaveSegment.findMany({
        where: {
          orgId: org.id,
          userId: user.id,
          leaveTypeId: lt.id,
          startDate: { gte: yearStart, lte: yearEnd },
        },
        select: { status: true, countedDays: true },
      });

      const used = segments
        .filter((s) => s.status === SegmentStatus.approved)
        .reduce((acc, s) => acc + Number(s.countedDays), 0);
      const pending = segments
        .filter((s) => s.status === SegmentStatus.pending)
        .reduce((acc, s) => acc + Number(s.countedDays), 0);

      await prisma.leaveBalance.update({
        where: {
          userId_leaveTypeId_year: {
            userId: user.id,
            leaveTypeId: lt.id,
            year: currentLeaveYear,
          },
        },
        data: {
          allocated: lt.daysPerYear,
          used: new Decimal(used),
          pending: new Decimal(pending),
        },
      });
    }
  }
  console.log(`✓ Balances reconciled (allocated - used - pending)`);

  // 9b. Employment-Type Demo Users, LeaveTypePolicies & Monthly Accrual (Idempotent)
  console.log('9b. Seeding Employment-Type Demo Data & Monthly Accrual...');
  const employmentDemoUsers = [
    {
      email: 'intern@acme.com',
      name: 'Ian Intern',
      role: Role.staff,
      department: 'Engineering',
      managerId: manager1.id,
      employmentType: EmploymentType.intern,
      joinedOn: new Date('2026-04-01T00:00:00.000Z'),
      probationEndDate: null,
    },
    {
      email: 'probation@acme.com',
      name: 'Priya Probation',
      role: Role.staff,
      department: 'Engineering',
      managerId: manager1.id,
      employmentType: EmploymentType.probation,
      joinedOn: new Date('2026-04-01T00:00:00.000Z'),
      probationEndDate: new Date('2026-09-30T00:00:00.000Z'),
    },
  ];

  const stdTemplate = templateMap.get('Standard 5-day (Mon-Fri)');
  for (const eu of employmentDemoUsers) {
    const u = await prisma.user.upsert({
      where: { email: eu.email },
      update: {
        name: eu.name,
        role: eu.role,
        department: eu.department,
        managerId: eu.managerId,
        employmentType: eu.employmentType,
        joinedOn: eu.joinedOn,
        joiningDate: eu.joinedOn,
        probationEndDate: eu.probationEndDate,
        active: true,
        mustChangePassword: false,
        passwordHash,
      },
      create: {
        orgId: org.id,
        email: eu.email,
        name: eu.name,
        role: eu.role,
        department: eu.department,
        managerId: eu.managerId,
        employmentType: eu.employmentType,
        joinedOn: eu.joinedOn,
        joiningDate: eu.joinedOn,
        probationEndDate: eu.probationEndDate,
        active: true,
        mustChangePassword: false,
        passwordHash,
      },
    });
    userMap.set(eu.email, u);

    if (stdTemplate) {
      await prisma.employeeSchedule.upsert({
        where: {
          userId_effectiveFrom: {
            userId: u.id,
            effectiveFrom: effectiveDate,
          },
        },
        update: { templateId: stdTemplate.id },
        create: {
          orgId: org.id,
          userId: u.id,
          templateId: stdTemplate.id,
          effectiveFrom: effectiveDate,
          createdBy: hrUser.id,
        },
      });
    }
  }

  // Upsert Monthly Accrual Leave Type: Annual Leave (Accrued)
  const existingAccruedType = await prisma.leaveType.findFirst({
    where: { orgId: org.id, name: 'Annual Leave (Accrued)' },
  });
  const accruedLeaveTypeData = {
    name: 'Annual Leave (Accrued)',
    paid: true,
    daysPerYear: new Decimal(12.0),
    monthlyLimit: null,
    deductsBalance: true,
    isWfh: false,
    halfDayAllowed: true,
    carryForwardMax: new Decimal(0),
    accrualMode: AccrualMode.monthly,
  };
  const accruedLeaveType = existingAccruedType
    ? await prisma.leaveType.update({
        where: { id: existingAccruedType.id },
        data: accruedLeaveTypeData,
      })
    : await prisma.leaveType.create({
        data: { orgId: org.id, ...accruedLeaveTypeData },
      });
  leaveTypeMap.set('Annual Leave (Accrued)', accruedLeaveType);

  // Upsert LeaveTypePolicy rows for Casual, Sick, Earned, and Annual Leave (Accrued)
  const policyDefinitions: Array<{
    leaveTypeName: string;
    employmentType: EmploymentType;
    eligible: boolean;
    daysPerYear: Decimal | null;
  }> = [
    // Casual Leave
    { leaveTypeName: 'Casual Leave', employmentType: EmploymentType.intern, eligible: false, daysPerYear: null },
    { leaveTypeName: 'Casual Leave', employmentType: EmploymentType.probation, eligible: true, daysPerYear: new Decimal(6.0) },
    { leaveTypeName: 'Casual Leave', employmentType: EmploymentType.permanent, eligible: true, daysPerYear: null },
    // Sick Leave
    { leaveTypeName: 'Sick Leave', employmentType: EmploymentType.intern, eligible: false, daysPerYear: null },
    { leaveTypeName: 'Sick Leave', employmentType: EmploymentType.probation, eligible: true, daysPerYear: new Decimal(4.0) },
    { leaveTypeName: 'Sick Leave', employmentType: EmploymentType.permanent, eligible: true, daysPerYear: null },
    // Earned Leave
    { leaveTypeName: 'Earned Leave', employmentType: EmploymentType.intern, eligible: false, daysPerYear: null },
    { leaveTypeName: 'Earned Leave', employmentType: EmploymentType.probation, eligible: false, daysPerYear: null },
    { leaveTypeName: 'Earned Leave', employmentType: EmploymentType.permanent, eligible: true, daysPerYear: null },
    // Annual Leave (Accrued)
    { leaveTypeName: 'Annual Leave (Accrued)', employmentType: EmploymentType.intern, eligible: true, daysPerYear: null },
    { leaveTypeName: 'Annual Leave (Accrued)', employmentType: EmploymentType.probation, eligible: true, daysPerYear: null },
    { leaveTypeName: 'Annual Leave (Accrued)', employmentType: EmploymentType.permanent, eligible: true, daysPerYear: null },
  ];

  for (const pd of policyDefinitions) {
    const lt = leaveTypeMap.get(pd.leaveTypeName);
    if (!lt) continue;
    await prisma.leaveTypePolicy.upsert({
      where: {
        leaveTypeId_employmentType: {
          leaveTypeId: lt.id,
          employmentType: pd.employmentType,
        },
      },
      update: {
        eligible: pd.eligible,
        daysPerYear: pd.daysPerYear,
      },
      create: {
        orgId: org.id,
        leaveTypeId: lt.id,
        employmentType: pd.employmentType,
        eligible: pd.eligible,
        daysPerYear: pd.daysPerYear,
      },
    });
  }

  // Upsert upfront balances for Ian Intern & Priya Probation based on their policies
  const upfrontPolicyTypes = await prisma.leaveType.findMany({
    where: {
      orgId: org.id,
      name: { in: ['Casual Leave', 'Sick Leave', 'Earned Leave'] },
    },
    include: { policies: true },
  });

  for (const eu of employmentDemoUsers) {
    const u = userMap.get(eu.email);
    for (const lt of upfrontPolicyTypes) {
      const quota = getQuotaFor({ employmentType: eu.employmentType }, lt);
      if (!quota.eligible || quota.daysPerYear === null) continue;

      await prisma.leaveBalance.upsert({
        where: {
          userId_leaveTypeId_year: {
            userId: u.id,
            leaveTypeId: lt.id,
            year: currentLeaveYear,
          },
        },
        update: {
          allocated: quota.daysPerYear,
        },
        create: {
          orgId: org.id,
          userId: u.id,
          leaveTypeId: lt.id,
          year: currentLeaveYear,
          allocated: quota.daysPerYear,
          used: new Decimal(0),
          pending: new Decimal(0),
        },
      });
    }
  }

  // Run idempotent monthly accrual catch-up for Acme org
  const accrualSvc = new AccrualService(
    prisma as any,
    new LeaveYearService(),
    new ClockService(),
    new AuditService(prisma as any),
  );
  const demoAccrual = await accrualSvc.runForOrg(org.id);
  console.log(
    `✓ Employment-type demo users, policies & monthly accrual ready (creditsCreated: ${demoAccrual.creditsCreated}, totalCreditedDays: ${demoAccrual.totalCreditedDays})`,
  );

  // 10. Initial Audit Logs (for Owner Audit Trail)
  const existingAuditCount = await prisma.auditLog.count({ where: { orgId: org.id } });
  if (existingAuditCount === 0) {
    await prisma.auditLog.createMany({
      data: [
        {
          orgId: org.id,
          actorId: hrUser.id,
          targetUserId: staff1.id,
          action: 'BALANCE_ALLOCATED',
          reason: `Annual leave balance allocation for ${currentLeaveYear}`,
          metadata: { year: currentLeaveYear },
        },
        {
          orgId: org.id,
          actorId: hrUser.id,
          targetUserId: staff1.id,
          action: 'LEAVE_APPROVED',
          reason: 'Approved for family trip',
          metadata: { source: 'seed-demo' },
        },
        {
          orgId: org.id,
          actorId: hrUser.id,
          targetUserId: staff1.id,
          action: 'LEAVE_REJECTED',
          reason: 'Release freeze week',
          metadata: { source: 'seed-demo' },
        },
      ],
    });
    console.log(`✓ Initial audit logs seeded`);
  }

  // 10. Second Demo Organization: Globex (idempotent, for multi-org platform view)
  console.log('10. Upserting Second Demo Organization: Globex...');
  let globexOrg = await prisma.organization.findFirst({
    where: { name: 'Globex' },
  });
  let globexOwner = await prisma.user.findUnique({
    where: { email: 'owner@globex.com' },
  });

  if (!globexOrg && !globexOwner) {
    const rootActor = await prisma.user.findFirst({
      where: { role: Role.root },
      select: { id: true },
    });

    const created = await prisma.$transaction(async (tx) => {
      const createdOrg = await tx.organization.create({
        data: {
          name: 'Globex',
          status: OrgStatus.active,
          timezone: 'Asia/Kolkata',
          financialYearStartMonth: 4,
          workingDays: [1, 2, 3, 4, 5],
          backdateAllowedDays: 7,
        },
      });

      const createdOwner = await tx.user.create({
        data: {
          orgId: createdOrg.id,
          email: 'owner@globex.com',
          name: 'Hank Scorpio',
          passwordHash,
          role: Role.org_owner,
          mustChangePassword: false,
          active: true,
        },
      });

      if (rootActor) {
        await tx.auditLog.create({
          data: {
            orgId: createdOrg.id,
            actorId: rootActor.id,
            targetUserId: createdOwner.id,
            action: 'ORG_CREATED',
            reason: 'Organization created by platform root',
            metadata: {
              orgName: createdOrg.name,
              ownerEmail: createdOwner.email,
              source: 'seed-demo',
            },
          },
        });
      }

      return { createdOrg, createdOwner };
    });

    globexOrg = created.createdOrg;
    globexOwner = created.createdOwner;
    console.log(`✓ Second demo org ready: ${globexOrg.name} (${globexOwner.email})`);
  } else {
    console.log(`✓ Second demo org already exists (${globexOrg?.name ?? 'Globex'})`);
  }

  console.log('\n======================================================');
  console.log('🎉 DEMO DATA SEEDED SUCCESSFULLY!');
  console.log('Credentials (Password for all demo accounts: ' + DEMO_PASSWORD + '):');
  console.log('  - Org Owner: owner@acme.com');
  console.log('  - HR Admin: hr@acme.com');
  console.log('  - Engineering Manager: manager1@acme.com');
  console.log('  - Design Manager: manager2@acme.com');
  console.log('  - Staff 1 (Standard 5-day): staff1@acme.com');
  console.log('  - Staff 2 (Saturday Half): staff2@acme.com');
  console.log('  - Staff 3 (Alternate 1st & 3rd Off): staff3@acme.com');
  console.log('  - Staff 4 (Alternate 2nd & 4th Off): staff4@acme.com');
  console.log('  - Staff 5 (Default 5-day Fallback): staff5@acme.com');
  console.log('======================================================\n');
}

seedDemoData()
  .catch((err) => {
    console.error('Failed to seed demo data:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
