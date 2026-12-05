'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  LoaderCircle,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';
import type {
  ManualColumnMapping,
  MappingSuggestions,
  ParsedItem,
  UploadResponse,
} from '@/lib/types';
import { AppHeader } from '@/components/AppHeader';
import { useAuth } from '@/components/AuthProvider';
import { ColumnMappingPanel } from '@/components/ColumnMappingPanel';
import { FileDropzone } from '@/components/FileDropzone';
import { ProductPreviewTable } from '@/components/ProductPreviewTable';
import { WarningsAndErrorsPanel } from '@/components/WarningsAndErrorsPanel';
import {
  ApiRequestError,
  createBatch,
  clearUploadedFile,
  getBatch,
  remapUploadedFile,
  uploadDocumentWithProgress,
  type BatchMatchClassification,
  type BatchRecord,
} from '@/lib/api';

function getValidBatchItems(items: unknown): ParsedItem[] {
  if (!Array.isArray(items)) return [];
  const candidates: unknown[] = items;

  return candidates
    .filter((item): item is ParsedItem => {
      if (typeof item !== 'object' || item === null) return false;
      const candidate = item as Record<string, unknown>;
      return (
        typeof candidate.part_number === 'string' &&
        candidate.part_number.trim().length > 0 &&
        typeof candidate.product_name === 'string' &&
        candidate.product_name.trim().length > 0 &&
        (candidate.manufacturer === undefined ||
          typeof candidate.manufacturer === 'string') &&
        (candidate.size === undefined || typeof candidate.size === 'string') &&
        (candidate.source_row === undefined ||
          (typeof candidate.source_row === 'number' &&
            Number.isInteger(candidate.source_row) &&
            candidate.source_row > 0))
      );
    })
    .map((item) => {
      const parsedItem: ParsedItem = {
        part_number: item.part_number.trim(),
        product_name: item.product_name.trim(),
      };
      const manufacturer = item.manufacturer?.trim();
      const size = item.size?.trim();
      if (manufacturer) parsedItem.manufacturer = manufacturer;
      if (size) parsedItem.size = size;
      if (item.source_row !== undefined) parsedItem.source_row = item.source_row;
      return parsedItem;
    });
}

function getMatchClassificationStyles(
  classification: BatchMatchClassification
): string {
  if (classification === 'EXACT') {
    return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
  }
  if (classification === 'FUZZY') {
    return 'bg-amber-50 text-amber-800 ring-amber-200';
  }
  return 'bg-slate-100 text-slate-700 ring-slate-200';
}

function getActionErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function extractInitialMapping(
  suggestions?: MappingSuggestions | Record<string, unknown>
): ManualColumnMapping {
  if (!suggestions) return {};
  const s = suggestions as Partial<MappingSuggestions>;
  return {
    part_number: s.part_number?.suggested_column ?? undefined,
    product_name: s.product_name?.suggested_column ?? undefined,
    manufacturer: s.manufacturer?.suggested_column ?? undefined,
    size: s.size?.suggested_column ?? undefined,
  };
}

