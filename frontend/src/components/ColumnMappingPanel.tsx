'use client';

import { Columns3, Loader2, Sparkles } from 'lucide-react';
import type {
  ColumnMappingTarget,
  ManualColumnMapping,
  MappingSuggestions,
} from '@persynix/shared';

interface ColumnMappingPanelProps {
  availableColumns: string[];
  mappingSuggestions?: MappingSuggestions | Record<string, unknown>;
  detectedHeaderRow?: number | null;
  value: ManualColumnMapping;
  isApplying: boolean;
  onChange: (next: ManualColumnMapping) => void;
  onApply: () => void;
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
  value,
  isApplying,
  onChange,
  onApply,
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
              Auto-detected header at row {detectedHeaderRow ?? 1}. Override any column below and re-parse.
            </p>
          </div>
        </div>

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
          Apply Mapping &amp; Re-Parse
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FIELD_METADATA.map((field) => {
          const suggestion = suggestionsObj[field.key];
          const confidence = suggestion?.confidence ?? 0;
          const currentVal = value[field.key] ?? '';

          return (
            <div
              key={field.key}
              className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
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
                onChange={(e) => {
                  const selected = e.target.value;
                  onChange({
                    ...value,
                    [field.key]: selected ? selected : field.required ? undefined : null,
                  });
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 shadow-2xs focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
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
