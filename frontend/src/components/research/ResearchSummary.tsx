'use client';

import { AlertTriangle, Clock, ExternalLink, Search, XCircle } from 'lucide-react';

export interface ResearchSummaryProps {
  stage: string | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  matchConfidence: number | null;
  llmModel?: string | null;
  searchQuery?: string | null;
  warnings?: string[];
  assetCounts?: {
    images: number;
    datasheets: number;
    cad: number;
  };
  errorCode?: string | null;
  errorMessage?: string | null;
}

function getConfidenceTone(confidence: number): {
  label: string;
  classes: string;
} {
  if (confidence >= 0.75) {
    return {
      label: `${Math.round(confidence * 100)}% match confidence`,
      classes: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    };
  }
  if (confidence >= 0.5) {
    return {
      label: `${Math.round(confidence * 100)}% low confidence`,
      classes: 'bg-amber-50 text-amber-800 ring-amber-200',
    };
  }
  return {
    label: `${Math.round(confidence * 100)}% weak match`,
    classes: 'bg-rose-50 text-rose-800 ring-rose-200',
  };
}

export function ResearchSummary({
  stage,
  sourceUrl,
  fetchedAt,
  matchConfidence,
  llmModel = null,
  searchQuery = null,
  warnings = [],
  assetCounts,
  errorCode = null,
  errorMessage = null,
}: ResearchSummaryProps) {
  const confidenceBadge =
    matchConfidence !== null && Number.isFinite(matchConfidence)
      ? getConfidenceTone(matchConfidence)
      : null;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {stage && (
            <span className="rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-sky-900">
              Stage: {stage}
            </span>
          )}
          {confidenceBadge && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${confidenceBadge.classes}`}
            >
              {confidenceBadge.label}
            </span>
          )}
          {llmModel && (
            <span className="rounded bg-slate-200/80 px-2 py-0.5 font-mono-code text-[11px] text-slate-700">
              model: {llmModel}
            </span>
          )}
        </div>

        {fetchedAt && (
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            <Clock className="h-3.5 w-3.5" />
            fetched {fetchedAt}
          </span>
        )}
      </div>

      <div className="space-y-1 text-xs text-slate-700">
        {sourceUrl ? (
          <div className="flex items-center gap-1.5 break-all">
            <span className="font-semibold text-slate-600">Source:</span>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
            >
              <span>{sourceUrl}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          </div>
        ) : (
          <div className="text-slate-500">Source URL: Not yet resolved</div>
        )}

        {searchQuery && (
          <div className="flex items-center gap-1.5 text-slate-600">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="font-mono-code">{searchQuery}</span>
          </div>
        )}

        {assetCounts && (
          <div className="flex flex-wrap gap-3 pt-1 text-slate-600">
            <span>Images: {assetCounts.images}</span>
            <span>Datasheets: {assetCounts.datasheets}</span>
            <span>CAD files: {assetCounts.cad}</span>
          </div>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {warnings.map((warning) => (
            <span
              key={warning}
              className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              {warning}
            </span>
          ))}
        </div>
      )}

      {(errorCode || errorMessage) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900"
        >
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            {errorCode && (
              <p className="font-mono-code font-semibold">{errorCode}</p>
            )}
            {errorMessage && <p>{errorMessage}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
