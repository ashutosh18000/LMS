import { describe, it, expect, vi, afterEach } from 'vitest';
import { safeArray, hasUnexpectedShape, safeString, safeInitials } from './safe-data';
import samples from './__fixtures__/api-samples.json';

function findSample(prefix: string): any {
  const key = Object.keys(samples).find((k) => k.startsWith(prefix));
  if (!key) {
    throw new Error(`Missing fixture sample for prefix: ${prefix}`);
  }
  return (samples as Record<string, any>)[key];
}

describe('safe-data helpers against real API response samples', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts arrays cleanly from real backend payloads', () => {
    const balances = findSample('staff1:/me/balances');
    expect(safeArray(balances, 'balances').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(balances, 'items', 'balances')).toBe(false);

    const requests = findSample('staff1:/leave-requests/mine');
    expect(safeArray(requests, 'requests').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(requests, 'items', 'requests')).toBe(false);

    const myTeam = findSample('staff1:/my-team/availability/today');
    expect(safeArray(myTeam?.members, 'myTeamMembers').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(myTeam, 'members', 'myTeamMembers')).toBe(false);

    const teamRange = findSample('manager1:/team/availability?');
    expect(safeArray(teamRange?.members, 'teamMembers').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(teamRange, 'members', 'teamMembers')).toBe(false);

    const teamToday = findSample('manager1:/team/availability/today');
    expect(safeArray(teamToday?.members, 'teamTodayMembers').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(teamToday, 'members', 'teamTodayMembers')).toBe(false);

    const approvals = findSample('hr:/approvals/pending');
    expect(safeArray(approvals, 'approvals').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(approvals, 'items', 'approvals')).toBe(false);

    const balanceSummary = findSample('hr:/reports/balance-summary');
    expect(safeArray(balanceSummary, 'balanceRows').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(balanceSummary, 'rows', 'balanceRows')).toBe(false);

    const utilization = findSample('hr:/reports/utilization');
    expect(safeArray(utilization, 'utilItems').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(utilization, 'items', 'utilItems')).toBe(false);

    const auditLogs = findSample('owner:/org/audit-logs');
    expect(safeArray(auditLogs, 'auditLogs').length).toBeGreaterThan(0);
    expect(hasUnexpectedShape(auditLogs, undefined, 'auditLogs')).toBe(false);

    // Platform organizations sample (array or { items })
    const orgsSample = [
      { id: 'org-1', name: 'Acme Technologies', status: 'active' },
    ];
    expect(safeArray(orgsSample, 'organizations')).toHaveLength(1);
    expect(hasUnexpectedShape(orgsSample, undefined, 'organizations')).toBe(false);

    // Platform stats sample
    const platformStatsSample = {
      totalOrganizations: 2,
      activeOrganizations: 1,
      suspendedOrganizations: 1,
      totalActiveUsers: 12,
      recentOrganizations: [
        { id: 'org-2', name: 'Globex', status: 'active', createdAt: '2026-12-01T00:00:00.000Z' },
      ],
    };
    expect(safeArray(platformStatsSample.recentOrganizations, 'recentOrganizations')).toHaveLength(1);
    expect(hasUnexpectedShape(platformStatsSample, 'recentOrganizations', 'platformStats')).toBe(false);
    expect(safeString(platformStatsSample.recentOrganizations[0].name, 'Unnamed')).toBe('Globex');

    // Platform audit logs sample
    const platformAuditSample = {
      items: [
        {
          id: 'audit-1',
          action: 'ORG_CREATED',
          orgId: 'org-2',
          orgName: 'Globex',
          actor: { id: 'root-1', name: 'Platform Root', email: 'root@platform.com' },
          reason: 'Organization created by platform root',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    };
    const auditItems = safeArray(platformAuditSample, 'platformAuditLogs');
    expect(auditItems).toHaveLength(1);
    expect(hasUnexpectedShape(platformAuditSample, 'items', 'platformAuditLogs')).toBe(false);
    expect(safeString(auditItems[0].orgName, '-')).toBe('Globex');
    expect(safeString(auditItems[0].reason, '-')).toBe('Organization created by platform root');
    expect(safeString(null, '-')).toBe('-');
  });

  it('logs console.error in DEV and flags unexpected non-empty shapes', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const badPayload = { unexpectedKey: 'oops' };

    expect(safeArray(badPayload, 'testContext')).toEqual([]);
    expect(hasUnexpectedShape(badPayload, 'items', 'testContext')).toBe(true);
    expect(errorSpy).toHaveBeenCalled();

    // Null/undefined loading state should NOT be flagged as unexpected shape
    expect(hasUnexpectedShape(undefined, 'items', 'loading')).toBe(false);
    expect(hasUnexpectedShape(null, 'items', 'loading')).toBe(false);
  });

  it('guards string methods against null, undefined, and empty values', () => {
    expect(safeString(null)).toBe('?');
    expect(safeString(undefined)).toBe('?');
    expect(safeString('')).toBe('?');
    expect(safeString('Sam Staff')).toBe('Sam Staff');

    expect(safeInitials(null)).toBe('?');
    expect(safeInitials(undefined)).toBe('?');
    expect(safeInitials('')).toBe('?');
    expect(safeInitials('Sam Staff')).toBe('SA');

    // Verify real sample member names work safely with safeInitials
    const myTeam = findSample('staff1:/my-team/availability/today');
    for (const m of safeArray(myTeam?.members, 'myTeamMembers')) {
      expect(safeInitials(m.name).length).toBeGreaterThan(0);
    }
  });
});
