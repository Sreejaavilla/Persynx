'use client';

import { AlertTriangle, Loader2, Play } from 'lucide-react';

export interface StartResearchButtonProps {
  eligibleCount: number;
  skippedDuplicateCount?: number;
  batchStatus: string;
  isStarting?: boolean;
  disabled?: boolean;
  configMissingVar?: string | null;
  label?: string;
  onStart: () => void;
}

export function StartResearchButton({
  eligibleCount,
  skippedDuplicateCount = 0,
  batchStatus,
  isStarting = false,
  disabled = false,
  configMissingVar = null,
  label = 'Start Research',
  onStart,
}: StartResearchButtonProps) {
  const isBlockedByStatus =
    batchStatus === 'PROCESSING' || batchStatus === 'COMPLETED';
  const isButtonDisabled =
    disabled ||
    isStarting ||
    isBlockedByStatus ||
    eligibleCount <= 0 ||
    Boolean(configMissingVar);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onStart}
          disabled={isButtonDisabled}
          className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
        >
          {isStarting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          <span>{isStarting ? 'Starting Research...' : label}</span>
        </button>

        <p className="text-xs text-slate-600">
          {eligibleCount} items will be researched, {skippedDuplicateCount} exact
          duplicates skipped.
        </p>
      </div>

      {configMissingVar && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Research cannot start: missing required configuration{' '}
            <code className="font-mono-code font-semibold">{configMissingVar}</code>.
          </span>
        </div>
      )}
    </div>
  );
}
