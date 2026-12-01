import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import type { LeaveType } from '../../types/api';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { Modal } from '../../components/ui/modal';
import { Plus, Pencil, AlertCircle, CheckCircle2 } from 'lucide-react';

export const LeaveTypesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<LeaveType | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [unpaidNoLimit, setUnpaidNoLimit] = useState(false);
  const [daysPerYear, setDaysPerYear] = useState<number | ''>(12);
  const [carryForwardMax, setCarryForwardMax] = useState<number>(5);
  const [halfDayAllowed, setHalfDayAllowed] = useState(true);
  const [minNoticeDays, setMinNoticeDays] = useState<number>(0);
  const [isWfh, setIsWfh] = useState(false);
  const [monthlyLimit, setMonthlyLimit] = useState<number | ''>('');

  const { data: leaveTypes = [], isLoading, error } = useQuery<LeaveType[]>({
    queryKey: ['hr-leave-types'],
    queryFn: () => apiRequest<LeaveType[]>('/leave-types'),
  });

  const resetForm = () => {
    setEditingType(null);
    setName('');
    setUnpaidNoLimit(false);
    setDaysPerYear(12);
    setCarryForwardMax(5);
    setHalfDayAllowed(true);
    setMinNoticeDays(0);
    setIsWfh(false);
    setMonthlyLimit('');
  };

  const openCreateModal = () => {
    resetForm();
    setIsModalOpen(true);
  };

  const openEditModal = (lt: LeaveType) => {
    setEditingType(lt);
    setName(lt.name);
    const isUnpaid = !lt.isWfh && !lt.paid && !lt.deductsBalance && lt.daysPerYear === null;
    setUnpaidNoLimit(isUnpaid);
    setDaysPerYear(lt.daysPerYear !== null && lt.daysPerYear !== undefined ? Number(lt.daysPerYear) : '');
    setCarryForwardMax(Number(lt.carryForwardMax ?? 0));
    setHalfDayAllowed(lt.halfDayAllowed);
    setMinNoticeDays(Number(lt.minNoticeDays ?? 0));
    setIsWfh(lt.isWfh);
    setMonthlyLimit(lt.monthlyLimit !== null && lt.monthlyLimit !== undefined ? Number(lt.monthlyLimit) : '');
    setIsModalOpen(true);
  };

  const createMutation = useMutation({
    mutationFn: (body: any) => apiRequest('/leave-types', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setIsModalOpen(false);
      resetForm();
      setFeedback({ type: 'success', message: 'Leave type created successfully!' });
      queryClient.invalidateQueries({ queryKey: ['hr-leave-types'] });
      queryClient.invalidateQueries({ queryKey: ['leave-types-active'] });
      queryClient.invalidateQueries({ queryKey: ['my-balances'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) =>
      apiRequest(`/leave-types/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: () => {
      setIsModalOpen(false);
      resetForm();
      setFeedback({ type: 'success', message: 'Leave type updated successfully!' });
      queryClient.invalidateQueries({ queryKey: ['hr-leave-types'] });
      queryClient.invalidateQueries({ queryKey: ['leave-types-active'] });
      queryClient.invalidateQueries({ queryKey: ['my-balances'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/leave-types/${id}/deactivate`, { method: 'PATCH' }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Leave type deactivated.' });
      queryClient.invalidateQueries({ queryKey: ['hr-leave-types'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/leave-types/${id}/reactivate`, { method: 'PATCH' }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Leave type reactivated.' });
      queryClient.invalidateQueries({ queryKey: ['hr-leave-types'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const resolvedDaysPerYear =
      isWfh || unpaidNoLimit || daysPerYear === '' ? null : Number(daysPerYear);
    const resolvedDeductsBalance =
      isWfh || unpaidNoLimit || resolvedDaysPerYear === null ? false : true;
    const resolvedPaid = isWfh ? true : !unpaidNoLimit;

    const payload: any = {
      name: name.trim(),
      paid: resolvedPaid,
      deductsBalance: resolvedDeductsBalance,
      daysPerYear: resolvedDaysPerYear,
      carryForwardMax: isWfh || unpaidNoLimit || resolvedDaysPerYear === null ? 0 : Number(carryForwardMax),
      halfDayAllowed,
      minNoticeDays: Number(minNoticeDays),
      monthlyLimit: isWfh && monthlyLimit !== '' ? Number(monthlyLimit) : null,
    };

    if (editingType) {
      updateMutation.mutate({ id: editingType.id, body: payload });
    } else {
      createMutation.mutate({ ...payload, isWfh });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Leave Policies & Quotas</h1>
          <p className="text-xs text-slate-500 mt-1">Configure entitlement rules, carry-forward caps and WFH limits</p>
        </div>
        <Button onClick={openCreateModal}>
          <Plus className="w-4 h-4 mr-1.5" /> New Leave Type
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

      {isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Failed to load leave types.</span>
        </div>
      )}

      {leaveTypes.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {leaveTypes.map((t) => {
            const isUnpaidNoLimit = !t.isWfh && !t.paid && !t.deductsBalance;
            return (
              <Card key={t.id} className="hover:shadow-sm transition-shadow">
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900 text-sm truncate">{t.name}</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                        t.isWfh
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : isUnpaidNoLimit
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                      }`}
                    >
                      {t.isWfh ? 'WFH' : isUnpaidNoLimit ? 'Unpaid, no limit' : 'Leave'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-100">
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Days / Year</span>
                      <span className="font-semibold text-slate-800">
                        {isUnpaidNoLimit
                          ? 'Unpaid, no limit'
                          : t.daysPerYear !== null
                            ? `${t.daysPerYear} days`
                            : 'Unlimited'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Carry Forward Cap</span>
                      <span className="font-semibold text-slate-800">{t.carryForwardMax} days</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Half-Day Allowed</span>
                      <span className="font-semibold text-slate-800">{t.halfDayAllowed ? 'Yes' : 'No'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Min Notice</span>
                      <span className="font-semibold text-slate-800">{t.minNoticeDays} days</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${t.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                      {t.active ? 'Active' : 'Inactive'}
                    </span>

                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => openEditModal(t)}>
                        <Pencil className="w-3 h-3 mr-1" />
                        Edit
                      </Button>
                      {t.active ? (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => deactivateMutation.mutate(t.id)}
                        >
                          Deactivate
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => reactivateMutation.mutate(t.id)}
                        >
                          Reactivate
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          resetForm();
        }}
        title={editingType ? `Edit Leave Type — ${editingType.name}` : 'Create New Leave Type'}
        description="Define leave entitlement rules, balance deduction, and policy caps"
      >
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Leave Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Annual Vacation, Casual Leave, Unpaid Leave"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="isWfh"
              disabled={!!editingType}
              checked={isWfh}
              onChange={(e) => {
                setIsWfh(e.target.checked);
                if (e.target.checked) {
                  setUnpaidNoLimit(false);
                  setDaysPerYear('');
                  setCarryForwardMax(0);
                } else {
                  setDaysPerYear(12);
                }
              }}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <label htmlFor="isWfh" className="text-xs font-semibold text-slate-700 cursor-pointer">
              Is this a Work From Home (WFH) type?
            </label>
          </div>

          {!isWfh && (
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="unpaidNoLimit"
                checked={unpaidNoLimit}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setUnpaidNoLimit(checked);
                  if (checked) {
                    setDaysPerYear('');
                    setCarryForwardMax(0);
                  }
                }}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <label htmlFor="unpaidNoLimit" className="text-xs font-semibold text-slate-700 cursor-pointer">
                Unpaid (no balance limit)
              </label>
            </div>
          )}

          {!isWfh ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Days Per Year</label>
                <input
                  type="number"
                  min={unpaidNoLimit ? undefined : 0}
                  max={365}
                  disabled={unpaidNoLimit}
                  value={unpaidNoLimit ? '' : daysPerYear}
                  onChange={(e) => setDaysPerYear(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Leave blank for unlimited"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Carry Forward Max Cap</label>
                <input
                  type="number"
                  required={!unpaidNoLimit}
                  min={0}
                  max={daysPerYear === '' ? undefined : Number(daysPerYear)}
                  disabled={unpaidNoLimit || daysPerYear === ''}
                  value={unpaidNoLimit || daysPerYear === '' ? 0 : carryForwardMax}
                  onChange={(e) => setCarryForwardMax(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Limit (Days)</label>
              <input
                type="number"
                min={1}
                max={31}
                value={monthlyLimit}
                onChange={(e) => setMonthlyLimit(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="Leave blank for unlimited"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Min Notice (Days)</label>
              <input
                type="number"
                required
                min={0}
                value={minNoticeDays}
                onChange={(e) => setMinNoticeDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>

            <div className="flex items-center pt-5">
              <input
                type="checkbox"
                id="halfDayAllowed"
                checked={halfDayAllowed}
                onChange={(e) => setHalfDayAllowed(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 mr-2"
              />
              <label htmlFor="halfDayAllowed" className="text-xs font-semibold text-slate-700 cursor-pointer">
                Allow Half-Day
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setIsModalOpen(false);
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={createMutation.isPending || updateMutation.isPending}
            >
              {editingType ? 'Save Changes' : 'Create Policy'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
