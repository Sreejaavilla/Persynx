'use client';

import type { SimulatorStatusCounts } from '@/mocks/research-simulator';

export interface ResearchProgressBarProps {
  eligible: number;
  finished: number;
  counts: SimulatorStatusCounts;
  batchStatus?: string;
}

function toPercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export function ResearchProgressBar({
  eligible,
  finished,
  counts,
  batchStatus = 'READY',
}: ResearchProgressBarProps) {
  const completionPct = toPercent(finished, eligible);
  const reviewPct = toPercent(counts.needsReview, eligible);
  const failedPct = toPercent(counts.failed, eligible);
  const researchingPct = toPercent(counts.researching, eligible);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Research Progress
          </h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
            {batchStatus}
          </span>
        </div>
        <div className="text-xs font-medium text-slate-600">
          <span className="font-semibold text-slate-900">
            {finished} / {eligible}
          </span>{' '}
          eligible finished ({completionPct}%)
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Batch research progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={completionPct}
        className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100"
      >
        {reviewPct > 0 && (
          <div
            style={{ width: `${reviewPct}%` }}
            className="bg-emerald-500 transition-all"
            title={`Ready for review: ${counts.needsReview}`}
          />
        )}
        {failedPct > 0 && (
          <div
            style={{ width: `${failedPct}%` }}
            className="bg-rose-500 transition-all"
            title={`Failed: ${counts.failed}`}
          />
        )}
        {researchingPct > 0 && (
          <div
            style={{ width: `${researchingPct}%` }}
            className="bg-sky-500 transition-all"
            title={`Researching: ${counts.researching}`}
          />
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded-md bg-emerald-50 px-2 py-1 font-medium text-emerald-800 ring-1 ring-emerald-200">
          Ready for review: {counts.needsReview}
        </span>
        <span className="rounded-md bg-sky-50 px-2 py-1 font-medium text-sky-800 ring-1 ring-sky-200">
          Researching: {counts.researching}
        </span>
        <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
          Pending: {counts.pending}
        </span>
        <span className="rounded-md bg-rose-50 px-2 py-1 font-medium text-rose-800 ring-1 ring-rose-200">
          Failed: {counts.failed}
        </span>
        <span className="rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-800 ring-1 ring-amber-200">
          Skipped duplicates: {counts.skipped}
        </span>
      </div>
    </div>
  );
}
