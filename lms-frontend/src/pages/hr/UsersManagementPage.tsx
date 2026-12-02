import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { safeArray, hasUnexpectedShape } from '../../lib/safe-data';
import type {
  EmploymentType,
  PaginatedUsersResponse,
  User,
  WorkScheduleTemplate,
} from '../../types/api';
import {
  employmentTypeBadgeColor,
  formatCalendarDate,
  formatEmploymentTypeLabel,
  getTodayDateString,
  roleBadgeColor,
} from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { Modal } from '../../components/ui/modal';
import { SearchableSelect } from '../../components/ui/searchable-select';
import { UnexpectedShapeBanner } from '../../components/ui/UnexpectedShapeBanner';
import {
  AlertCircle,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  KeyRound,
  Pencil,
  Search,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';

export const UsersManagementPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [page, setPage] = useState(1);

  // Modals state
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [empTypeTarget, setEmpTypeTarget] = useState<User | null>(null);
  const [isConfirmTypeOpen, setIsConfirmTypeOpen] = useState(false);
  const [scheduleTarget, setScheduleTarget] = useState<User | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(() => getTodayDateString());

  // Add User Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [role, setRole] = useState<'staff' | 'manager'>('staff');
  const [department, setDepartment] = useState('');
  const [managerId, setManagerId] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('permanent');
  const [joinedOn, setJoinedOn] = useState(() => getTodayDateString());
  const [probationEndDate, setProbationEndDate] = useState('');

  // Edit User Form State
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'staff' | 'manager'>('staff');
  const [editDepartment, setEditDepartment] = useState('');
  const [editManagerId, setEditManagerId] = useState('');
  const [editJoinedOn, setEditJoinedOn] = useState('');
  const [editProbationEndDate, setEditProbationEndDate] = useState('');

  // Change Employment Type Form State
  const [newEmploymentType, setNewEmploymentType] = useState<EmploymentType>('permanent');
  const [newProbationEndDate, setNewProbationEndDate] = useState('');
  const [typeChangeReason, setTypeChangeReason] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Fetch paginated users
  const { data, isLoading } = useQuery<PaginatedUsersResponse>({
    queryKey: ['users-list', page, searchTerm, roleFilter],
    queryFn: () =>
      apiRequest<PaginatedUsersResponse>('/users', {
        params: { page, limit: 15, search: searchTerm || undefined, role: roleFilter || undefined },
      }),
  });

  // Fetch managers for assignment
  const { data: managersData } = useQuery<PaginatedUsersResponse>({
    queryKey: ['users-managers'],
    queryFn: () => apiRequest<PaginatedUsersResponse>('/users?role=manager&limit=50'),
  });

  // Fetch schedule templates
  const { data: templates = [] } = useQuery<WorkScheduleTemplate[]>({
    queryKey: ['schedule-templates-active'],
    queryFn: () => apiRequest<WorkScheduleTemplate[]>('/schedule-templates'),
  });

  const invalidateUserAndBalanceQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['users-list'] });
    queryClient.invalidateQueries({ queryKey: ['users-managers'] });
    queryClient.invalidateQueries({ queryKey: ['my-balances'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-me'] });
  };

  // Create User Mutation
  const createUserMutation = useMutation({
    mutationFn: (body: any) => apiRequest('/users', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setIsAddUserOpen(false);
      setModalError(null);
      setName('');
      setEmail('');
      setTempPassword('');
      setDepartment('');
      setManagerId('');
      setEmploymentType('permanent');
      setJoinedOn(getTodayDateString());
      setProbationEndDate('');
      setFeedback({ type: 'success', message: 'Employee account created successfully!' });
      invalidateUserAndBalanceQueries();
    },
    onError: (err) => {
      const msg = getFriendlyErrorMessage(err);
      setModalError(msg);
      setFeedback({ type: 'error', message: msg });
    },
  });

  // Edit User Mutation
  const updateUserMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) =>
      apiRequest(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      setEditingUser(null);
      setModalError(null);
      setFeedback({ type: 'success', message: 'Employee details updated successfully!' });
      invalidateUserAndBalanceQueries();
    },
    onError: (err) => {
      const msg = getFriendlyErrorMessage(err);
      setModalError(msg);
      setFeedback({ type: 'error', message: msg });
    },
  });

  // Change Employment Type Mutation
  const changeEmploymentTypeMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) =>
      apiRequest(`/users/${id}/employment-type`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      setIsConfirmTypeOpen(false);
      setEmpTypeTarget(null);
      setModalError(null);
      setTypeChangeReason('');
      setNewProbationEndDate('');
      setFeedback({
        type: 'success',
        message: 'Employment type updated and balances synchronized.',
      });
      invalidateUserAndBalanceQueries();
    },
    onError: (err) => {
      setIsConfirmTypeOpen(false);
      const msg = getFriendlyErrorMessage(err);
      setModalError(msg);
      setFeedback({ type: 'error', message: msg });
    },
  });

  // Assign Schedule Mutation
  const assignScheduleMutation = useMutation({
    mutationFn: ({ userId, body }: { userId: string; body: any }) =>
      apiRequest(`/users/${userId}/schedule`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setScheduleTarget(null);
      setFeedback({ type: 'success', message: 'Work schedule template assigned successfully!' });
      queryClient.invalidateQueries({ queryKey: ['users-list'] });
    },
    onError: (err) => {
      setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) });
    },
  });

  // Deactivate Mutation
  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/users/${id}/deactivate`, { method: 'PATCH' }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'User deactivated.' });
      queryClient.invalidateQueries({ queryKey: ['users-list'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  // Reactivate Mutation
  const reactivateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/users/${id}/reactivate`, { method: 'PATCH' }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'User reactivated.' });
      queryClient.invalidateQueries({ queryKey: ['users-list'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  // Reset Password Mutation
  const resetPasswordMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/users/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ tempPassword: 'DefaultPassword123!' }),
      }),
    onSuccess: () => {
      setFeedback({
        type: 'success',
        message: 'Password reset to DefaultPassword123! (must change on next login).',
      });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  const openAddUserModal = () => {
    setModalError(null);
    setName('');
    setEmail('');
    setTempPassword('');
    setRole('staff');
    setDepartment('');
    setManagerId('');
    setEmploymentType('permanent');
    setJoinedOn(getTodayDateString());
    setProbationEndDate('');
    setIsAddUserOpen(true);
  };

  const openEditModal = (emp: User) => {
    setModalError(null);
    setEditingUser(emp);
    setEditName(emp.name);
    setEditRole(emp.role === 'manager' ? 'manager' : 'staff');
    setEditDepartment(emp.department || '');
    setEditManagerId(emp.managerId || '');
    const rawJoined = emp.joinedOn || emp.joiningDate || '';
    setEditJoinedOn(rawJoined ? rawJoined.split('T')[0] : '');
    setEditProbationEndDate(emp.probationEndDate ? emp.probationEndDate.split('T')[0] : '');
  };

  const openChangeTypeModal = (emp: User) => {
    setModalError(null);
    setEmpTypeTarget(emp);
    const current = emp.employmentType ?? 'permanent';
    const nextDefault: EmploymentType = current === 'permanent' ? 'probation' : 'permanent';
    setNewEmploymentType(nextDefault);
    setNewProbationEndDate('');
    setTypeChangeReason('');
    setIsConfirmTypeOpen(false);
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (tempPassword.length < 8) {
      setModalError('Temporary password must be at least 8 characters long.');
      return;
    }
    if (!joinedOn) {
      setModalError('Joined On date is required.');
      return;
    }

    createUserMutation.mutate({
      name: name.trim(),
      email: email.trim(),
      tempPassword,
      role,
      department: department.trim() || undefined,
      managerId: role === 'staff' && managerId ? managerId : undefined,
      employmentType,
      joinedOn,
      probationEndDate:
        employmentType === 'probation' && probationEndDate ? probationEndDate : undefined,
    });
  };

  const handleUpdateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setModalError(null);
    if (!editName.trim()) {
      setModalError('Name is required.');
      return;
    }

    updateUserMutation.mutate({
      id: editingUser.id,
      body: {
        name: editName.trim(),
        role: editRole,
        department: editDepartment.trim() || undefined,
        managerId: editRole === 'manager' ? null : editManagerId || null,
        joinedOn: editJoinedOn || undefined,
        probationEndDate:
          editingUser.employmentType === 'probation'
            ? editProbationEndDate || null
            : undefined,
      },
    });
  };

  const handleOpenTypeConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (typeChangeReason.trim().length < 5) {
      setModalError('Reason must be at least 5 characters long.');
      return;
    }
    setIsConfirmTypeOpen(true);
  };

  const handleConfirmChangeType = () => {
    if (!empTypeTarget) return;
    changeEmploymentTypeMutation.mutate({
      id: empTypeTarget.id,
      body: {
        employmentType: newEmploymentType,
        reason: typeChangeReason.trim(),
        probationEndDate:
          newEmploymentType === 'probation' && newProbationEndDate
            ? newProbationEndDate
            : undefined,
      },
    });
  };

  const handleAssignSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget || !selectedTemplateId) return;
    assignScheduleMutation.mutate({
      userId: scheduleTarget.id,
      body: { templateId: selectedTemplateId, effectiveFrom },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Workforce Directory</h1>
          <p className="text-xs text-slate-500 mt-1">
            Manage staff, managers, employment types, schedule assignments, and credentials
          </p>
        </div>
        <Button onClick={openAddUserModal}>
          <UserPlus className="w-4 h-4 mr-1.5" /> Add Employee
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
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="text-xs font-bold px-1">&times;</button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name or email..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Roles</option>
          <option value="staff">Staff</option>
          <option value="manager">Manager</option>
        </select>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
        </div>
      )}

      {data && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                <tr>
                  <th className="p-3.5">Employee</th>
                  <th className="p-3.5">Role</th>
                  <th className="p-3.5">Employment Type</th>
                  <th className="p-3.5">Department</th>
                  <th className="p-3.5">Manager</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hasUnexpectedShape(data, 'items', 'users') ? (
                  <tr>
                    <td colSpan={7} className="p-4">
                      <UnexpectedShapeBanner context="employees" />
                    </td>
                  </tr>
                ) : safeArray(data?.items, 'users').length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-slate-400">
                      No employees match your search criteria.
                    </td>
                  </tr>
                ) : (
                  safeArray<User>(data?.items, 'users').map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="p-3.5 font-medium text-slate-800">
                        <div className="font-semibold text-slate-900">{emp.name}</div>
                        <div className="text-[11px] text-slate-400">{emp.email}</div>
                      </td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border uppercase ${roleBadgeColor(emp.role)}`}>
                          {emp.role}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${employmentTypeBadgeColor(
                            emp.employmentType,
                          )}`}
                        >
                          {formatEmploymentTypeLabel(emp.employmentType)}
                        </span>
                        {emp.employmentType === 'probation' && emp.probationEndDate && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            Ends: {formatCalendarDate(emp.probationEndDate)}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-slate-600">{emp.department || '—'}</td>
                      <td className="p-3.5 text-slate-600">{emp.manager?.name || '—'}</td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${emp.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                          {emp.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="p-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          title="Edit Employee"
                          onClick={() => openEditModal(emp)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          title="Change Employment Type"
                          onClick={() => openChangeTypeModal(emp)}
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 text-purple-600" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          title="Assign Schedule"
                          onClick={() => {
                            setScheduleTarget(emp);
                            setSelectedTemplateId(templates[0]?.id || '');
                          }}
                        >
                          <Calendar className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          title="Reset Password"
                          onClick={() => resetPasswordMutation.mutate(emp.id)}
                        >
                          <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                        </Button>
                        {emp.active ? (
                          <Button
                            variant="destructive"
                            size="sm"
                            title="Deactivate"
                            onClick={() => deactivateMutation.mutate(emp.id)}
                          >
                            <UserX className="w-3.5 h-3.5" />
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            title="Reactivate"
                            onClick={() => reactivateMutation.mutate(emp.id)}
                          >
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add User Modal */}
      <Modal
        isOpen={isAddUserOpen}
        onClose={() => setIsAddUserOpen(false)}
        title="Create Employee Account"
        description="Add a new staff or manager user to the organization"
      >
        <form onSubmit={handleCreateUser} className="space-y-4 pt-2">
          {modalError && isAddUserOpen && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{modalError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. John Doe"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. john@acme.com"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Temporary Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'staff' | 'manager')}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              >
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Engineering"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Employment Type</label>
              <select
                value={employmentType}
                onChange={(e) => {
                  const next = e.target.value as EmploymentType;
                  setEmploymentType(next);
                  if (next !== 'probation') setProbationEndDate('');
                }}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              >
                <option value="permanent">Permanent</option>
                <option value="probation">Probation</option>
                <option value="intern">Intern</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Joined On</label>
              <input
                type="date"
                required
                value={joinedOn}
                onChange={(e) => setJoinedOn(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>
          </div>

          {employmentType === 'probation' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Probation End Date (Optional, HR Reference)
              </label>
              <input
                type="date"
                value={probationEndDate}
                onChange={(e) => setProbationEndDate(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>
          )}

          {role === 'staff' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reports To (Manager)</label>
              <SearchableSelect
                value={managerId}
                onChange={setManagerId}
                placeholder="No manager (direct report to owner/HR)"
                emptyText="No managers found"
                options={[
                  { value: '', label: 'No manager (direct report to owner/HR)' },
                  ...safeArray<User>(managersData?.items, 'managers').map((m) => ({
                    value: m.id,
                    label: m.name,
                    hint: m.email,
                  })),
                ]}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setIsAddUserOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createUserMutation.isPending}>
              Create User
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Employee Modal */}
      <Modal
        isOpen={!!editingUser}
        onClose={() => setEditingUser(null)}
        title={`Edit Employee — ${editingUser?.name ?? ''}`}
        description="Update profile details, manager assignment, and joining/probation dates"
      >
        <form onSubmit={handleUpdateUser} className="space-y-4 pt-2">
          {modalError && editingUser && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{modalError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as 'staff' | 'manager')}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              >
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <input
                type="text"
                value={editDepartment}
                onChange={(e) => setEditDepartment(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Joined On</label>
              <input
                type="date"
                required
                value={editJoinedOn}
                onChange={(e) => setEditJoinedOn(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1">Employment Type</span>
              <div className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-700">
                {formatEmploymentTypeLabel(editingUser?.employmentType)}
              </div>
            </div>
          </div>

          {editingUser?.employmentType === 'probation' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Probation End Date (Optional, HR Reference)
              </label>
              <input
                type="date"
                value={editProbationEndDate}
                onChange={(e) => setEditProbationEndDate(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>
          )}

          {editRole === 'staff' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reports To (Manager)</label>
              <SearchableSelect
                value={editManagerId}
                onChange={setEditManagerId}
                placeholder="No manager (direct report to owner/HR)"
                emptyText="No managers found"
                options={[
                  { value: '', label: 'No manager (direct report to owner/HR)' },
                  ...safeArray<User>(managersData?.items, 'managers')
                    .filter((m) => m.id !== editingUser?.id)
                    .map((m) => ({
                      value: m.id,
                      label: m.name,
                      hint: m.email,
                    })),
                ]}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={updateUserMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Change Employment Type Modal */}
      <Modal
        isOpen={!!empTypeTarget}
        onClose={() => {
          if (!changeEmploymentTypeMutation.isPending) {
            setEmpTypeTarget(null);
            setIsConfirmTypeOpen(false);
          }
        }}
        title="Change Employment Type"
        description={
          empTypeTarget
            ? `Update employment status for ${empTypeTarget.name} (effective today)`
            : undefined
        }
      >
        {!isConfirmTypeOpen ? (
          <form onSubmit={handleOpenTypeConfirm} className="space-y-4 pt-2">
            {modalError && empTypeTarget && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between">
              <span className="text-slate-600">Current Employment Type</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${employmentTypeBadgeColor(
                  empTypeTarget?.employmentType,
                )}`}
              >
                {formatEmploymentTypeLabel(empTypeTarget?.employmentType)}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Employment Type
              </label>
              <select
                value={newEmploymentType}
                onChange={(e) => {
                  const next = e.target.value as EmploymentType;
                  setNewEmploymentType(next);
                  if (next !== 'probation') setNewProbationEndDate('');
                }}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              >
                {(['intern', 'probation', 'permanent'] as EmploymentType[])
                  .filter((t) => t !== (empTypeTarget?.employmentType ?? 'permanent'))
                  .map((t) => (
                    <option key={t} value={t}>
                      {formatEmploymentTypeLabel(t)}
                    </option>
                  ))}
              </select>
            </div>

            {newEmploymentType === 'probation' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Probation End Date (Optional)
                </label>
                <input
                  type="date"
                  value={newProbationEndDate}
                  onChange={(e) => setNewProbationEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reason for Change (Required, min 5 chars)
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={typeChangeReason}
                onChange={(e) => setTypeChangeReason(e.target.value)}
                placeholder="e.g. Completed probation period and confirmed as permanent employee"
                className="w-full p-2.5 text-xs rounded-xl border border-slate-300"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" type="button" onClick={() => setEmpTypeTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">Continue</Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 pt-2 text-xs text-slate-600">
            <p>
              Confirm changing{' '}
              <strong className="text-slate-900">{empTypeTarget?.name}</strong> from{' '}
              <strong className="text-slate-900">
                {formatEmploymentTypeLabel(empTypeTarget?.employmentType)}
              </strong>{' '}
              to{' '}
              <strong className="text-slate-900">
                {formatEmploymentTypeLabel(newEmploymentType)}
              </strong>{' '}
              effective today?
            </p>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 space-y-1">
              <p className="font-semibold">What happens on confirmation:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Pending monthly accruals up to today are settled under the current type.</li>
                <li>Positive upfront quota differences are added pro-rata with an audit entry.</li>
                <li>Future monthly accruals and leave eligibility apply the new type.</li>
              </ul>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                type="button"
                disabled={changeEmploymentTypeMutation.isPending}
                onClick={() => setIsConfirmTypeOpen(false)}
              >
                Back
              </Button>
              <Button
                type="button"
                isLoading={changeEmploymentTypeMutation.isPending}
                onClick={handleConfirmChangeType}
              >
                Confirm &amp; Update
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Assign Schedule Modal */}
      <Modal
        isOpen={!!scheduleTarget}
        onClose={() => setScheduleTarget(null)}
        title="Assign Work Schedule"
        description={`Assign schedule template for ${scheduleTarget?.name}`}
      >
        <form onSubmit={handleAssignSchedule} className="space-y-4 pt-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Schedule Template</label>
            <select
              required
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
            >
              <option value="">Select a schedule template</option>
              {safeArray(templates, 'templates').map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (Saturday: {t.saturdayMode})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Effective From Date</label>
            <input
              type="date"
              required
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setScheduleTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={assignScheduleMutation.isPending}>
              Assign Schedule
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
