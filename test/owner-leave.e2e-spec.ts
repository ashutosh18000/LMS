import * as path from 'path';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as dotenv from 'dotenv';
import { OrgStatus, Portion, Prisma, RequestStatus, Role, SegmentStatus } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { ClockService } from '../src/common/services/clock.service';
import { AuditAction } from '../src/audit/audit.service';
import { cleanTestDatabase } from './test-helpers';

dotenv.config({ path: path.resolve(__dirname, '../.env.test') });

if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.DIRECT_URL = process.env.TEST_DIRECT_URL;
}

describe('Org Owner Auto-Approved Leave E2E', () => {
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
    clockService.setFixedToday('2026-12-01');
    await cleanTestDatabase(prisma);
  });

  async function setupOrgAndUsers() {
    const org = await prisma.organization.create({
      data: {
        name: 'Owner Leave Org',
        status: OrgStatus.active,
        financialYearStartMonth: 1,
        timezone: 'UTC',
      },
    });

    const sched = await prisma.workScheduleTemplate.create({
      data: {
        orgId: org.id,
        name: 'Standard 5-Day',
        saturdayMode: 'off',
        active: true,
      },
    });

    const passwordHash = await passwordService.hash('Password123!');

    const owner = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'owner@acme.com',
        name: 'Alice Owner',
        role: Role.org_owner,
        passwordHash,
        mustChangePassword: false,
        active: true,
      },
    });

    const hr = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'hr@acme.com',
        name: 'Bob HR',
        role: Role.hr_admin,
        passwordHash,
        mustChangePassword: false,
        active: true,
      },
    });

    const manager = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'manager@acme.com',
        name: 'Carol Manager',
        role: Role.manager,
        passwordHash,
        mustChangePassword: false,
        active: true,
      },
    });

    const staff = await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'staff@acme.com',
        name: 'Dave Staff',
        role: Role.staff,
        managerId: manager.id,
        passwordHash,
        mustChangePassword: false,
        active: true,
      },
    });

    for (const u of [owner, hr, manager, staff]) {
      await prisma.employeeSchedule.create({
        data: {
          orgId: org.id,
          userId: u.id,
          templateId: sched.id,
          effectiveFrom: new Date('2026-01-01T00:00:00Z'),
          createdBy: owner.id,
        },
      });
    }

    const casual = await prisma.leaveType.create({
      data: {
        orgId: org.id,
        name: 'Annual Secret Leave',
        isWfh: false,
        paid: true,
        halfDayAllowed: true,
        deductsBalance: true,
        daysPerYear: 10,
        active: true,
      },
    });

    for (const u of [owner, hr, staff]) {
      await prisma.leaveBalance.create({
        data: {
          orgId: org.id,
          userId: u.id,
          leaveTypeId: casual.id,
          year: 2026,
          allocated: new Prisma.Decimal(10),
          used: new Prisma.Decimal(0),
          pending: new Prisma.Decimal(0),
        },
      });
    }

    const login = async (email: string) => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Password123!' });
      return res.body.accessToken as string;
    };

    const [ownerToken, hrToken, managerToken, staffToken] = await Promise.all([
      login('owner@acme.com'),
      login('hr@acme.com'),
      login('manager@acme.com'),
      login('staff@acme.com'),
    ]);

    return {
      org,
      owner,
      hr,
      manager,
      staff,
      casual,
      ownerToken,
      hrToken,
      managerToken,
      staffToken,
    };
  }

  it('auto-approves org_owner leave, deducts used balance directly, logs audit, and notifies only HR', async () => {
    const { org, owner, hr, manager, staff, casual, ownerToken, hrToken, managerToken, staffToken } =
      await setupOrgAndUsers();

    const secretReason = 'Private family medical trip';
    const applyRes = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reason: secretReason,
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-03',
            endDate: '2026-12-04',
            portion: Portion.full,
          },
        ],
      });

    expect(applyRes.status).toBe(201);
    expect(applyRes.body.status).toBe(RequestStatus.approved);
    expect(applyRes.body.decidedBy).toBeNull();
    expect(applyRes.body.decidedAt).toBeTruthy();
    expect(applyRes.body.segments[0].status).toBe(SegmentStatus.approved);
    expect(Number(applyRes.body.countedDays)).toBe(2);

    // Balance moved straight to used (not pending)
    const bal = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: owner.id,
          leaveTypeId: casual.id,
          year: 2026,
        },
      },
    });
    expect(Number(bal?.used)).toBe(2);
    expect(Number(bal?.pending)).toBe(0);

    // Audit log has LEAVE_AUTO_APPROVED
    const audit = await prisma.auditLog.findFirst({
      where: { orgId: org.id, action: AuditAction.LEAVE_AUTO_APPROVED },
    });
    expect(audit).toBeTruthy();
    expect(audit?.actorId).toBe(owner.id);
    expect(audit?.targetUserId).toBe(owner.id);

    // HR received sanitized notification
    const hrNotifs = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(hrNotifs.status).toBe(200);
    expect(hrNotifs.body.items).toHaveLength(1);
    const hrNotif = hrNotifs.body.items[0];
    expect(hrNotif.title).toContain('Alice Owner will be on leave');
    expect(hrNotif.title).toContain('3 Dec');
    expect(hrNotif.title).toContain('4 Dec');
    expect(hrNotif.body).toContain('Full Day');
    // Must NOT contain reason or leave type name
    expect(JSON.stringify(hrNotif)).not.toContain(secretReason);
    expect(JSON.stringify(hrNotif)).not.toContain('Annual Secret Leave');

    // Owner, Manager, Staff did NOT receive notification
    for (const token of [ownerToken, managerToken, staffToken]) {
      const res = await request(app.getHttpServer())
        .get('/notifications')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(0);
    }

    // Owner's request is NOT in HR's /approvals/pending
    const pendingRes = await request(app.getHttpServer())
      .get('/approvals/pending')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.items.find((i: any) => i.id === applyRes.body.id)).toBeUndefined();

    // HR trying to decide on owner's request gets 403
    const decideRes = await request(app.getHttpServer())
      .post(`/approvals/${applyRes.body.id}/decide`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        decisions: [{ segmentId: applyRes.body.segments[0].id, action: 'approve' }],
      });
    expect([403, 409]).toContain(decideRes.status);

    // Unused references check
    expect(hr.id).toBeTruthy();
    expect(manager.id).toBeTruthy();
    expect(staff.id).toBeTruthy();
  });

  it('allows org_owner to cancel approved leave, refunds balance, zeroes occupancy, and notifies HR', async () => {
    const { owner, casual, ownerToken, hrToken } = await setupOrgAndUsers();

    const applyRes = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reason: 'Owner trip to cancel',
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-07',
            endDate: '2026-12-08',
            portion: Portion.full,
          },
        ],
      });
    expect(applyRes.status).toBe(201);
    const requestId = applyRes.body.id;

    const cancelRes = await request(app.getHttpServer())
      .post(`/leave-requests/${requestId}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe(RequestStatus.cancelled);

    // Balance refunded
    const bal = await prisma.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: owner.id,
          leaveTypeId: casual.id,
          year: 2026,
        },
      },
    });
    expect(Number(bal?.used)).toBe(0);
    expect(Number(bal?.pending)).toBe(0);

    // Occupancy zeroed
    const days = await prisma.leaveSegmentDay.findMany({ where: { requestId } });
    expect(days.every((d) => Number(d.occupancy) === 0)).toBe(true);

    // HR got cancellation notification
    const hrNotifs = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(hrNotifs.body.items.some((n: any) => n.type === 'leave_cancelled')).toBe(true);
  });

  it('enforces per-user overlap (409 for owner same dates, 201 for another user) and balance check', async () => {
    const { casual, ownerToken, staffToken } = await setupOrgAndUsers();

    const res1 = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reason: 'First owner leave',
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-10',
            endDate: '2026-12-10',
            portion: Portion.full,
          },
        ],
      });
    expect(res1.status).toBe(201);

    // Owner applying same date -> 409
    const overlapRes = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reason: 'Duplicate owner leave',
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-10',
            endDate: '2026-12-10',
            portion: Portion.full,
          },
        ],
      });
    expect(overlapRes.status).toBe(409);

    // Staff applying same date -> 201 (per-user overlap)
    const staffRes = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        reason: 'Staff same day leave',
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-10',
            endDate: '2026-12-10',
            portion: Portion.full,
          },
        ],
      });
    expect(staffRes.status).toBe(201);

    // Owner exceeding remaining balance (9 left, requesting 10 working days) -> rejected
    const tooMuchRes = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reason: 'Too many days',
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-14',
            endDate: '2026-12-25',
            portion: Portion.full,
          },
        ],
      });
    expect(tooMuchRes.status).toBe(400);
    expect(tooMuchRes.body.code).toBe('INSUFFICIENT_BALANCE');
  });

  it('regression: hr_admin leave remains pending, cannot self-decide, and only org_owner can decide', async () => {
    const { casual, hrToken, ownerToken } = await setupOrgAndUsers();

    const hrApply = await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        reason: 'HR leave request',
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-11',
            endDate: '2026-12-11',
            portion: Portion.full,
          },
        ],
      });
    expect(hrApply.status).toBe(201);
    expect(hrApply.body.status).toBe(RequestStatus.pending);

    // HR cannot self-decide
    const selfDecide = await request(app.getHttpServer())
      .post(`/approvals/${hrApply.body.id}/decide`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        decisions: [{ segmentId: hrApply.body.segments[0].id, action: 'approve' }],
      });
    expect(selfDecide.status).toBe(403);

    // Owner can decide
    const ownerDecide = await request(app.getHttpServer())
      .post(`/approvals/${hrApply.body.id}/decide`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        decisions: [{ segmentId: hrApply.body.segments[0].id, action: 'approve' }],
      });
    expect(ownerDecide.status).toBe(200);
    expect(ownerDecide.body.status).toBe(RequestStatus.approved);
  });

  it('counts owner leave on HR dashboard on-leave-today and preserves manager privacy', async () => {
    const { casual, ownerToken, hrToken, managerToken } = await setupOrgAndUsers();

    const secretReason = 'Confidential owner reason';
    await request(app.getHttpServer())
      .post('/leave-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        reason: secretReason,
        segments: [
          {
            leaveTypeId: casual.id,
            startDate: '2026-12-01',
            endDate: '2026-12-01',
            portion: Portion.full,
          },
        ],
      });

    // HR Dashboard counts owner in onLeaveToday
    const hrDash = await request(app.getHttpServer())
      .get('/dashboard/hr')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(hrDash.status).toBe(200);
    expect(hrDash.body.onLeaveToday.leave).toBe(1);

    // Owner personal dashboard returns balances
    const ownerDash = await request(app.getHttpServer())
      .get('/dashboard/me')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerDash.status).toBe(200);
    expect(ownerDash.body.balances.length).toBeGreaterThan(0);
    expect(Number(ownerDash.body.balances[0].used)).toBe(1);

    // Manager endpoints do not leak owner's reason or leave type name
    for (const ep of [
      '/notifications',
      '/team/availability?from=2026-12-01&to=2026-12-05',
      '/dashboard/team',
    ]) {
      const res = await request(app.getHttpServer())
        .get(ep)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(res.status).toBe(200);
      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain(secretReason);
      expect(bodyStr).not.toContain('Annual Secret Leave');
    }
  });
});