export default function UploadWorkspacePage() {
  const router = useRouter();
  const { accessToken, isAuthenticated } = useAuth();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemapping, setIsRemapping] = useState(false);
  const [progress, setProgress] = useState(0);

  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const [pendingRemapFileId, setPendingRemapFileId] = useState<string | null>(null);
  const [availableColumns, setAvailableColumns] = useState<string[]>([]);
  const [mappingSuggestions, setMappingSuggestions] = useState<
    MappingSuggestions | Record<string, unknown>
  >({});
  const [detectedHeaderRow, setDetectedHeaderRow] = useState<number | null>(null);
  const [manualMapping, setManualMapping] = useState<ManualColumnMapping>({});
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchRecord | null>(null);
  const [batchIdToRetrieve, setBatchIdToRetrieve] = useState<string | null>(null);
  const [isSavingBatch, setIsSavingBatch] = useState(false);
  const [isLoadingBatch, setIsLoadingBatch] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [isBatchStale, setIsBatchStale] = useState(false);
  const batchItems = useMemo(
    () => getValidBatchItems(uploadResult?.items),
    [uploadResult]
  );
  const batchSaveInProgress = useRef(false);
  const batchLoadInProgress = useRef(false);
  const parsedDataVersion = useRef(0);
  const savedBatchVersion = useRef<number | null>(null);
  const batchIdempotencyKey = useRef<{ version: number; key: string } | null>(
    null
  );

  useEffect(() => {
    if (!isAuthenticated) router.replace('/login');
  }, [isAuthenticated, router]);

  const markParsedDataChanged = () => {
    parsedDataVersion.current += 1;
    batchIdempotencyKey.current = null;
    if (batchIdToRetrieve) setIsBatchStale(true);
  };

  const runUpload = async (file: File, mappingOverride?: ManualColumnMapping) => {
    if (!accessToken) return;
    markParsedDataChanged();
    setSelectedFile(file);
    setIsUploading(true);
    setProgress(0);
    setFatalError(null);
    setBatchError(null);
    setUploadResult(null);

    try {
      const response = await uploadDocumentWithProgress({
        file,
        accessToken,
        columnMapping: mappingOverride,
        onProgress: setProgress,
      });

      setUploadResult(response);
      setPendingRemapFileId(response.file_id ?? null);
      setAvailableColumns(response.available_columns ?? []);
      setMappingSuggestions(response.mapping_suggestions ?? {});
      setDetectedHeaderRow(response.detected_header_row ?? null);
      setManualMapping(extractInitialMapping(response.mapping_suggestions));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setFatalError(err.message);
        if (err.payload?.available_columns && err.payload.file_id) {
          setPendingRemapFileId(err.payload.file_id);
          setAvailableColumns(err.payload.available_columns);
          setMappingSuggestions(err.payload.mapping_suggestions ?? {});
          setDetectedHeaderRow(err.payload.detected_header_row ?? null);
          setManualMapping(extractInitialMapping(err.payload.mapping_suggestions));
        }
      } else {
        setFatalError('An unexpected error occurred while uploading the file.');
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleApplyMapping = async () => {
    if (!accessToken) return;
    const fileId = uploadResult?.file_id ?? pendingRemapFileId;
    if (!fileId) return;

    setIsRemapping(true);
    setFatalError(null);

    try {
      const response = await remapUploadedFile({
        fileId,
        columnMapping: manualMapping,
        accessToken,
      });
      markParsedDataChanged();
      setUploadResult(response);
      setAvailableColumns(response.available_columns ?? availableColumns);
      setMappingSuggestions(response.mapping_suggestions ?? mappingSuggestions);
      setDetectedHeaderRow(response.detected_header_row ?? detectedHeaderRow);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setFatalError(err.message);
      } else {
        setFatalError('Failed to apply manual column mapping.');
      }
    } finally {
      setIsRemapping(false);
    }
  };

  const handleClear = async () => {
    const fileId = uploadResult?.file_id ?? pendingRemapFileId;
    if (fileId && !accessToken) return;
    if (fileId && accessToken) {
      try {
        await clearUploadedFile(fileId, accessToken);
      } catch (err) {
        setFatalError(
          err instanceof ApiRequestError
            ? err.message
            : 'Failed to delete the uploaded file.'
        );
        return;
      }
    }
    markParsedDataChanged();
    setSelectedFile(null);
    setUploadResult(null);
    setPendingRemapFileId(null);
    setAvailableColumns([]);
    setMappingSuggestions({});
    setDetectedHeaderRow(null);
    setManualMapping({});
    setFatalError(null);
    setProgress(0);
  };

  const handleRetry = () => {
    if (!selectedFile) return;
    runUpload(selectedFile);
  };

  const handleSaveBatch = async () => {
    if (
      batchSaveInProgress.current ||
      isUploading ||
      isRemapping ||
      !accessToken ||
      !uploadResult ||
      batchItems.length === 0
    ) {
      return;
    }

    batchSaveInProgress.current = true;
    const versionBeingSaved = parsedDataVersion.current;
    let idempotencyAttempt = batchIdempotencyKey.current;
    if (!idempotencyAttempt || idempotencyAttempt.version !== versionBeingSaved) {
      idempotencyAttempt = {
        version: versionBeingSaved,
        key: crypto.randomUUID(),
      };
      batchIdempotencyKey.current = idempotencyAttempt;
    }
    setIsSavingBatch(true);
    setBatchError(null);

    try {
      const created = await createBatch(
        uploadResult.filename,
        batchItems,
        accessToken,
        idempotencyAttempt.key
      );
      savedBatchVersion.current = versionBeingSaved;
      setBatchIdToRetrieve(created.batch.id);
      setIsBatchStale(true);

      try {
        const persisted = await getBatch(created.batch.id, accessToken);
        setBatchResult(persisted.batch);
        setIsBatchStale(
          parsedDataVersion.current !== savedBatchVersion.current
        );
      } catch (error) {
        setBatchError(
          `Batch was saved, but its persisted results could not be loaded. ${getActionErrorMessage(
            error,
            'Please try retrieving the batch again.'
          )}`
        );
      }
    } catch (error) {
      setBatchError(
        getActionErrorMessage(error, 'Unable to save the parsed batch.')
      );
    } finally {
      batchSaveInProgress.current = false;
      setIsSavingBatch(false);
    }
  };

  const handleRetrieveBatch = async () => {
    if (
      batchLoadInProgress.current ||
      batchSaveInProgress.current ||
      !accessToken ||
      !batchIdToRetrieve
    ) {
      return;
    }

    batchLoadInProgress.current = true;
    setIsLoadingBatch(true);
    setBatchError(null);
    try {
      const persisted = await getBatch(batchIdToRetrieve, accessToken);
      setBatchResult(persisted.batch);
      setIsBatchStale(
        parsedDataVersion.current !== savedBatchVersion.current
      );
    } catch (error) {
      setBatchError(
        getActionErrorMessage(error, 'Unable to retrieve the saved batch.')
      );
    } finally {
      batchLoadInProgress.current = false;
      setIsLoadingBatch(false);
    }
  };

  if (!isAuthenticated || !accessToken) return null;

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <AppHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Catalog &amp; BOM Ingestion Workspace
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Upload Excel or PDF product sheets, inspect Zod schema validation, and
              adjust Excel column mappings before downstream ERP sync.
            </p>
          </div>
        </div>

        {/* Batch integration notice */}
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <Clock className="h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <span className="font-semibold">Batch Save &amp; Duplicate Check:</span>{' '}
            Save parsed output explicitly to persist valid records and check for ERP matches.
            Invalid rows remain available for review and are not submitted.
          </div>
        </div>

        {/* KPI Cards when results exist */}
        {uploadResult && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total Records Parsed</span>
                <Layers className="h-4 w-4 text-sky-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {uploadResult.total_items}
              </div>
              <div className="mt-1 text-[11px] uppercase tracking-wider text-slate-400">
                Source: {uploadResult.file_type}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Valid Zod Records</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-700">
                {uploadResult.valid_items}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Conforms to shared ParsedItem contract
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Parser Warnings</span>
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              </div>
              <div className="mt-2 text-2xl font-bold text-amber-700">
                {uploadResult.warnings.length}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Duplicates, missing optional fields, heuristics
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Validation Errors</span>
                <XCircle className="h-4 w-4 text-rose-500" />
              </div>
              <div className="mt-2 text-2xl font-bold text-rose-700">
                {uploadResult.invalid_items}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Missing required fields
              </div>
            </div>
          </div>
        )}

        <FileDropzone
          selectedFile={selectedFile}
          isUploading={isUploading}
          progress={progress}
          hasResult={Boolean(uploadResult)}
          hasError={Boolean(fatalError)}
          onFileSelected={(file) => runUpload(file)}
          onRetry={handleRetry}
          onClear={handleClear}
        />

        <WarningsAndErrorsPanel
          warnings={uploadResult?.warnings ?? []}
          validationErrors={uploadResult?.validation_errors ?? []}
          fatalError={fatalError}
        />

        {availableColumns.length > 0 && (
          <ColumnMappingPanel
            availableColumns={availableColumns}
            mappingSuggestions={mappingSuggestions}
            detectedHeaderRow={detectedHeaderRow}
            value={manualMapping}
            isApplying={isRemapping}
            onChange={setManualMapping}
            onApply={handleApplyMapping}
          />
        )}

        {uploadResult && (
          <ProductPreviewTable
            rows={uploadResult.preview_rows}
            filename={uploadResult.filename}
          />
        )}

        {uploadResult && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
                  Save Batch &amp; Check Duplicates
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {batchItems.length} valid parsed item{batchItems.length === 1 ? '' : 's'} will be
                  saved from {uploadResult.filename}. Invalid rows are excluded.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveBatch}
                disabled={
                  batchItems.length === 0 ||
                  isSavingBatch ||
                  isLoadingBatch ||
                  isUploading ||
                  isRemapping
                }
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSavingBatch ? (
                  <LoaderCircle className="h-4 w-4 animate-spin text-sky-300" />
                ) : (
                  <Save className="h-4 w-4 text-sky-300" />
                )}
                {isSavingBatch ? 'Saving Batch...' : 'Save Batch & Check Duplicates'}
              </button>
            </div>
            {batchItems.length === 0 && (
              <p className="mt-3 text-xs text-amber-800" role="status">
                There are no valid parsed items to save.
              </p>
            )}
          </section>
        )}

        {batchError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            {batchError}
          </div>
        )}

        {(batchResult || batchIdToRetrieve) && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
                  Persisted Batch Results
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Results below are loaded from the saved batch.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRetrieveBatch}
                disabled={isLoadingBatch || isSavingBatch}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
              >
                {isLoadingBatch ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {batchResult?.id === batchIdToRetrieve
                  ? 'Reload Persisted Batch'
                  : 'Load Latest Saved Batch'}
              </button>
            </div>

            {isBatchStale && batchResult && (
              <div
                role="status"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              >
                Parsed data has changed since this batch was saved. Save the updated data
                explicitly to create current results.
              </div>
            )}

            {batchResult ? (
              <>
                <dl className="grid gap-3 rounded-lg bg-slate-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="font-medium text-slate-500">Batch ID</dt>
                    <dd className="mt-1 break-all font-mono-code text-slate-900">
                      {batchResult.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Filename</dt>
                    <dd className="mt-1 break-words font-medium text-slate-900">
                      {batchResult.filename}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Total Items</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {batchResult.itemCount}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Processing Status</dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {batchResult.status}
                    </dd>
                  </div>
                </dl>

                {batchResult.items.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                    This saved batch contains no items.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        <tr>
                          <th className="px-4 py-3">Part Number</th>
                          <th className="px-4 py-3">Product Name</th>
                          <th className="px-4 py-3">Manufacturer</th>
                          <th className="px-4 py-3">Match</th>
                          <th className="px-4 py-3">Score</th>
                          <th className="px-4 py-3">Duplicate</th>
                          <th className="px-4 py-3">Processing Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {batchResult.items.map((item, index) => (
                          <tr
                            key={item.id ?? `${item.partNumber}-${item.sourceRow ?? index}`}
                            className="transition hover:bg-slate-50/80"
                          >
                            <td className="whitespace-nowrap px-4 py-3 font-mono-code font-semibold text-slate-900">
                              {item.partNumber}
                            </td>
                            <td className="max-w-xs px-4 py-3 font-medium text-slate-800">
                              {item.productName}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                              {item.manufacturer || '—'}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-1 font-semibold ring-1 ${getMatchClassificationStyles(
                                  item.matchClassification
                                )}`}
                              >
                                {item.matchClassification}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                              {item.matchScore === null
                                ? '—'
                                : `${(item.matchScore * 100).toFixed(1)}%`}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-1 font-medium ${
                                  item.duplicateFlag
                                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                    : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                                }`}
                              >
                                {item.duplicateFlag ? 'Yes' : 'No'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                              {item.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-600">
                Batch {batchIdToRetrieve} is saved. Retrieve it to display persisted results.
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
