'use client';

import { AlertCircle, Columns3, Loader2, Sparkles, X } from 'lucide-react';
import type {
  ColumnMappingTarget,
  ManualColumnMapping,
  MappingSuggestions,
} from '@/lib/types';

interface ColumnMappingPanelProps {
  availableColumns: string[];
  mappingSuggestions?: MappingSuggestions | Record<string, unknown>;
  detectedHeaderRow?: number | null;
  missingFields?: string[];
  mappingError?: string | null;
  value: ManualColumnMapping;
  isApplying: boolean;
  onChange: (next: ManualColumnMapping) => void;
  onApply: () => void;
  onCancel?: () => void;
}

const FIELD_METADATA: Array<{
  key: ColumnMappingTarget;
  label: string;
  required: boolean;
}> = [
  { key: 'part_number', label: 'Part Number', required: true },
  { key: 'product_name', label: 'Product Name', required: true },
  { key: 'manufacturer', label: 'Manufacturer', required: false },
  { key: 'size', label: 'Size / Specification', required: false },
];

export function ColumnMappingPanel({
  availableColumns,
  mappingSuggestions,
  detectedHeaderRow,
  missingFields,
  mappingError,
  value,
  isApplying,
  onChange,
  onApply,
  onCancel,
}: ColumnMappingPanelProps) {
  if (availableColumns.length === 0) return null;

  const suggestionsObj = (mappingSuggestions ?? {}) as Partial<MappingSuggestions>;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-sky-200">
            <Columns3 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              2. Excel Column Mapping
            </h2>
            <p className="text-xs text-slate-500">
              Detected header row {detectedHeaderRow ?? 1}. Available columns:{' '}
              <span className="font-mono-code text-slate-700">
                {availableColumns.join(', ')}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={isApplying}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              Hide Mapping
            </button>
          )}

          <button
            type="button"
            onClick={onApply}
            disabled={isApplying || !value.part_number || !value.product_name}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isApplying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-sky-400" />
            )}
            {isApplying ? 'Applying Mapping...' : 'Apply Mapping & Re-Parse'}
          </button>
        </div>
      </div>

      {mappingError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Column Mapping Required</p>
            <p className="mt-0.5 text-amber-900">{mappingError}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FIELD_METADATA.map((field) => {
          const suggestion = suggestionsObj[field.key];
          const confidence = suggestion?.confidence ?? 0;
          const currentVal = value[field.key] ?? '';
          const isHighlightedMissing = missingFields?.includes(field.key) && !currentVal;

          return (
            <div
              key={field.key}
              className={`rounded-lg border p-3 ${
                isHighlightedMissing
                  ? 'border-amber-300 bg-amber-50/40'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor={`map-${field.key}`}
                  className="text-xs font-semibold text-slate-700"
                >
                  {field.label}
                  {field.required ? (
                    <span className="ml-1 text-rose-600">*</span>
                  ) : (
                    <span className="ml-1 font-normal text-slate-400">(Optional)</span>
                  )}
                </label>

                {confidence > 0 && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    {Math.round(confidence * 100)}% match
                  </span>
                )}
              </div>

              <select
                id={`map-${field.key}`}
                value={currentVal}
                disabled={isApplying}
                onChange={(e) => {
                  const selected = e.target.value;
                  onChange({
                    ...value,
                    [field.key]: selected ? selected : field.required ? undefined : null,
                  });
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 shadow-2xs focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-100"
              >
                <option value="">
                  {field.required ? '-- Select required column --' : '-- Not mapped --'}
                </option>
                {availableColumns.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </div>
  );
}
