import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

dotenv.config();

const BASE_URL = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
const ROOT_EMAIL = process.env.ROOT_EMAIL;
const ROOT_PASSWORD = process.env.ROOT_PASSWORD;

interface EndpointCheck {
  screen: string;
  endpoint: string;
  expectedShape: string;
  frontendReadsFrom: string;
  check: (data: unknown) => { ok: boolean; arrayLen: string; actualShape: string };
}

function describeShape(data: unknown): {
  topLevel: string;
  arrayLen: string;
} {
  if (Array.isArray(data)) {
    return { topLevel: `Array(${data.length})`, arrayLen: String(data.length) };
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const keys = Object.keys(obj);
    const lens: string[] = [];
    for (const k of keys) {
      if (Array.isArray(obj[k])) {
        lens.push(`${k}:${(obj[k] as unknown[]).length}`);
      } else if (obj[k] && typeof obj[k] === 'object') {
        const nested = obj[k] as Record<string, unknown>;
        for (const nk of Object.keys(nested)) {
          if (Array.isArray(nested[nk])) {
            lens.push(`${k}.${nk}:${(nested[nk] as unknown[]).length}`);
          }
        }
      }
    }
    return {
      topLevel: `{ ${keys.join(', ')} }`,
      arrayLen: lens.length > 0 ? lens.join(', ') : 'n/a',
    };
  }
  return { topLevel: typeof data, arrayLen: 'n/a' };
}

function expectArray(key?: string) {
  return (data: unknown) => {
    const { topLevel, arrayLen } = describeShape(data);
    if (!key) {
      return { ok: Array.isArray(data), arrayLen, actualShape: topLevel };
    }
    const parts = key.split('.');
    let cur: any = data;
    for (const p of parts) {
      if (cur && typeof cur === 'object' && p in cur) {
        cur = cur[p];
      } else {
        cur = undefined;
        break;
      }
    }
    return { ok: Array.isArray(cur), arrayLen, actualShape: topLevel };
  };
}

function expectObjectKeys(keys: string[]) {
  return (data: unknown) => {
    const { topLevel, arrayLen } = describeShape(data);
    const ok =
      !!data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      keys.every((k) => k in (data as Record<string, unknown>));
    return { ok, arrayLen, actualShape: topLevel };
  };
}

const currentYear = new Date().getFullYear();
const todayIso = new Date().toISOString().slice(0, 10);
const nextMonthIso = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);

