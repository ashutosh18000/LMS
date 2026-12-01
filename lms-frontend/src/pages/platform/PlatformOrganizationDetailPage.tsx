import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { safeArray, safeString } from '../../lib/safe-data';
import { formatCalendarDate } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Modal } from '../../components/ui/modal';
import { Skeleton } from '../../components/ui/skeleton';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  KeyRound,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';

interface OrgDetail {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  timezone: string;
  financialYearStartMonth: number;
  workingDays: number[];
  backdateAllowedDays: number;
  createdAt: string;
  updatedAt: string;
  owner: { id: string; name: string; email: string } | null;
  activeUsersCount: number;
}

interface OrgMember {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface PlatformAuditItem {
  id: string;
  action: string;
  orgId: string | null;
  orgName: string | null;
  actor: { id: string; name: string; email: string } | null;
  reason: string | null;
  createdAt: string;
}

const WEEKDAY_NAMES: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

export const PlatformOrganizationDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Suspend / Activate Modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusReason, setStatusReason] = useState('');

  // Replace Owner Modal
  const [replaceModalOpen, setReplaceModalOpen] = useState(false);
  const [newOwnerUserId, setNewOwnerUserId] = useState('');
  const [replaceReason, setReplaceReason] = useState('');

  // Reset Owner Password Modal
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const [resetReason, setResetReason] = useState('');

  const {
    data: org,
    isLoading,
    error,
  } = useQuery<OrgDetail>({
    queryKey: ['platform-org', id],
    queryFn: () => apiRequest(`/platform/organizations/${id}`),
    enabled: Boolean(id),
  });

  const { data: membersData } = useQuery<any>({
    queryKey: ['platform-org-members', id],
    queryFn: () => apiRequest(`/platform/organizations/${id}/members`),
    enabled: Boolean(id),
  });
  const members: OrgMember[] = safeArray(membersData, 'orgMembers');
  const replacementCandidates = members.filter((m) => m.role !== 'org_owner');

  const { data: auditData } = useQuery<any>({
    queryKey: ['platform-org-audit', id],
    queryFn: () => apiRequest(`/platform/audit-logs?orgId=${id}&limit=10`),
    enabled: Boolean(id),
  });
  const auditLogs: PlatformAuditItem[] = safeArray(auditData, 'orgAuditLogs');

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['platform-org', id] });
    queryClient.invalidateQueries({ queryKey: ['platform-org-members', id] });
    queryClient.invalidateQueries({ queryKey: ['platform-org-audit', id] });
    queryClient.invalidateQueries({ queryKey: ['platform-orgs'] });
    queryClient.invalidateQueries({ queryKey: ['platform-stats'] });
    queryClient.invalidateQueries({ queryKey: ['platform-audit-logs'] });
  };

  const toggleStatusMutation = useMutation({
    mutationFn: ({
      action,
      reason,
    }: {
      action: 'suspend' | 'activate';
      reason: string;
    }) =>
      apiRequest(`/platform/organizations/${id}/${action}`, {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: (res: any) => {
      setStatusModalOpen(false);
      setStatusReason('');
      setFeedback({
        type: 'success',
        message: res?.message || 'Organization status updated successfully.',
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) });
    },
  });

  const replaceOwnerMutation = useMutation({
    mutationFn: (body: { newOwnerUserId: string; reason: string }) =>
      apiRequest(`/platform/organizations/${id}/replace-owner`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: (res: any) => {
      setReplaceModalOpen(false);
      setNewOwnerUserId('');
      setReplaceReason('');
      setFeedback({
        type: 'success',
        message: res?.message || 'Organization owner replaced successfully.',
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: (body: { tempPassword: string; reason: string }) =>
      apiRequest(`/platform/organizations/${id}/reset-owner-password`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: (res: any) => {
      setResetModalOpen(false);
      setTempPassword('');
      setResetReason('');
      setFeedback({
        type: 'success',
        message: res?.message || 'Owner password reset successfully.',
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    );
  }

  if (error || !org) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/platform/organizations')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Organizations
        </button>
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error ? getFriendlyErrorMessage(error) : 'Organization not found.'}</span>
        </div>
      </div>
    );
  }

  const isSuspended = org.status === 'suspended';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate('/platform/organizations')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Organizations
          </button>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {org.name}
            </h1>
            <span
              className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border uppercase ${
                isSuspended
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {org.status}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Created on {formatCalendarDate(org.createdAt)} &bull; ID: {org.id}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={isSuspended ? 'default' : 'destructive'}
            size="sm"
            onClick={() => {
              setStatusReason('');
              setStatusModalOpen(true);
            }}
          >
            {isSuspended ? (
              <>
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Activate Org
              </>
            ) : (
              <>
                <Ban className="w-4 h-4 mr-1.5" />
                Suspend Org
              </>
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setNewOwnerUserId('');
              setReplaceReason('');
              setReplaceModalOpen(true);
            }}
          >
            <UserCheck className="w-4 h-4 mr-1.5" />
            Replace Owner
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setTempPassword('');
              setResetReason('');
              setResetModalOpen(true);
            }}
          >
            <KeyRound className="w-4 h-4 mr-1.5" />
            Reset Owner Password
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Info Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600" />
              Organization Settings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Timezone</span>
              <span className="font-medium text-slate-900">{org.timezone}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">FY Start Month</span>
              <span className="font-medium text-slate-900">
                Month {org.financialYearStartMonth}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Working Days</span>
              <span className="font-medium text-slate-900">
                {(org.workingDays || []).map((d) => WEEKDAY_NAMES[d] ?? d).join(', ')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Backdate Limit</span>
              <span className="font-medium text-slate-900">
                {org.backdateAllowedDays} days
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              Organization Owner
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {org.owner ? (
              <>
                <div>
                  <span className="text-slate-500 block">Name</span>
                  <span className="font-semibold text-slate-900">{org.owner.name}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Email</span>
                  <span className="font-mono text-slate-700">{org.owner.email}</span>
                </div>
              </>
            ) : (
              <p className="text-slate-400">No active owner assigned.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              Active Users
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-slate-900">
              {org.activeUsersCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Active members in this organization
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Platform Audit Entries for this Org */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Recent Platform Audit Entries</CardTitle>
        </CardHeader>
        <CardContent>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              No platform audit entries recorded for this organization.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <tr>
                    <th className="p-2.5">Action</th>
                    <th className="p-2.5">Actor</th>
                    <th className="p-2.5">Reason</th>
                    <th className="p-2.5">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="p-2.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded font-mono text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                          {log.action}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-700">
                        {safeString(log.actor?.name, 'System')}
                      </td>
                      <td className="p-2.5 text-slate-600">
                        {safeString(log.reason, '-')}
                      </td>
                      <td className="p-2.5 text-slate-400 whitespace-nowrap">
                        {formatCalendarDate(log.createdAt)}{' '}
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Suspend / Activate Confirmation Modal */}
      <Modal
        isOpen={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        title={isSuspended ? `Activate ${org.name}` : `Suspend ${org.name}`}
        description={
          isSuspended
            ? 'Reactivating allows all active members of this organization to log in again.'
            : 'Suspending immediately blocks all logins and revokes active sessions for this organization.'
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (statusReason.trim().length < 5) {
              setFeedback({
                type: 'error',
                message: 'Reason must be at least 5 characters long.',
              });
              return;
            }
            toggleStatusMutation.mutate({
              action: isSuspended ? 'activate' : 'suspend',
              reason: statusReason.trim(),
            });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Reason (min 5 characters)
            </label>
            <textarea
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Enter administrative reason..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStatusModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={isSuspended ? 'default' : 'destructive'}
              isLoading={toggleStatusMutation.isPending}
            >
              {isSuspended ? 'Confirm Activate' : 'Confirm Suspend'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Replace Owner Modal */}
      <Modal
        isOpen={replaceModalOpen}
        onClose={() => setReplaceModalOpen(false)}
        title={`Replace Owner — ${org.name}`}
        description="The current owner will be demoted to HR Admin and the selected member will become the new Organization Owner."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newOwnerUserId) {
              setFeedback({
                type: 'error',
                message: 'Please select a new owner.',
              });
              return;
            }
            if (replaceReason.trim().length < 5) {
              setFeedback({
                type: 'error',
                message: 'Reason must be at least 5 characters long.',
              });
              return;
            }
            replaceOwnerMutation.mutate({
              newOwnerUserId,
              reason: replaceReason.trim(),
            });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              New Organization Owner
            </label>
            {replacementCandidates.length === 0 ? (
              <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                No other active members are available in this organization.
              </p>
            ) : (
              <select
                required
                value={newOwnerUserId}
                onChange={(e) => setNewOwnerUserId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Select an active member...</option>
                {replacementCandidates.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.email}) — {m.role}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Reason (min 5 characters)
            </label>
            <textarea
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={replaceReason}
              onChange={(e) => setReplaceReason(e.target.value)}
              placeholder="Enter reason for owner replacement..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReplaceModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={replacementCandidates.length === 0}
              isLoading={replaceOwnerMutation.isPending}
            >
              Confirm Replace Owner
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Owner Password Modal */}
      <Modal
        isOpen={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title={`Reset Owner Password — ${org.name}`}
        description="Sets a temporary password and forces the owner to change it on next login."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (tempPassword.length < 8) {
              setFeedback({
                type: 'error',
                message: 'Temporary password must be at least 8 characters long.',
              });
              return;
            }
            if (resetReason.trim().length < 5) {
              setFeedback({
                type: 'error',
                message: 'Reason must be at least 5 characters long.',
              });
              return;
            }
            resetPasswordMutation.mutate({
              tempPassword,
              reason: resetReason.trim(),
            });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Temporary Password (min 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              placeholder="Enter temporary password"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Reason (min 5 characters)
            </label>
            <textarea
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              placeholder="Enter reason for password reset..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              isLoading={resetPasswordMutation.isPending}
            >
              Confirm Reset Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
