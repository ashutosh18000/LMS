import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { safeArray, hasUnexpectedShape, safeString } from '../../lib/safe-data';
import { formatCalendarDate } from '../../lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { UnexpectedShapeBanner } from '../../components/ui/UnexpectedShapeBanner';
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  ChevronRight,
  Users,
} from 'lucide-react';

interface RecentOrg {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  createdAt: string;
}

interface PlatformStatsResponse {
  totalOrganizations: number;
  activeOrganizations: number;
  suspendedOrganizations: number;
  totalActiveUsers: number;
  recentOrganizations: RecentOrg[];
}

export const PlatformDashboardPage: React.FC = () => {
  const navigate = useNavigate();

  const { data, isLoading, error } = useQuery<PlatformStatsResponse>({
    queryKey: ['platform-stats'],
    queryFn: () => apiRequest('/platform/stats'),
  });

  const unexpectedShape =
    !isLoading &&
    !error &&
    hasUnexpectedShape(data, 'recentOrganizations', 'platformStats');
  const recentOrgs: RecentOrg[] = safeArray(
    data?.recentOrganizations,
    'recentOrganizations',
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Platform Dashboard
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          High-level tenant metrics across all organizations on the platform
        </p>
      </div>

      {isLoading && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{getFriendlyErrorMessage(error)}</span>
        </div>
      )}

      {unexpectedShape && <UnexpectedShapeBanner context="platform statistics" />}

      {!isLoading && !error && data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Total Organizations
                  </p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">
                    {data.totalOrganizations ?? 0}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Active Organizations
                  </p>
                  <p className="text-2xl font-bold text-emerald-700 mt-1">
                    {data.activeOrganizations ?? 0}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Suspended Organizations
                  </p>
                  <p className="text-2xl font-bold text-rose-700 mt-1">
                    {data.suspendedOrganizations ?? 0}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Ban className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Total Active Users
                  </p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">
                    {data.totalActiveUsers ?? 0}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base">Recent Organizations</CardTitle>
              <button
                type="button"
                onClick={() => navigate('/platform/organizations')}
                className="text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                View all
              </button>
            </CardHeader>
            <CardContent>
              {recentOrgs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No organizations provisioned yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {recentOrgs.map((org) => (
                    <button
                      key={org.id}
                      type="button"
                      onClick={() => navigate(`/platform/organizations/${org.id}`)}
                      className="w-full py-3 flex items-center justify-between text-left hover:bg-slate-50/80 px-2 rounded-lg transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {safeString(org.name, 'Unnamed Organization')}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Created {formatCalendarDate(org.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase ${
                            org.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {org.status}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};
