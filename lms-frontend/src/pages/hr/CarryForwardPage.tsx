import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { apiRequest, getFriendlyErrorMessage } from '../../lib/api-client';
import { hasUnexpectedShape, safeArray, safeString } from '../../lib/safe-data';
import type {
  CarryForwardPreviewItem,
  CarryForwardPreviewResponse,
  CarryForwardRunResponse,
} from '../../types/api';
import {
  buildCarryForwardPayload,
  calculateLapsedDays,
  deriveToYear,
  formatLeaveDays,
  summarizeCarryForwardPreview,
  summarizeCarryForwardRun,
} from './carry-forward.utils';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Modal } from '../../components/ui/modal';
import { Skeleton } from '../../components/ui/skeleton';
import { UnexpectedShapeBanner } from '../../components/ui/UnexpectedShapeBanner';
import { Play, Eye, AlertCircle, CheckCircle2, AlertTriangle, Info } from 'lucide-react';

export const CarryForwardPage: React.FC = () => {
  const [fromYearInput, setFromYearInput] = useState<string>(() =>
    String(new Date().getFullYear() - 1),
  );

  const parsedFromYear = Number(fromYearInput);
  const isFromYearValid =
    fromYearInput.trim() !== '' &&
    Number.isInteger(parsedFromYear) &&
    parsedFromYear >= 1900 &&
    parsedFromYear <= 2200;
  const toYear = isFromYearValid ? deriveToYear(parsedFromYear) : null;

  const [previewData, setPreviewData] = useState<CarryForwardPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<CarryForwardRunResponse | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const previewMutation = useMutation({
    mutationFn: (year: number) =>
      apiRequest<CarryForwardPreviewResponse>('/balances/carry-forward/preview', {
        method: 'POST',
        body: JSON.stringify(buildCarryForwardPayload(year)),
      }),
    onSuccess: (data) => {
      setPreviewData(data);
      setPreviewError(null);
      setFeedback(null);
    },
    onError: (err) => {
      const msg = getFriendlyErrorMessage(err);
      setPreviewData(null);
      setPreviewError(msg);
      setFeedback({ type: 'error', message: msg });
    },
  });

  const runMutation = useMutation({
    mutationFn: (year: number) =>
      apiRequest<CarryForwardRunResponse>('/balances/carry-forward/run', {
        method: 'POST',
        body: JSON.stringify(buildCarryForwardPayload(year)),
      }),
    onSuccess: (data) => {
      setIsConfirmOpen(false);
      setRunResult(data);
      setPreviewData(null);
      setPreviewError(null);
      setFeedback({
        type: 'success',
        message: summarizeCarryForwardRun(data),
      });
    },
    onError: (err) => {
      setIsConfirmOpen(false);
      setFeedback({ type: 'error', message: getFriendlyErrorMessage(err) });
    },
  });

  const handleFromYearChange = (value: string) => {
    setFromYearInput(value);
    setPreviewData(null);
    setPreviewError(null);
    setRunResult(null);
    if (feedback?.type === 'error') {
      setFeedback(null);
    }
  };

  const handlePreview = () => {
    if (!isFromYearValid) {
      const msg = 'Please enter a valid 4-digit financial year (e.g. 2025).';
      setPreviewError(msg);
      setFeedback({ type: 'error', message: msg });
      return;
    }
    setRunResult(null);
    previewMutation.mutate(parsedFromYear);
  };

  const handleOpenConfirm = () => {
    if (!isFromYearValid) {
      setFeedback({ type: 'error', message: 'Please enter a valid 4-digit financial year (e.g. 2025).' });
      return;
    }
    setIsConfirmOpen(true);
  };

  const handleConfirmExecute = () => {
    if (!isFromYearValid) return;
    runMutation.mutate(parsedFromYear);
  };

  const unexpectedPreviewShape =
    previewData !== null && hasUnexpectedShape(previewData, 'items', 'carryForwardPreview');
  const previewItems = previewData
    ? safeArray<CarryForwardPreviewItem>(previewData.items, 'carryForwardPreview')
    : [];
  const previewSummary = summarizeCarryForwardPreview(previewItems);
  const alreadyRunForSelectedYear =
    Boolean(previewData?.alreadyRun) && previewData?.fromYear === parsedFromYear;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Year-End Carry Forward</h1>
        <p className="text-xs text-slate-500 mt-1">
          Roll over unused leave balances from the previous financial year subject to policy caps
        </p>
      </div>

      {feedback && (
        <div
          role="alert"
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
            aria-label="Dismiss message"
            className="text-xs font-bold px-1"
          >
            &times;
          </button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Carry Forward Parameters</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md items-end">
            <div>
              <label
                htmlFor="from-financial-year"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                From Financial Year
              </label>
              <input
                id="from-financial-year"
                type="number"
                min={1900}
                max={2200}
                step={1}
                value={fromYearInput}
                onChange={(e) => handleFromYearChange(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1">
                Target Financial Year
              </span>
              <div
                aria-label="To Financial Year"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-700 font-semibold"
              >
                To: {toYear ?? 'Invalid year'}
              </div>
            </div>
          </div>

          {!isFromYearValid && (
            <p className="text-xs text-rose-600">
              Enter a valid integer financial year between 1900 and 2200.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={handlePreview}
              disabled={!isFromYearValid || runMutation.isPending}
              isLoading={previewMutation.isPending}
            >
              <Eye className="w-4 h-4 mr-1.5" /> Preview Rollover
            </Button>
            <Button
              type="button"
              onClick={handleOpenConfirm}
              disabled={!isFromYearValid || previewMutation.isPending || alreadyRunForSelectedYear}
              isLoading={runMutation.isPending}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Play className="w-4 h-4 mr-1.5" /> Execute Carry Forward
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Execution Summary */}
      {runResult && (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader>
            <CardTitle className="text-sm text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Carry-Forward Execution Summary
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="p-3 rounded-xl bg-white border border-emerald-100">
              <div className="text-slate-500">Financial Years</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                {runResult.fromYear} &rarr; {runResult.toYear}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-emerald-100">
              <div className="text-slate-500">Balances Updated</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                {runResult.totalRows} {runResult.totalRows === 1 ? 'balance' : 'balances'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-emerald-100">
              <div className="text-slate-500">Total Days Carried Forward</div>
              <div className="text-sm font-bold text-emerald-700 mt-0.5">
                {formatLeaveDays(runResult.totalDays)} days
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Preview Loading State */}
      {previewMutation.isPending && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Loading Preview...</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-8 w-full rounded-lg" />
          </CardContent>
        </Card>
      )}

      {/* Preview Error State */}
      {!previewMutation.isPending && previewError && (
        <Card className="border-rose-200 bg-rose-50/40">
          <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Unable to load carry-forward preview</p>
                <p className="text-rose-700 mt-0.5">{previewError}</p>
              </div>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handlePreview}>
              Retry Preview
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Unexpected Shape Guard */}
      {unexpectedPreviewShape && <UnexpectedShapeBanner context="carry-forward preview" />}

      {/* Preview Table */}
      {!previewMutation.isPending && previewData && !unexpectedPreviewShape && (
        <Card className="overflow-hidden">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">
                Preview Results: {previewData.fromYear} &rarr; {previewData.toYear} ({previewItems.length}{' '}
                {previewItems.length === 1 ? 'record' : 'records'})
              </CardTitle>
              {previewData.alreadyRun && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                  Already Executed
                </span>
              )}
            </div>

            {previewData.alreadyRun && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  Carry-forward has already been executed for financial year {previewData.fromYear}. Re-execution is blocked to prevent duplicate balances.
                </span>
              </div>
            )}

            {!previewData.yearEnded && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0 text-blue-600" />
                <span>
                  Financial year {previewData.fromYear} has not ended yet. Balances shown reflect current available days.
                </span>
              </div>
            )}

            {previewData.pendingWarningCount > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  {previewData.pendingWarningCount} balance{' '}
                  {previewData.pendingWarningCount === 1 ? 'record has' : 'records have'} pending leave requests in {previewData.fromYear}.
                </span>
              </div>
            )}

            {previewSummary.missingAllocationCount > 0 && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>
                  {previewSummary.missingAllocationCount}{' '}
                  {previewSummary.missingAllocationCount === 1 ? 'record is' : 'records are'} missing {previewData.toYear} balance allocation. Run quota allocation for {previewData.toYear} before executing carry-forward.
                </span>
              </div>
            )}

            {previewItems.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Eligible Records</div>
                  <div className="font-bold text-slate-900 mt-0.5">{previewSummary.recordCount}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Total Closing Balance</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {formatLeaveDays(previewSummary.totalAvailable)} days
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-700">Total Carry Forward</div>
                  <div className="font-bold text-emerald-800 mt-0.5">
                    +{formatLeaveDays(previewSummary.totalCarry)} days
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-rose-700">Total Lapsing</div>
                  <div className="font-bold text-rose-800 mt-0.5">
                    {formatLeaveDays(previewSummary.totalLapsed)} days
                  </div>
                </div>
              </div>
            )}
          </CardHeader>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                <tr>
                  <th className="p-3">Employee</th>
                  <th className="p-3">Leave Type</th>
                  <th className="p-3">Closing Balance</th>
                  <th className="p-3">Max Cap</th>
                  <th className="p-3">Carry Forward Days</th>
                  <th className="p-3">Lapsed Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 px-4 text-slate-500">
                      <p className="font-semibold text-slate-700">
                        No eligible carry-forward balances found for {previewData.fromYear} &rarr; {previewData.toYear}.
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Only active, balance-deducting leave types with a carry-forward cap greater than 0 are included.
                      </p>
                    </td>
                  </tr>
                ) : (
                  previewItems.map((item) => {
                    const lapsed = calculateLapsedDays(item.available, item.carry);
                    return (
                      <tr
                        key={`${item.userId}_${item.leaveTypeId}`}
                        className="hover:bg-slate-50/50"
                      >
                        <td className="p-3 font-semibold text-slate-900">
                          {safeString(item.name, item.userId)}
                        </td>
                        <td className="p-3 text-slate-700">
                          {safeString(item.typeName, item.leaveTypeId)}
                        </td>
                        <td className="p-3 text-slate-700 font-medium">
                          {formatLeaveDays(item.available)}
                        </td>
                        <td className="p-3 text-slate-600">
                          {formatLeaveDays(item.carryForwardMax)}
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-emerald-600">
                              +{formatLeaveDays(item.carry)}
                            </span>
                            {item.skippedReason && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700 border border-rose-200">
                                {item.skippedReason}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 font-medium text-rose-600">
                          {formatLeaveDays(lapsed)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Confirmation Modal */}
      <Modal
        isOpen={isConfirmOpen}
        onClose={() => !runMutation.isPending && setIsConfirmOpen(false)}
        title="Confirm Year-End Carry Forward"
        description={
          toYear !== null
            ? `Roll over eligible leave balances from ${parsedFromYear} to ${toYear}`
            : undefined
        }
      >
        <div className="space-y-4 text-xs text-slate-600">
          <p>
            Are you sure you want to execute year-end carry-forward for financial year{' '}
            <strong className="text-slate-900">{parsedFromYear}</strong> &rarr;{' '}
            <strong className="text-slate-900">{toYear}</strong>?
          </p>

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 space-y-1">
            <p className="font-semibold">Please verify before executing:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Carry-forward can only be executed once per financial year.</li>
              <li>
                All eligible employees must already have {toYear} leave balance allocations.
              </li>
              <li>
                Unused days exceeding each leave type&apos;s carry-forward cap will lapse.
              </li>
            </ul>
          </div>

          {previewData && previewData.fromYear === parsedFromYear && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-semibold text-slate-800">Preview Summary</div>
              <div>
                Balances to update:{' '}
                <strong className="text-slate-900">{previewSummary.positiveCarryCount}</strong> of{' '}
                {previewSummary.recordCount} eligible records
              </div>
              <div>
                Total days to carry forward:{' '}
                <strong className="text-emerald-700">
                  {formatLeaveDays(previewSummary.totalCarry)} days
                </strong>
              </div>
              <div>
                Total days lapsing:{' '}
                <strong className="text-rose-600">
                  {formatLeaveDays(previewSummary.totalLapsed)} days
                </strong>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsConfirmOpen(false)}
              disabled={runMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmExecute}
              isLoading={runMutation.isPending}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Confirm &amp; Execute
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
