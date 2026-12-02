import * as path from 'path';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as dotenv from 'dotenv';
import {
  AccrualMode,
  EmploymentType,
  OrgStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { ClockService } from '../src/common/services/clock.service';
import { AuditAction } from '../src/audit/audit.service';
import { cleanTestDatabase, seedTestRootUser } from './test-helpers';

dotenv.config({ path: path.resolve(__dirname, '../.env.test') });

if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.DIRECT_URL = process.env.TEST_DIRECT_URL;
}

describe('Employment Type, Leave Policies & Monthly Accrual E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let passwordService: PasswordService;
  let clockService: ClockService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();
    prisma = app.get<PrismaService>(PrismaService);
    passwordService = app.get<PasswordService>(PasswordService);
    clockService = app.get<ClockService>(ClockService);
  });

  afterAll(async () => {
    clockService.setFixedToday(null);
    await app.close();
  });

  beforeEach(async () => {
    await cleanTestDatabase(prisma);
    clockService.setFixedToday('2026-07-10'); // Month 4 in April FY (Apr, May, Jun, Jul = 4 months)
  });

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password });
    expect(res.status).toBe(200);
    return res.body.accessToken as string;
  }

  async function setupOrgAndActors() {
    const org = await prisma.organization.create({
      data: {
        name: 'Policy Test Org',
        status: OrgStatus.active,
        timezone: 'Asia/Kolkata',
        financialYearStartMonth: 4,
        workingDays: [1, 2, 3, 4, 5],
        backdateAllowedDays: 7,
      },
    });

    const hash = await passwordService.hash('Pass1234!');

    const owner = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'owner@policy.com',
        name: 'Owner User',
        passwordHash: hash,
        role: Role.org_owner,
        employmentType: EmploymentType.permanent,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    const hr = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'hr@policy.com',
        name: 'HR Admin',
        passwordHash: hash,
        role: Role.hr_admin,
        employmentType: EmploymentType.permanent,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    const manager = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'mgr@policy.com',
        name: 'Manager User',
        passwordHash: hash,
        role: Role.manager,
        employmentType: EmploymentType.permanent,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    const [ownerToken, hrToken, managerToken] = await Promise.all([
      loginAs('owner@policy.com', 'Pass1234!'),
      loginAs('hr@policy.com', 'Pass1234!'),
      loginAs('mgr@policy.com', 'Pass1234!'),
    ]);

    return { org, owner, hr, manager, ownerToken, hrToken, managerToken, hash };
  }

  it('defaults new users to permanent, exposes own employmentType in /auth/me, and preserves upfront behavior', async () => {
    const { hrToken } = await setupOrgAndActors();

    const createRes = await request(app.getHttpServer())
      .post('/users')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        name: 'Default Permanent',
        email: 'perm@policy.com',
        role: 'staff',
        tempPassword: 'StaffPass123!',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.employmentType).toBe('permanent');
    expect(createRes.body.joinedOn).toBeDefined();

    // Update password or login? Staff has mustChangePassword=true; create direct user or change password
    await prisma.user.update({
      where: { id: createRes.body.id },
      data: { mustChangePassword: false },
    });
    const staffToken = await loginAs('perm@policy.com', 'StaffPass123!');

    const meRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.employmentType).toBe('permanent');
    expect(meRes.body.probationEndDate).toBeUndefined();
  });

  it('enforces LeaveTypePolicy eligibility (intern 403 LEAVE_TYPE_NOT_ELIGIBLE) and reduced probation quota', async () => {
    const { org, hrToken, hash } = await setupOrgAndActors();

    const intern = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'intern@policy.com',
        name: 'Ian Intern',
        passwordHash: hash,
        role: Role.staff,
        employmentType: EmploymentType.intern,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        joiningDate: new Date('2026-04-01T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    const probation = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'prob@policy.com',
        name: 'Priya Probation',
        passwordHash: hash,
        role: Role.staff,
        employmentType: EmploymentType.probation,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        joiningDate: new Date('2026-04-01T00:00:00.000Z'),
        probationEndDate: new Date('2026-09-30T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    // Create leave type with policies: permanent=12, probation=6, intern=ineligible
    const ltRes = await request(app.getHttpServer())
      .post('/leave-types')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        name: 'Casual Leave',
        paid: true,
        deductsBalance: true,
        daysPerYear: 12,
        isWfh: false,
        halfDayAllowed: true,
        carryForwardMax: 0,
        accrualMode: 'upfront',
        policies: [
          { employmentType: 'intern', eligible: false, daysPerYear: 5 },
          { employmentType: 'probation', eligible: true, daysPerYear: 6 },
          { employmentType: 'permanent', eligible: true, daysPerYear: null },
        ],
      });

    expect(ltRes.status).toBe(201);
    const casualTypeId = ltRes.body.id;

    // Bulk allocate for 2026: skips intern, allocates 6 for probation, 12 for permanent
    const allocRes = await request(app.getHttpServer())
      .post('/balances/allocate')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ year: 2026 });
    expect(allocRes.status).toBe(200);

    const internBal = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: intern.id,
          leaveTypeId: casualTypeId,
          year: 2026,
        },
      },
    });
    expect(internBal).toBeNull();

    const probBal = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: probation.id,
          leaveTypeId: casualTypeId,
          year: 2026,
        },
      },
    });
    expect(Number(probBal!.allocated)).toBe(6);

    const [internToken, probToken] = await Promise.all([
      loginAs('intern@policy.com', 'Pass1234!'),
      loginAs('prob@policy.com', 'Pass1234!'),
    ]);

    // Intern dropdown and balances exclude ineligible Casual Leave
    const internTypesRes = await request(app.getHttpServer())
      .get('/leave-types')
      .set('Authorization', `Bearer ${internToken}`);
    expect(internTypesRes.status).toBe(200);
    expect(internTypesRes.body.some((t: any) => t.id === casualTypeId)).toBe(false);

    const internMyBalRes = await request(app.getHttpServer())
      .get('/me/balances?year=2026')
      .set('Authorization', `Bearer ${internToken}`);
    expect(internMyBalRes.status).toBe(200);
    expect(
      internMyBalRes.body.items.some((i: any) => i.leaveTypeId === casualTypeId),
    ).toBe(false);

    // Intern preview and create for ineligible type -> 403 LEAVE_TYPE_NOT_ELIGIBLE
    const leavePayload = {
      reason: 'Personal day',
      segments: [
        {
          leaveTypeId: casualTypeId,
          startDate: '2026-07-13',
          endDate: '2026-07-13',
          portion: 'full',
        },
      ],
    };

    const previewIneligible = await request(app.getHttpServer())
      .post('/leave-requests/preview')
      .set('Authorization', `Bearer ${internToken}`)
      .send(leavePayload);
    expect(previewIneligible.status).toBe(403);
    expect(previewIneligible.body.code).toBe('LEAVE_TYPE_NOT_ELIGIBLE');

    const createIneligible = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${internToken}`)
      .send(leavePayload);
    expect(createIneligible.status).toBe(403);
    expect(createIneligible.body.code).toBe('LEAVE_TYPE_NOT_ELIGIBLE');

    // Probation sees reduced quota (6) in /me/balances
    const probMyBalRes = await request(app.getHttpServer())
      .get('/me/balances?year=2026')
      .set('Authorization', `Bearer ${probToken}`);
    expect(probMyBalRes.status).toBe(200);
    const probItem = probMyBalRes.body.items.find(
      (i: any) => i.leaveTypeId === casualTypeId,
    );
    expect(Number(probItem.allocated)).toBe(6);
  });

  it('handles employment type transitions with accrual catch-up, upfront pro-rata delta, audit log, and permission checks', async () => {
    const { org, owner, hr, manager, ownerToken, hrToken, managerToken, hash } =
      await setupOrgAndActors();

    // Fixed date: 2026-10-10 (month 7 of Apr FY -> 6 months remaining: Oct..Mar)
    clockService.setFixedToday('2026-10-10');

    const staff = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'emp.switch@policy.com',
        name: 'Switch Employee',
        passwordHash: hash,
        role: Role.staff,
        managerId: manager.id,
        employmentType: EmploymentType.probation,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        joiningDate: new Date('2026-04-01T00:00:00.000Z'),
        probationEndDate: new Date('2026-09-30T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });
    const staffToken = await loginAs('emp.switch@policy.com', 'Pass1234!');

    // Upfront Type A: probation=6, permanent=12 -> diff=6 * 6/12 = +3.0
    const upfrontType = await prisma.leaveType.create({
      data: {
        orgId: org.id,
        name: 'Upfront Casual',
        paid: true,
        deductsBalance: true,
        daysPerYear: new Prisma.Decimal(12),
        accrualMode: AccrualMode.upfront,
        halfDayAllowed: true,
        active: true,
        policies: {
          create: [
            {
              orgId: org.id,
              employmentType: EmploymentType.probation,
              eligible: true,
              daysPerYear: new Prisma.Decimal(6),
            },
            {
              orgId: org.id,
              employmentType: EmploymentType.permanent,
              eligible: true,
              daysPerYear: null,
            },
          ],
        },
      },
    });

    // Monthly Type B: probation=6 (0.5/mo -> 7 months Apr..Oct = 3.50), permanent=12 (1.0/mo from Nov onwards)
    const monthlyType = await prisma.leaveType.create({
      data: {
        orgId: org.id,
        name: 'Monthly Earned',
        paid: true,
        deductsBalance: true,
        daysPerYear: new Prisma.Decimal(12),
        accrualMode: AccrualMode.monthly,
        halfDayAllowed: true,
        active: true,
        policies: {
          create: [
            {
              orgId: org.id,
              employmentType: EmploymentType.probation,
              eligible: true,
              daysPerYear: new Prisma.Decimal(6),
            },
            {
              orgId: org.id,
              employmentType: EmploymentType.permanent,
              eligible: true,
              daysPerYear: null,
            },
          ],
        },
      },
    });

    // Allocate initial probation upfront balance (6)
    await prisma.leaveBalance.create({
      data: {
        orgId: org.id,
        userId: staff.id,
        leaveTypeId: upfrontType.id,
        year: 2026,
        allocated: new Prisma.Decimal(6),
        used: new Prisma.Decimal(0),
        pending: new Prisma.Decimal(0),
      },
    });

    // Validation & permission checks before valid switch:
    // 1. Backdate/future effectiveDate rejected with 400
    const badEffectiveDate = await request(app.getHttpServer())
      .patch(`/users/${staff.id}/employment-type`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        employmentType: 'permanent',
        reason: 'Confirmed full time',
        effectiveDate: '2026-09-01',
      });
    expect(badEffectiveDate.status).toBe(400);

    // 2. Short reason (< 5 chars) rejected with 400
    const badReason = await request(app.getHttpServer())
      .patch(`/users/${staff.id}/employment-type`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ employmentType: 'permanent', reason: 'ok' });
    expect(badReason.status).toBe(400);

    // 3. Self change -> 403
    const selfChange = await request(app.getHttpServer())
      .patch(`/users/${hr.id}/employment-type`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ employmentType: 'probation', reason: 'Self change test' });
    expect(selfChange.status).toBe(403);

    // 4. Owner cannot be changed -> 400 OWNER_ALWAYS_PERMANENT
    const ownerChange = await request(app.getHttpServer())
      .patch(`/users/${owner.id}/employment-type`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ employmentType: 'intern', reason: 'Try changing owner' });
    expect(ownerChange.status).toBe(400);
    expect(ownerChange.body.code).toBe('OWNER_ALWAYS_PERMANENT');

    // 5. HR Admin cannot change another HR Admin -> 403
    const hr2 = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'hr2@policy.com',
        name: 'Second HR',
        passwordHash: hash,
        role: Role.hr_admin,
        employmentType: EmploymentType.permanent,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });
    const hrChangeHr = await request(app.getHttpServer())
      .patch(`/users/${hr2.id}/employment-type`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ employmentType: 'probation', reason: 'HR trying to change HR' });
    expect(hrChangeHr.status).toBe(403);

    // 6. Staff / Manager get 403
    const staffAttempt = await request(app.getHttpServer())
      .patch(`/users/${staff.id}/employment-type`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ employmentType: 'permanent', reason: 'Unauthorized attempt' });
    expect(staffAttempt.status).toBe(403);

    const mgrAttempt = await request(app.getHttpServer())
      .patch(`/users/${staff.id}/employment-type`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ employmentType: 'permanent', reason: 'Unauthorized manager attempt' });
    expect(mgrAttempt.status).toBe(403);

    // 7. Owner CAN change HR Admin's employment type -> 200
    const ownerChangeHr = await request(app.getHttpServer())
      .patch(`/users/${hr2.id}/employment-type`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ employmentType: 'probation', reason: 'Owner placing HR on probation' });
    expect(ownerChangeHr.status).toBe(200);
    expect(ownerChangeHr.body.user.employmentType).toBe('probation');

    // 8. Valid HR Admin switch of staff: probation -> permanent on 2026-10-10
    const switchRes = await request(app.getHttpServer())
      .patch(`/users/${staff.id}/employment-type`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        employmentType: 'permanent',
        reason: 'Confirmed after probation review',
      });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.effectiveDate).toBe('2026-10-10');
    expect(switchRes.body.user.employmentType).toBe('permanent');
    expect(switchRes.body.user.probationEndDate).toBeNull();

    // Upfront balance: 6 + roundToHalf((12-6)*6/12) = 6 + 3 = 9
    const upfrontBalAfter = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: staff.id,
          leaveTypeId: upfrontType.id,
          year: 2026,
        },
      },
    });
    expect(Number(upfrontBalAfter!.allocated)).toBe(9);

    const empChangeAdj = await prisma.balanceAdjustment.findFirst({
      where: { balanceId: upfrontBalAfter!.id },
    });
    expect(empChangeAdj).toBeDefined();
    expect(empChangeAdj!.reason).toBe('Employment type change');
    expect(Number(empChangeAdj!.delta)).toBe(3);

    // Monthly balance caught up through Oct (7 months * 0.5 = 3.50) under probation
    const monthlyBalOct = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: staff.id,
          leaveTypeId: monthlyType.id,
          year: 2026,
        },
      },
    });
    expect(Number(monthlyBalOct!.allocated)).toBe(3.5);

    // Advance clock to Nov (month 8): next accrual uses permanent quota (12/12 = +1.00 -> 4.50)
    clockService.setFixedToday('2026-11-05');
    const novAccrualRes = await request(app.getHttpServer())
      .post('/balances/accrual/run')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(novAccrualRes.status).toBe(200);

    const monthlyBalNov = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: staff.id,
          leaveTypeId: monthlyType.id,
          year: 2026,
        },
      },
    });
    expect(Number(monthlyBalNov!.allocated)).toBe(4.5);

    // Audit log check
    const auditEntry = await prisma.auditLog.findFirst({
      where: {
        orgId: org.id,
        targetUserId: staff.id,
        action: AuditAction.EMPLOYMENT_TYPE_CHANGED,
      },
    });
    expect(auditEntry).toBeDefined();
    expect(auditEntry!.reason).toBe('Confirmed after probation review');
    expect((auditEntry!.metadata as any).previousEmploymentType).toBe('probation');
    expect((auditEntry!.metadata as any).newEmploymentType).toBe('permanent');
  });

  it('never exposes employmentType or probationEndDate in manager/team responses', async () => {
    const { org, manager, managerToken, hash } = await setupOrgAndActors();

    await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'sub@policy.com',
        name: 'Subordinate Intern',
        passwordHash: hash,
        role: Role.staff,
        managerId: manager.id,
        employmentType: EmploymentType.intern,
        joinedOn: new Date('2026-04-01T00:00:00.000Z'),
        probationEndDate: new Date('2026-09-30T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    const [teamAvail, teamToday, myTeamAvail, myTeamToday, teamDash, notifs] =
      await Promise.all([
        request(app.getHttpServer())
          .get('/team/availability?from=2026-07-01&to=2026-07-15')
          .set('Authorization', `Bearer ${managerToken}`),
        request(app.getHttpServer())
          .get('/team/availability/today')
          .set('Authorization', `Bearer ${managerToken}`),
        request(app.getHttpServer())
          .get('/my-team/availability?from=2026-07-01&to=2026-07-15')
          .set('Authorization', `Bearer ${managerToken}`),
        request(app.getHttpServer())
          .get('/my-team/availability/today')
          .set('Authorization', `Bearer ${managerToken}`),
        request(app.getHttpServer())
          .get('/dashboard/team')
          .set('Authorization', `Bearer ${managerToken}`),
        request(app.getHttpServer())
          .get('/notifications')
          .set('Authorization', `Bearer ${managerToken}`),
      ]);

    for (const res of [teamAvail, teamToday, myTeamAvail, myTeamToday, teamDash, notifs]) {
      expect(res.status).toBe(200);
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain('employmentType');
      expect(raw).not.toContain('probationEndDate');
    }
  });

  it('runs monthly accrual idempotently (repeat + parallel), enforces joiner pro-rata, insufficient balance, mode change 409, and RBAC 403', async () => {
    const { org, hrToken, hash } = await setupOrgAndActors();
    const rootUser = await seedTestRootUser(prisma, passwordService);
    const rootToken = await loginAs(rootUser.email, 'RootSecret123!');

    // Fixed date: 2026-06-20 (Apr=1, May=2, Jun=3)
    clockService.setFixedToday('2026-06-20');

    // Joiner on May 15 -> accrues May (2) + Jun (3) = 2 months
    const join15 = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'join15@policy.com',
        name: 'Join Fifteenth',
        passwordHash: hash,
        role: Role.staff,
        employmentType: EmploymentType.permanent,
        joinedOn: new Date('2026-05-15T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    // Joiner on May 16 -> skips May, accrues only Jun (3) = 1 month
    const join16 = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'join16@policy.com',
        name: 'Join Sixteenth',
        passwordHash: hash,
        role: Role.staff,
        employmentType: EmploymentType.permanent,
        joinedOn: new Date('2026-05-16T00:00:00.000Z'),
        mustChangePassword: false,
        active: true,
      },
    });

    const monthlyType = await prisma.leaveType.create({
      data: {
        orgId: org.id,
        name: 'Monthly Annual',
        paid: true,
        deductsBalance: true,
        daysPerYear: new Prisma.Decimal(12),
        accrualMode: AccrualMode.monthly,
        halfDayAllowed: true,
        active: true,
      },
    });

    const [join15Token, join16Token] = await Promise.all([
      loginAs('join15@policy.com', 'Pass1234!'),
      loginAs('join16@policy.com', 'Pass1234!'),
    ]);

    // Staff and root get 403 on POST /balances/accrual/run
    const staffRun = await request(app.getHttpServer())
      .post('/balances/accrual/run')
      .set('Authorization', `Bearer ${join15Token}`);
    expect(staffRun.status).toBe(403);

    const rootRun = await request(app.getHttpServer())
      .post('/balances/accrual/run')
      .set('Authorization', `Bearer ${rootToken}`);
    expect(rootRun.status).toBe(403);

    // Run accrual twice in parallel -> never double-credits!
    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post('/balances/accrual/run')
        .set('Authorization', `Bearer ${hrToken}`),
      request(app.getHttpServer())
        .post('/balances/accrual/run')
        .set('Authorization', `Bearer ${hrToken}`),
    ]);
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);

    // Repeat sequential run creates 0 credits
    const repeatRun = await request(app.getHttpServer())
      .post('/balances/accrual/run')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(repeatRun.status).toBe(200);
    expect(repeatRun.body.creditsCreated).toBe(0);

    const bal15 = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: join15.id,
          leaveTypeId: monthlyType.id,
          year: 2026,
        },
      },
    });
    expect(Number(bal15!.allocated)).toBe(2); // May + Jun

    const bal16 = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: join16.id,
          leaveTypeId: monthlyType.id,
          year: 2026,
        },
      },
    });
    expect(Number(bal16!.allocated)).toBe(1); // Jun only

    // Join16 has 1 accrued day (despite 12 yearly quota); requesting 2 days (Mon 22 - Tue 23 Jun) -> INSUFFICIENT_BALANCE
    const overApply = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${join16Token}`)
      .send({
        reason: 'Two days request',
        segments: [
          {
            leaveTypeId: monthlyType.id,
            startDate: '2026-06-22',
            endDate: '2026-06-23',
            portion: 'full',
          },
        ],
      });
    expect(overApply.status).toBe(400);
    expect(overApply.body.code).toBe('INSUFFICIENT_BALANCE');

    // Requesting 1 day succeeds
    const validApply = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${join16Token}`)
      .send({
        reason: 'One day request',
        segments: [
          {
            leaveTypeId: monthlyType.id,
            startDate: '2026-06-22',
            endDate: '2026-06-22',
            portion: 'full',
          },
        ],
      });
    expect(validApply.status).toBe(201);

    // Mode change safety: changing accrualMode while allocated > 0 in current year -> 409
    const blockedModeChange = await request(app.getHttpServer())
      .patch(`/leave-types/${monthlyType.id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ accrualMode: 'upfront' });
    expect(blockedModeChange.status).toBe(409);
    expect(blockedModeChange.body.code).toBe('ACCRUAL_MODE_CHANGE_BLOCKED');

    // Unused type with 0 allocated CAN change accrualMode and logs audit
    const unusedType = await prisma.leaveType.create({
      data: {
        orgId: org.id,
        name: 'Unused Convertible',
        paid: true,
        deductsBalance: true,
        daysPerYear: new Prisma.Decimal(10),
        accrualMode: AccrualMode.upfront,
        halfDayAllowed: true,
        active: true,
      },
    });

    const allowedModeChange = await request(app.getHttpServer())
      .patch(`/leave-types/${unusedType.id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ accrualMode: 'monthly' });
    expect(allowedModeChange.status).toBe(200);
    expect(allowedModeChange.body.accrualMode).toBe('monthly');

    const modeAudit = await prisma.auditLog.findFirst({
      where: {
        orgId: org.id,
        action: AuditAction.LEAVE_TYPE_ACCRUAL_MODE_CHANGED,
      },
    });
    expect(modeAudit).toBeDefined();
    expect((modeAudit!.metadata as any).previousAccrualMode).toBe('upfront');
    expect((modeAudit!.metadata as any).newAccrualMode).toBe('monthly');
  });
});
