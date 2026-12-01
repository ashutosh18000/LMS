import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { safeArray, hasUnexpectedShape, safeString } from '../../lib/safe-data';
import { formatCalendarDate } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { UnexpectedShapeBanner } from '../../components/ui/UnexpectedShapeBanner';
import { AlertCircle } from 'lucide-react';

interface PlatformAuditItem {
  id: string;
  action: string;
  orgId: string | null;
  orgName: string | null;
  actor: { id: string; name: string; email: string } | null;
  reason: string | null;
  createdAt: string;
}

export const PlatformAuditLogsPage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [orgIdFilter, setOrgIdFilter] = useState('');
  const limit = 20;

  const { data: orgsData } = useQuery<any>({
    queryKey: ['platform-orgs-filter'],
    queryFn: () => apiRequest('/platform/organizations?limit=100'),
  });
  const orgOptions = safeArray<any>(orgsData, 'platformOrgsFilter');

  const queryParams = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (orgIdFilter) {
    queryParams.set('orgId', orgIdFilter);
  }

  const { data, isLoading, error } = useQuery<any>({
    queryKey: ['platform-audit-logs', page, orgIdFilter],
    queryFn: () => apiRequest(`/platform/audit-logs?${queryParams.toString()}`),
  });

  const unexpectedShape =
    !isLoading && !error && hasUnexpectedShape(data, undefined, 'platformAuditLogs');
  const logs: PlatformAuditItem[] = safeArray(data, 'platformAuditLogs');
  const total: number = typeof data?.total === 'number' ? data.total : logs.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Platform Audit Log
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Immutable trail of platform-level administrative actions
          </p>
        </div>

        <div className="w-full sm:w-64">
          <select
            value={orgIdFilter}
            onChange={(e) => {
              setOrgIdFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Organizations</option>
            {orgOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{getFriendlyErrorMessage(error)}</span>
        </div>
      )}

      {unexpectedShape && <UnexpectedShapeBanner context="platform audit logs" />}

      {!isLoading && !error && !unexpectedShape && logs.length === 0 && (
        <Card className="p-8 text-center text-slate-400">
          <p className="font-semibold text-slate-600 text-xs">
            No platform audit logs found.
          </p>
        </Card>
      )}

      {logs.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                <tr>
                  <th className="p-3">Action</th>
                  <th className="p-3">Organization</th>
                  <th className="p-3">Reason</th>
                  <th className="p-3">Actor</th>
                  <th className="p-3">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50">
                    <td className="p-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-slate-100 text-slate-800 border border-slate-200">
                        {safeString(log.action, 'UNKNOWN')}
                      </span>
                    </td>
                    <td className="p-3 font-medium text-slate-900 whitespace-nowrap">
                      {safeString(log.orgName, '-')}
                    </td>
                    <td className="p-3 text-slate-600 max-w-md">
                      {safeString(log.reason, '-')}
                    </td>
                    <td className="p-3 text-slate-700 whitespace-nowrap">
                      {safeString(log.actor?.name, 'System')}
                      {log.actor?.email && (
                        <span className="block text-[10px] text-slate-400 font-mono">
                          {log.actor.email}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">
                      {formatCalendarDate(log.createdAt)}{' '}
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
