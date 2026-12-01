import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { safeArray, hasUnexpectedShape, safeString } from '../../lib/safe-data';
import { formatCalendarDate } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Modal } from '../../components/ui/modal';
import { PasswordInput } from '../../components/ui/password-input';
import { Skeleton } from '../../components/ui/skeleton';
import { UnexpectedShapeBanner } from '../../components/ui/UnexpectedShapeBanner';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronRight,
  Plus,
  Search,
} from 'lucide-react';

interface PlatformOrgListItem {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  timezone: string;
  createdAt: string;
  owner: { id: string; name: string; email: string } | null;
  activeUsersCount: number;
}

export const PlatformOrganizationsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'suspended'>('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  // Create Organization Form
  const [orgName, setOrgName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const queryParams = new URLSearchParams({ limit: '50' });
  if (statusFilter) queryParams.set('status', statusFilter);
  if (search.trim()) queryParams.set('search', search.trim());

  const {
    data: rawOrgsData,
    isLoading,
    error,
  } = useQuery<any>({
    queryKey: ['platform-orgs', statusFilter, search.trim()],
    queryFn: () => apiRequest(`/platform/organizations?${queryParams.toString()}`),
  });

  const unexpectedShape =
    !isLoading && !error && hasUnexpectedShape(rawOrgsData, undefined, 'organizations');
  const orgs: PlatformOrgListItem[] = safeArray(rawOrgsData, 'organizations');

  const createMutation = useMutation({
    mutationFn: (body: {
      orgName: string;
      ownerName: string;
      ownerEmail: string;
      tempPassword: string;
    }) =>
      apiRequest('/platform/organizations', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      setIsCreateOpen(false);
      setOrgName('');
      setOwnerName('');
      setOwnerEmail('');
      setTempPassword('');
      setFormError(null);
      setFeedback({
        type: 'success',
        message: 'Organization and owner provisioned successfully.',
      });
      queryClient.invalidateQueries({ queryKey: ['platform-orgs'] });
      queryClient.invalidateQueries({ queryKey: ['platform-stats'] });
      queryClient.invalidateQueries({ queryKey: ['platform-audit-logs'] });
    },
    onError: (err) => {
      setFormError(getFriendlyErrorMessage(err));
    },
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!orgName.trim() || !ownerName.trim() || !ownerEmail.trim()) {
      setFormError('Organization name, owner name, and owner email are required.');
      return;
    }
    if (tempPassword.length < 8) {
      setFormError('Temporary password must be at least 8 characters long.');
      return;
    }

    createMutation.mutate({
      orgName: orgName.trim(),
      ownerName: ownerName.trim(),
      ownerEmail: ownerEmail.trim(),
      tempPassword,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Organizations
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Manage tenant organizations, owners, and platform status
          </p>
        </div>
        <Button
          onClick={() => {
            setFormError(null);
            setIsCreateOpen(true);
          }}
        >
          <Plus className="w-4 h-4 mr-1.5" />
          Create Organization
        </Button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold px-1"
          >
            &times;
          </button>
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by organization name or owner email..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as '' | 'active' | 'suspended')
          }
          className="sm:w-44 px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {isLoading && <Skeleton className="h-64 rounded-2xl" />}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{getFriendlyErrorMessage(error)}</span>
        </div>
      )}

      {unexpectedShape && <UnexpectedShapeBanner context="organizations" />}

      {!isLoading && !error && !unexpectedShape && orgs.length === 0 && (
        <Card className="p-8 text-center text-slate-400">
          <p className="font-semibold text-slate-600 text-xs">
            No organizations found matching your filters.
          </p>
        </Card>
      )}

      {orgs.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                <tr>
                  <th className="p-3">Organization</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Owner</th>
                  <th className="p-3">Users</th>
                  <th className="p-3">Created</th>
                  <th className="p-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orgs.map((org) => (
                  <tr
                    key={org.id}
                    onClick={() => navigate(`/platform/organizations/${org.id}`)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="p-3 font-semibold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{safeString(org.name, 'Unnamed')}</span>
                      </div>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${
                          org.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {org.status}
                      </span>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      {org.owner ? (
                        <div>
                          <span className="font-medium text-slate-800 block">
                            {org.owner.name}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {org.owner.email}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="p-3 font-semibold text-slate-700 whitespace-nowrap">
                      {org.activeUsersCount ?? 0}
                    </td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">
                      {formatCalendarDate(org.createdAt)}
                    </td>
                    <td className="p-3 text-right">
                      <ChevronRight className="w-4 h-4 text-slate-400 inline-block" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Organization Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create Organization"
        description="Provision a new organization and its initial Organization Owner"
      >
        <form onSubmit={handleCreate} className="space-y-4 pt-2">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Organization Name
            </label>
            <input
              type="text"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="e.g. Acme Technologies"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Owner Name
            </label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="e.g. Alice Owner"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Owner Email
            </label>
            <input
              type="email"
              required
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
              placeholder="e.g. alice@acme.com"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Temporary Password (min 8 characters)
            </label>
            <PasswordInput
              required
              minLength={8}
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              placeholder="Temporary password"
              className="px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              type="button"
              onClick={() => setIsCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create Organization
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
