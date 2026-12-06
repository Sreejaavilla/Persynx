'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  Database,
  Inbox,
  Search,
  Sparkles,
  Table2,
  XCircle,
} from 'lucide-react';
import { associateBatchItemsWithPreviewRows, summarizeBatchMatches } from '@/lib/batch';
import type { BatchRecord, MatchClassification, PreviewItemRow } from '@/lib/types';

interface ProductPreviewTableProps {
  rows: PreviewItemRow[];
  filename: string;
  totalItems: number;
  validItems: number;
  invalidItems: number;
  batchData?: BatchRecord | null;
}

function formatScore(score: number | null): string {
  if (score === null || !Number.isFinite(score)) return '';
  return `${Math.round(score * 100)}%`;
}

export function ProductPreviewTable({
  rows,
  filename,
  totalItems,
  validItems,
  invalidItems,
  batchData,
}: ProductPreviewTableProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'WARNING' | 'INVALID'>(
    'ALL'
  );
  const [duplicateFilter, setDuplicateFilter] = useState<'ALL' | MatchClassification>('ALL');
  const [pageSize, setPageSize] = useState<'ALL' | 25 | 50>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const batchItemByRowIndex = useMemo(() => {
    if (!batchData?.items?.length) return new Map();
    return associateBatchItemsWithPreviewRows(rows, batchData.items);
  }, [rows, batchData]);

  const matchSummary = useMemo(() => {
    if (!batchData?.items) return null;
    return summarizeBatchMatches(batchData.items);
  }, [batchData]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'ALL' && row.validation_status !== statusFilter) {
        return false;
      }
      const matchedBatchItem = batchItemByRowIndex.get(row.row_index);
      if (duplicateFilter !== 'ALL') {
        if (!matchedBatchItem || matchedBatchItem.matchClassification !== duplicateFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        row.part_number.toLowerCase().includes(q) ||
        row.product_name.toLowerCase().includes(q) ||
        (row.manufacturer ?? '').toLowerCase().includes(q) ||
        (row.size ?? '').toLowerCase().includes(q) ||
        row.validation_messages.some((m) => m.toLowerCase().includes(q)) ||
        (matchedBatchItem?.matchedErpId ?? '').toLowerCase().includes(q) ||
        (matchedBatchItem?.matchedErp?.partNumber ?? '').toLowerCase().includes(q) ||
        (matchedBatchItem?.matchedErp?.productName ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, query, statusFilter, duplicateFilter, batchItemByRowIndex]);

  useEffect(() => {
    setCurrentPage(1);
  }, [query, statusFilter, duplicateFilter, pageSize, rows]);

  const totalPages =
    pageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(filteredRows.length / pageSize));

  const visibleRows = useMemo(() => {
    if (pageSize === 'ALL') return filteredRows;
    const start = (currentPage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, pageSize, currentPage]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Table2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              3. Parsed Product Preview &amp; Batch Duplicate Check
            </h2>
            <p className="text-xs text-slate-500">
              Showing {visibleRows.length} of {filteredRows.length} matching records from{' '}
              <span className="font-medium text-slate-700">{filename}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            Total: {totalItems}
          </span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
            Valid: {validItems}
          </span>
          <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
            Invalid: {invalidItems}
          </span>
          {matchSummary && (
            <>
              <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
                EXACT: {matchSummary.EXACT}
              </span>
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                FUZZY: {matchSummary.FUZZY}
              </span>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 ring-1 ring-sky-200">
                NONE: {matchSummary.NONE}
              </span>
            </>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <Inbox className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800">No parsed items found</p>
          <p className="max-w-md text-xs text-slate-500">
            The backend completed processing <span className="font-medium">{filename}</span>,
            but zero product rows were returned for preview.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter part #, name, OEM, warnings, ERP match..."
                  className="w-72 rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | 'VALID' | 'WARNING' | 'INVALID')
                }
                aria-label="Filter by row validation status"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
              >
                <option value="ALL">All Row Statuses</option>
                <option value="VALID">VALID Only</option>
                <option value="WARNING">WARNING Only</option>
                <option value="INVALID">INVALID Only</option>
              </select>

              {batchData && (
                <select
                  value={duplicateFilter}
                  onChange={(e) =>
                    setDuplicateFilter(e.target.value as 'ALL' | MatchClassification)
                  }
                  aria-label="Filter by duplicate classification"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="ALL">All Duplicate Results</option>
                  <option value="EXACT">EXACT Match Only</option>
                  <option value="FUZZY">FUZZY Match Only</option>
                  <option value="NONE">NONE (New SKU) Only</option>
                </select>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600">
              <label htmlFor="preview-page-size" className="font-medium">
                Rows per view:
              </label>
              <select
                id="preview-page-size"
                value={String(pageSize)}
                onChange={(e) => {
                  const val = e.target.value;
                  setPageSize(val === 'ALL' ? 'ALL' : (Number(val) as 25 | 50));
                }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
              >
                <option value="ALL">All ({filteredRows.length})</option>
                <option value="25">25 per page</option>
                <option value="50">50 per page</option>
              </select>
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No rows match your current filter criteria.
            </div>
          ) : (
            <div className="max-h-[540px] overflow-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600 shadow-2xs">
                  <tr>
                    <th className="px-4 py-3">Part Number</th>
                    <th className="px-4 py-3">Product Name</th>
                    <th className="px-4 py-3">Manufacturer</th>
                    <th className="px-4 py-3">Size</th>
                    <th className="px-4 py-3">Source Row</th>
                    <th className="px-4 py-3">Row Status</th>
                    <th className="px-4 py-3">Item Status</th>
                    <th className="px-4 py-3">Duplicate Detection</th>
                    <th className="px-4 py-3">Warning Text</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {visibleRows.map((row) => {
                    const batchItem = batchItemByRowIndex.get(row.row_index);

                    return (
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
                          {row.source_ref ?? row.source_row ?? row.row_index}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {row.validation_status === 'VALID' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              VALID
                            </span>
                          )}
                          {row.validation_status === 'WARNING' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 ring-1 ring-amber-200">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              WARNING
                            </span>
                          )}
                          {row.validation_status === 'INVALID' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-medium text-rose-700 ring-1 ring-rose-200">
                              <XCircle className="h-3.5 w-3.5" />
                              INVALID
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {batchItem ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono-code text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                              <Database className="h-3 w-3 text-slate-500" />
                              {batchItem.status}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {batchItem ? (
                            <div className="space-y-1">
                              {batchItem.matchClassification === 'EXACT' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-800 ring-1 ring-rose-200">
                                  <CopyCheck className="h-3.5 w-3.5" />
                                  EXACT
                                  {batchItem.matchScore !== null &&
                                    ` (${formatScore(batchItem.matchScore)})`}
                                </span>
                              )}
                              {batchItem.matchClassification === 'FUZZY' && (
                                <span
                                  title={
                                    batchItem.matchScore !== null
                                      ? `Score: ${batchItem.matchScore.toFixed(4)}`
                                      : undefined
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200"
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                  FUZZY
                                  {batchItem.matchScore !== null &&
                                    ` (${formatScore(batchItem.matchScore)})`}
                                </span>
                              )}
                              {batchItem.matchClassification === 'NONE' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-semibold text-sky-800 ring-1 ring-sky-200">
                                  NONE
                                </span>
                              )}

                              {(batchItem.matchClassification === 'EXACT' ||
                                batchItem.matchClassification === 'FUZZY') && (
                                <div className="text-[11px] text-slate-600">
                                  {batchItem.matchedErp?.partNumber || batchItem.matchedErp?.productName ? (
                                    <span>
                                      ERP:{' '}
                                      <span className="font-mono-code font-semibold text-slate-800">
                                        {batchItem.matchedErp.partNumber}
                                      </span>
                                      {batchItem.matchedErp.productName &&
                                        ` — ${batchItem.matchedErp.productName}`}
                                    </span>
                                  ) : batchItem.matchedErpId ? (
                                    <span className="font-mono-code text-slate-500">
                                      ERP ID: {batchItem.matchedErpId}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">
                                      No ERP match details returned
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="max-w-sm px-4 py-3 text-slate-600">
                          {row.validation_messages.length > 0 ? (
                            <span className="text-amber-900">
                              {row.validation_messages.join(' | ')}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {pageSize !== 'ALL' && totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
              <span>
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
