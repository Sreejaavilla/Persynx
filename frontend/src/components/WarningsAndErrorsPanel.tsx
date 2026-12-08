'use client';

import { AlertTriangle, XCircle } from 'lucide-react';
import type { ParseWarning, ValidationErrorDetail } from '@/lib/types';

interface WarningsAndErrorsPanelProps {
  warnings: ParseWarning[];
  validationErrors: ValidationErrorDetail[];
  fatalError: string | null;
}

export function WarningsAndErrorsPanel({
  warnings,
  validationErrors,
  fatalError,
}: WarningsAndErrorsPanelProps) {
  if (!fatalError && warnings.length === 0 && validationErrors.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {fatalError && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-900">
          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="text-sm">
            <p className="font-semibold">Document Processing Failed</p>
            <p className="mt-0.5 text-rose-800">{fatalError}</p>
          </div>
        </div>
      )}

      {(warnings.length > 0 || validationErrors.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {validationErrors.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-white p-4 shadow-sm">
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-rose-800">
                  <XCircle className="h-4 w-4 text-rose-600" />
                  Zod Validation Errors ({validationErrors.length})
                </div>
              </div>
              <ul className="max-h-52 space-y-2 overflow-y-auto pr-1 text-xs">
                {validationErrors.map((err, idx) => (
                  <li
                    key={`${err.field}-${idx}`}
                    className="rounded-lg border border-rose-100 bg-rose-50/70 px-3 py-2 text-rose-900"
                  >
                    <span className="font-mono-code font-semibold">
                      [{err.source_row ?? 'row ?'}] {err.field}
                    </span>
                    : {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Parsing Warnings ({warnings.length})
                </div>
              </div>
              <ul className="max-h-52 space-y-2 overflow-y-auto pr-1 text-xs">
                {warnings.map((w, idx) => (
                  <li
                    key={`${w.code}-${idx}`}
                    className="rounded-lg border border-amber-100 bg-amber-50/70 px-3 py-2 text-amber-950"
                  >
                    <span className="font-mono-code font-semibold">[{w.code}]</span>{' '}
                    {(w.source_ref || w.source_row !== undefined) && (
                      <span className="font-mono-code text-amber-800">
                        ({w.source_ref ?? `Row ${w.source_row}`})
                      </span>
                    )}{' '}
                    {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
