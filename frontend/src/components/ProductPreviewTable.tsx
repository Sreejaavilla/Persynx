'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Search,
  Table2,
  XCircle,
} from 'lucide-react';
import type { PreviewItemRow } from '@persynix/shared';

interface ProductPreviewTableProps {
  rows: PreviewItemRow[];
  filename: string;
}

export function ProductPreviewTable({ rows, filename }: ProductPreviewTableProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'WARNING' | 'INVALID'>(
    'ALL'
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'ALL' && row.validation_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.part_number.toLowerCase().includes(q) ||
        row.product_name.toLowerCase().includes(q) ||
        (row.manufacturer ?? '').toLowerCase().includes(q) ||
        (row.size ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, query, statusFilter]);

  if (rows.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Table2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              3. Parsed Product Preview
            </h2>
            <p className="text-xs text-slate-500">
              Showing {filteredRows.length} of {rows.length} extracted records from{' '}
              <span className="font-medium text-slate-700">{filename}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter part #, name, OEM..."
              className="w-56 rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'ALL' | 'VALID' | 'WARNING' | 'INVALID')
            }
            aria-label="Filter by validation status"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="VALID">Valid Only</option>
            <option value="WARNING">Warnings Only</option>
            <option value="INVALID">Invalid Only</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-3">Part Number</th>
              <th className="px-4 py-3">Product Name</th>
              <th className="px-4 py-3">Manufacturer</th>
              <th className="px-4 py-3">Size / Spec</th>
              <th className="px-4 py-3">Source Row/Page</th>
              <th className="px-4 py-3">Validation Status</th>
              <th className="px-4 py-3">ERP Batch / Duplicate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filteredRows.map((row) => (
              <tr
                key={`${row.row_index}-${row.part_number}`}
                className="transition hover:bg-slate-50/80"
              >
                <td className="whitespace-nowrap px-4 py-3 font-mono-code font-semibold text-slate-900">
                  {row.part_number || <span className="italic text-rose-600">Missing</span>}
                </td>
                <td className="max-w-xs px-4 py-3 font-medium text-slate-800">
                  {row.product_name || <span className="italic text-rose-600">Missing</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                  {row.manufacturer ? (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      {row.manufacturer}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="max-w-xs px-4 py-3 text-slate-600">
                  {row.size || <span className="text-slate-400">—</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-mono-code text-slate-500">
                  {row.source_row ?? row.row_index}
                </td>
                <td className="px-4 py-3">
                  {row.validation_status === 'VALID' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      VALID
                    </span>
                  )}
                  {row.validation_status === 'WARNING' && (
                    <span
                      title={row.validation_messages.join(' | ')}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 ring-1 ring-amber-200"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      WARNING
                    </span>
                  )}
                  {row.validation_status === 'INVALID' && (
                    <span
                      title={row.validation_messages.join(' | ')}
                      className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-medium text-rose-700 ring-1 ring-rose-200"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      INVALID
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {row.status}
                    </span>
                    <span className="rounded bg-slate-50 px-2 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-200">
                      {row.duplicate_result ?? 'UNCHECKED'}
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
