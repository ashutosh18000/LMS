import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { safeArray } from '../../lib/safe-data';
import { formatRoundedBalance } from '../../lib/utils';
import type { AccrualRunResponse, LeaveType, User } from '../../types/api';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Modal } from '../../components/ui/modal';
import { SearchableSelect } from '../../components/ui/searchable-select';
import { AlertCircle, CalendarClock, CheckCircle2, Play, Sliders } from 'lucide-react';

export const BalancesManagementPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [year, setYear] = useState<number>(() => new Date().getFullYear());
  const [isAdjustOpen, setIsAdjustOpen] = useState(false);
  const [isAccrualConfirmOpen, setIsAccrualConfirmOpen] = useState(false);
  const [accrualResult, setAccrualResult] = useState<AccrualRunResponse | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  // Adjustment form state
  const [adjustUserId, setAdjustUserId] = useState('');
  const [adjustLeaveTypeId, setAdjustLeaveTypeId] = useState('');
  const [delta, setDelta] = useState<number>(1);
  const [adjustReason, setAdjustReason] = useState('');

  // Fetch users & leave types for adjustments
  const { data: usersData } = useQuery<{ items: User[] }>({
    queryKey: ['balance-adjustment-eligible-users'],
    queryFn: () => apiRequest<{ items: User[] }>('/balances/eligible-users'),
  });

  const { data: leaveTypes = [] } = useQuery<LeaveType[]>({
    queryKey: ['leave-types-active'],
    queryFn: () => apiRequest<LeaveType[]>('/leave-types'),
  });

  // Bulk Allocate Mutation
  const allocateMutation = useMutation({
    mutationFn: (y: number) =>
      apiRequest('/balances/allocate', { method: 'POST', body: JSON.stringify({ year: y }) }),
    onSuccess: (data: any) => {
      setFeedback({
        type: 'success',
        message: `Balances allocated successfully for ${year}! (Created: ${data?.created ?? 0}, Skipped: ${data?.skipped ?? 0})`,
      });
      queryClient.invalidateQueries({ queryKey: ['my-balances'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-me'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  // Run Monthly Accrual Mutation
  const accrualMutation = useMutation({
    mutationFn: () =>
      apiRequest<AccrualRunResponse>('/balances/accrual/run', { method: 'POST' }),
    onSuccess: (data) => {
      setIsAccrualConfirmOpen(false);
      setAccrualResult(data);
      setFeedback({
        type: 'success',
        message: `Monthly accrual completed: ${data.creditsCreated} credit(s) created (${formatRoundedBalance(
          data.totalCreditedDays,
        )} total days across ${data.usersProcessed} employee(s)).`,
      });
      queryClient.invalidateQueries({ queryKey: ['my-balances'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-me'] });
    },
    onError: (err) => {
      setIsAccrualConfirmOpen(false);
      setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) });
    },
  });

  // Adjust Mutation
  const adjustMutation = useMutation({
    mutationFn: (body: any) =>
      apiRequest('/balances/adjust', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      setIsAdjustOpen(false);
      setAdjustReason('');
      setFeedback({ type: 'success', message: 'Balance adjusted successfully and logged to audit trail!' });
      queryClient.invalidateQueries({ queryKey: ['my-balances'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-me'] });
    },
    onError: (err) => setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) }),
  });

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustUserId || !adjustLeaveTypeId || !adjustReason.trim()) {
      setFeedback({ type: 'error', message: 'All adjustment fields are required.' });
      return;
    }

    adjustMutation.mutate({
      userId: adjustUserId,
      leaveTypeId: adjustLeaveTypeId,
      year: Number(year),
      delta: Number(delta),
      reason: adjustReason.trim(),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Balances Management</h1>
          <p className="text-xs text-slate-500 mt-1">
            Bulk annual quota allocation, monthly accrual catch-up, and manual balance corrections
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
          >
            <option value={2025}>2025</option>
            <option value={2026}>2026</option>
            <option value={2027}>2027</option>
          </select>
          <Button onClick={() => setIsAdjustOpen(true)}>
            <Sliders className="w-4 h-4 mr-1.5" /> Adjust Balance
          </Button>
        </div>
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

      {/* Bulk Allocate Card */}
      <Card className="border-l-4 border-l-blue-600">
        <CardHeader>
          <CardTitle className="text-sm">Bulk Annual Leave Quota Allocation</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-slate-600">
            Automatically allocates annual quotas for all active eligible employees for financial year{' '}
            <strong className="text-slate-900">{year}</strong> according to their employment-type leave policy definitions.
            Monthly accrual types initialize at 0 and catch up through the current month.
          </p>
          <div className="pt-2">
            <Button
              onClick={() => allocateMutation.mutate(year)}
              isLoading={allocateMutation.isPending}
            >
              <Play className="w-4 h-4 mr-1.5" /> Run Quota Allocation for {year}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Run Monthly Accrual Card */}
      <Card className="border-l-4 border-l-purple-600">
        <CardHeader>
          <CardTitle className="text-sm">Monthly Leave Accrual Catch-Up</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-slate-600">
            Credits any pending monthly leave accruals up to the current month (organization timezone) for all eligible employees.
            Safe and idempotent — already credited months will never be duplicated.
          </p>
          <div className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsAccrualConfirmOpen(true)}
              isLoading={accrualMutation.isPending}
            >
              <CalendarClock className="w-4 h-4 mr-1.5 text-purple-600" /> Run Accrual Now
            </Button>
          </div>

          {accrualResult && (
            <div className="mt-3 p-3.5 rounded-xl bg-purple-50/50 border border-purple-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">Leave Year / Month</span>
                <span className="font-bold text-slate-900">
                  {accrualResult.leaveYear} (Month {accrualResult.monthIndex})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Employees Checked</span>
                <span className="font-bold text-slate-900">{accrualResult.usersProcessed}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Credits Created</span>
                <span className="font-bold text-purple-700">{accrualResult.creditsCreated}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Total Days Credited</span>
                <span className="font-bold text-emerald-700">
                  +{formatRoundedBalance(accrualResult.totalCreditedDays)} days
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Accrual Confirmation Modal */}
      <Modal
        isOpen={isAccrualConfirmOpen}
        onClose={() => !accrualMutation.isPending && setIsAccrualConfirmOpen(false)}
        title="Confirm Monthly Accrual Run"
        description="Credit pending monthly leave accruals up to today"
      >
        <div className="space-y-4 text-xs text-slate-600 pt-2">
          <p>
            This will process monthly accrual catch-up for all active eligible employees across monthly leave types up to the current month.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={accrualMutation.isPending}
              onClick={() => setIsAccrualConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              isLoading={accrualMutation.isPending}
              onClick={() => accrualMutation.mutate()}
            >
              Confirm &amp; Run Accrual
            </Button>
          </div>
        </div>
      </Modal>

      {/* Adjust Modal */}
      <Modal
        isOpen={isAdjustOpen}
        onClose={() => setIsAdjustOpen(false)}
        title="Manual Balance Adjustment"
        description="Debit or credit leave days with audit justification"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4 pt-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Employee</label>
            <SearchableSelect
              value={adjustUserId}
              onChange={setAdjustUserId}
              placeholder="Select an employee"
              emptyText="No employees found"
              options={safeArray<User>(usersData?.items, 'users').map((u) => ({
                value: u.id,
                label: u.name,
                hint: u.email,
              }))}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Leave Type</label>
            <select
              required
              value={adjustLeaveTypeId}
              onChange={(e) => setAdjustLeaveTypeId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
            >
              <option value="">Select leave type</option>
              {safeArray(leaveTypes, 'leaveTypes')
                .filter((t) => !t.isWfh)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Delta Days (+ or -)</label>
              <input
                type="number"
                step="0.5"
                required
                value={delta}
                onChange={(e) => setDelta(Number(e.target.value))}
                placeholder="+1.0 or -2.0"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Financial Year</label>
              <input
                type="number"
                required
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Adjustment Reason (Audit Required)
            </label>
            <textarea
              required
              rows={2}
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="e.g. Compensation for overtime weekend duty / HR correction"
              className="w-full p-2.5 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setIsAdjustOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!adjustUserId}
              isLoading={adjustMutation.isPending}
            >
              Apply Adjustment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
