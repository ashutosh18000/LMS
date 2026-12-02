import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api-client';
import { formatRoundedBalance } from '../../lib/utils';
import type { MyBalancesResponse } from '../../types/api';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { PieChart, AlertCircle } from 'lucide-react';

export const MyBalancesPage: React.FC = () => {
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());

  const { data, isLoading, error } = useQuery<MyBalancesResponse>({
    queryKey: ['my-balances', selectedYear],
    queryFn: () => apiRequest<MyBalancesResponse>(`/me/balances?year=${selectedYear}`),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Leave Balances</h1>
          <p className="text-xs text-slate-500 mt-1">Detailed quota, accrual progress, usage, and monthly limits</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-600">Financial Year:</label>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value={2025}>2025</option>
            <option value={2026}>2026</option>
            <option value={2027}>2027</option>
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Failed to load balances for year {selectedYear}.</span>
        </div>
      )}

      {data && (data.items ?? []).length === 0 && (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            No balances allocated yet
          </CardContent>
        </Card>
      )}

      {data && (data.items ?? []).length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {(data.items ?? []).map((b) => {
            const isMonthly = b.accrualMode === 'monthly';
            return (
              <Card key={b.leaveTypeId} className="overflow-hidden">
                <CardHeader className="bg-slate-50/50 border-b border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-blue-600" />
                      <CardTitle className="text-sm font-bold text-slate-800">
                        {b.leaveTypeName || 'Leave type'}
                      </CardTitle>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isMonthly && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-purple-50 text-purple-700 border-purple-200">
                          Monthly Accrual
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          b.isWfh
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : !b.deductsBalance
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        {b.isWfh ? 'Work From Home' : b.deductsBalance ? 'Balance Deducted' : 'Unpaid, no limit'}
                      </span>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-5">
                  {!b.isWfh && !b.deductsBalance ? (
                    <div className="py-2 text-xs text-slate-600">
                      <span className="font-semibold text-slate-800 block text-sm">Unpaid, no limit</span>
                      <span className="text-slate-400 mt-1 block">
                        No annual quota or balance deduction applies to this leave type.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-4 gap-2 text-center pb-4 border-b border-slate-100">
                        <div>
                          <span className="block text-[10px] uppercase text-slate-400 font-medium">
                            {isMonthly ? 'Accrued so far' : 'Allocated'}
                          </span>
                          <span className="text-base font-bold text-slate-900">
                            {formatRoundedBalance(b.allocated)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-slate-400 font-medium">Used</span>
                          <span className="text-base font-bold text-slate-900">
                            {formatRoundedBalance(b.used)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-slate-400 font-medium">Pending</span>
                          <span className="text-base font-bold text-amber-600">
                            {formatRoundedBalance(b.pending)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-slate-400 font-medium">Available</span>
                          <span className="text-lg font-extrabold text-blue-600">
                            {formatRoundedBalance(b.available)}
                          </span>
                        </div>
                      </div>

                      {isMonthly && (
                        <div className="mt-3 flex justify-between text-xs">
                          <span className="text-slate-500">Yearly quota</span>
                          <span className="font-semibold text-slate-700">
                            {formatRoundedBalance(b.yearlyQuota)} days
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  {b.monthlyLimit != null && (
                    <div className="mt-4 flex justify-between text-xs">
                      <span className="text-slate-500">Monthly usage</span>
                      <span className="font-semibold text-slate-700">
                        {b.usedThisMonth ?? 0} / {b.monthlyLimit}
                      </span>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