const ROLE_CHECKS: Record<string, EndpointCheck[]> = {
  staff1: [
    {
      screen: 'StaffDashboardPage',
      endpoint: '/dashboard/me',
      expectedShape: '{ balances: [], upcomingLeaves: [], pendingRequests: { items: [] }, upcomingHolidays: [] }',
      frontendReadsFrom: 'data.balances, data.upcomingLeaves, data.pendingRequests.items',
      check: (data) => {
        const obj = expectObjectKeys(['balances', 'upcomingLeaves', 'pendingRequests', 'upcomingHolidays'])(data);
        const itemsOk = Array.isArray((data as any)?.pendingRequests?.items);
        return { ...obj, ok: obj.ok && itemsOk };
      },
    },
    {
      screen: 'MyBalancesPage',
      endpoint: `/me/balances?year=${currentYear}`,
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'data.items',
      check: expectArray('items'),
    },
    {
      screen: 'MyRequestsPage',
      endpoint: '/leave-requests/mine?limit=50',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'data.items',
      check: expectArray('items'),
    },
    {
      screen: 'HolidaysPage',
      endpoint: `/holidays?year=${currentYear}`,
      expectedShape: 'Array',
      frontendReadsFrom: 'data (Array)',
      check: expectArray(),
    },
    {
      screen: 'MyTeamPage',
      endpoint: '/my-team/availability/today',
      expectedShape: '{ members: [] }',
      frontendReadsFrom: 'safeArray(data?.members)',
      check: expectArray('members'),
    },
    {
      screen: 'ApplyLeavePage (leaveTypes)',
      endpoint: '/leave-types',
      expectedShape: 'Array',
      frontendReadsFrom: 'data (Array)',
      check: expectArray(),
    },
    {
      screen: 'NotificationBell (unread)',
      endpoint: '/notifications/unread-count',
      expectedShape: '{ unreadCount }',
      frontendReadsFrom: 'data.unreadCount',
      check: expectObjectKeys(['unreadCount']),
    },
    {
      screen: 'NotificationBell (list)',
      endpoint: '/notifications?limit=25',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'safeArray(data?.items)',
      check: expectArray('items'),
    },
  ],
  manager1: [
    {
      screen: 'ManagerDashboardPage',
      endpoint: '/dashboard/team',
      expectedShape: '{ today: { counts, members }, upcoming: [] }',
      frontendReadsFrom: 'data.today.counts, data.today.members, data.upcoming',
      check: expectObjectKeys(['today', 'upcoming']),
    },
    {
      screen: 'TeamAvailabilityCalendarPage (range)',
      endpoint: `/team/availability?from=${todayIso}&to=${nextMonthIso}`,
      expectedShape: '{ holidays: [], members: [] }',
      frontendReadsFrom: 'data.holidays, data.members',
      check: expectObjectKeys(['holidays', 'members']),
    },
    {
      screen: 'TeamAvailabilityCalendarPage (today)',
      endpoint: '/team/availability/today',
      expectedShape: '{ counts, members: [] }',
      frontendReadsFrom: 'data.counts, data.members',
      check: expectArray('members'),
    },
    {
      screen: 'NotificationBell (list)',
      endpoint: '/notifications?limit=25',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'safeArray(data?.items)',
      check: expectArray('items'),
    },
  ],
  hr: [
    {
      screen: 'HrDashboardPage',
      endpoint: '/dashboard/hr',
      expectedShape: '{ pendingApprovalsCount, onLeaveToday, headcount, thisMonth, upcomingHolidays }',
      frontendReadsFrom: 'data.pendingApprovalsCount, data.onLeaveToday, data.headcount',
      check: expectObjectKeys(['pendingApprovalsCount', 'onLeaveToday', 'headcount']),
    },
    {
      screen: 'ApprovalsInboxPage',
      endpoint: '/approvals/pending',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'data.items',
      check: expectArray('items'),
    },
    {
      screen: 'UsersManagementPage (users)',
      endpoint: '/users?limit=20&page=1',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'safeArray(data?.items)',
      check: expectArray('items'),
    },
    {
      screen: 'UsersManagementPage / ScheduleTemplatesPage',
      endpoint: '/schedule-templates',
      expectedShape: 'Array',
      frontendReadsFrom: 'safeArray(templates) / data (Array)',
      check: expectArray(),
    },
    {
      screen: 'LeaveTypesPage',
      endpoint: '/leave-types',
      expectedShape: 'Array',
      frontendReadsFrom: 'data (Array)',
      check: expectArray(),
    },
    {
      screen: 'ManageHolidaysPage',
      endpoint: `/holidays/manage?year=${currentYear}`,
      expectedShape: 'Array',
      frontendReadsFrom: 'data (Array)',
      check: expectArray(),
    },
    {
      screen: 'ReportsPage (balance-summary)',
      endpoint: `/reports/balance-summary?year=${currentYear}`,
      expectedShape: '{ rows: [], totals: { byDepartment: [], byLeaveType: [] } }',
      frontendReadsFrom: 'safeArray(data?.rows), safeArray(data?.totals?.byDepartment)',
      check: expectArray('rows'),
    },
    {
      screen: 'ReportsPage (utilization)',
      endpoint: `/reports/utilization?from=${todayIso}&to=${nextMonthIso}&groupBy=department`,
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'safeArray(data?.items)',
      check: expectArray('items'),
    },
    {
      screen: 'NotificationBell (list)',
      endpoint: '/notifications?limit=25',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'safeArray(data?.items)',
      check: expectArray('items'),
    },
  ],
  owner: [
    {
      screen: 'OwnerDashboardPage',
      endpoint: '/dashboard/owner',
      expectedShape: '{ pendingApprovalsCount, onLeaveToday, headcount, activeHrAdmins, recentAudit }',
      frontendReadsFrom: 'data.headcount, data.activeHrAdmins, data.onLeaveToday, data.pendingApprovalsCount',
      check: expectObjectKeys(['pendingApprovalsCount', 'onLeaveToday', 'headcount', 'activeHrAdmins']),
    },
    {
      screen: 'OrgSettingsPage',
      endpoint: '/org/settings',
      expectedShape: '{ id, name, timezone, financialYearStartMonth, workingDays, backdateAllowedDays }',
      frontendReadsFrom: 'data.name, data.timezone, data.workingDays, ...',
      check: expectObjectKeys(['id', 'name', 'timezone', 'workingDays']),
    },
    {
      screen: 'AuditLogsPage',
      endpoint: '/org/audit-logs?limit=50',
      expectedShape: 'Array or { items: [] }',
      frontendReadsFrom: 'safeArray(logsData)',
      check: (data) => {
        const a = expectArray()(data);
        if (a.ok) return a;
        return expectArray('items')(data);
      },
    },
    {
      screen: 'NotificationBell (list)',
      endpoint: '/notifications?limit=25',
      expectedShape: '{ items: [] }',
      frontendReadsFrom: 'safeArray(data?.items)',
      check: expectArray('items'),
    },
  ],
  root: [
    {
      screen: 'PlatformOrganizationsPage',
      endpoint: '/platform/organizations',
      expectedShape: 'Array or { items: [] }',
      frontendReadsFrom: 'safeArray(rawOrgsData)',
      check: (data) => {
        const a = expectArray()(data);
        if (a.ok) return a;
        return expectArray('items')(data);
      },
    },
  ],
};

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Login failed for ${email} (${res.status}): ${text}`);
  }
  const json = (await res.json()) as { accessToken?: string };
  if (!json.accessToken) {
    throw new Error(`No accessToken in login response for ${email}`);
  }
  return json.accessToken;
}

async function main() {
  if (!DEMO_PASSWORD) {
    console.error('❌ DEMO_PASSWORD environment variable is required (not hardcoded).');
    process.exit(1);
  }

  const dumpIdx = process.argv.indexOf('--dump-samples');
  const dumpPath = dumpIdx !== -1 ? process.argv[dumpIdx + 1] : null;
  const samples: Record<string, unknown> = {};

  const accounts: Array<{ key: string; email: string; password: string }> = [
    { key: 'staff1', email: 'staff1@acme.com', password: DEMO_PASSWORD },
    { key: 'manager1', email: 'manager1@acme.com', password: DEMO_PASSWORD },
    { key: 'hr', email: 'hr@acme.com', password: DEMO_PASSWORD },
    { key: 'owner', email: 'owner@acme.com', password: DEMO_PASSWORD },
  ];

  if (ROOT_EMAIL && ROOT_PASSWORD) {
    accounts.push({ key: 'root', email: ROOT_EMAIL, password: ROOT_PASSWORD });
  } else {
    console.log('ℹ️  ROOT_EMAIL or ROOT_PASSWORD not set in env — skipping root role.');
  }

  const mismatches: Array<{ role: string; screen: string; endpoint: string; detail: string }> = [];

  for (const acc of accounts) {
    console.log(`\n=== Role: ${acc.key} (${acc.email}) ===`);
    let token: string;
    try {
      token = await login(acc.email, acc.password);
    } catch (err: any) {
      console.error(`  ❌ ${err.message}`);
      continue;
    }

    const checks = ROLE_CHECKS[acc.key] ?? [];
    for (const c of checks) {
      const res = await fetch(`${BASE_URL}${c.endpoint}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });

      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }

      const result = c.check(body);
      const statusStr = `${res.status}`;
      const matchStr = res.ok && result.ok ? 'MATCH' : 'MISMATCH';

      console.log(
        `  [${matchStr}] ${c.screen} | GET ${c.endpoint} | status=${statusStr} | topLevel=${result.actualShape} | len=${result.arrayLen} | frontend=${c.frontendReadsFrom}`,
      );

      if (dumpPath && res.ok) {
        samples[`${acc.key}:${c.endpoint}`] = body;
      }

      if (!res.ok || !result.ok) {
        mismatches.push({
          role: acc.key,
          screen: c.screen,
          endpoint: c.endpoint,
          detail: `status=${statusStr}, actual=${result.actualShape}, expected=${c.expectedShape}`,
        });
      }
    }
  }

  if (dumpPath) {
    fs.mkdirSync(path.dirname(dumpPath), { recursive: true });
    fs.writeFileSync(dumpPath, JSON.stringify(samples, null, 2));
    console.log(`\n📦 Saved response samples to ${dumpPath}`);
  }

  console.log('\n=== MISMATCH SUMMARY ===');
  if (mismatches.length === 0) {
    console.log('✅ All checked endpoints matched expected frontend shapes!');
  } else {
    for (const m of mismatches) {
      console.log(`❌ [${m.role}] ${m.screen} (${m.endpoint}): ${m.detail}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
