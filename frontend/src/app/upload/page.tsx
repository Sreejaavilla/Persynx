'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  Database,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  AuthUser,
  BatchRecord,
  ManualColumnMapping,
  MappingSuggestions,
  UploadResponse,
} from '@/lib/types';
import { AppHeader } from '@/components/AppHeader';
import { ColumnMappingPanel } from '@/components/ColumnMappingPanel';
import { FileDropzone } from '@/components/FileDropzone';
import { ProductPreviewTable } from '@/components/ProductPreviewTable';
import { WarningsAndErrorsPanel } from '@/components/WarningsAndErrorsPanel';
import {
  AUTH_API_BASE_URL,
  ApiRequestError,
  clearUploadedFile,
  createBatch,
  fetchCurrentUser,
  formatUploadErrorMessage,
  getBatchById,
  remapUploadedFile,
  uploadDocumentWithProgress,
} from '@/lib/api';
import {
  clearAuthSession,
  getStoredAccessToken,
  getStoredUser,
  isTokenExpired,
} from '@/lib/auth';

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

function generateIdempotencyKey(): string | undefined {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return undefined;
}

export default function UploadWorkspacePage() {
  const router = useRouter();

  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemapping, setIsRemapping] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isSyncingBatch, setIsSyncingBatch] = useState(false);
  const [progress, setProgress] = useState(0);

  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [batchData, setBatchData] = useState<BatchRecord | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  const [pendingRemapFileId, setPendingRemapFileId] = useState<string | null>(null);
  const [availableColumns, setAvailableColumns] = useState<string[]>([]);
  const [mappingSuggestions, setMappingSuggestions] = useState<
    MappingSuggestions | Record<string, unknown>
  >({});
  const [detectedHeaderRow, setDetectedHeaderRow] = useState<number | null>(null);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [manualMapping, setManualMapping] = useState<ManualColumnMapping>({});
  const [showMappingPanel, setShowMappingPanel] = useState(false);

  const [uploadError, setUploadError] = useState<string | null>(null);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const rawToken = getStoredAccessToken();
    if (!rawToken) {
      clearAuthSession();
      router.replace('/login');
      return;
    }

    if (isTokenExpired(rawToken)) {
      clearAuthSession();
      router.replace('/login?reason=expired');
      return;
    }

    setCurrentUser(getStoredUser());
    setAuthChecked(true);

    let active = true;
    fetchCurrentUser()
      .then((res) => {
        if (!active) return;
        setCurrentUser(res.user);
        setAuthNotice(null);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiRequestError) {
          if (err.status === 401) {
            return;
          }
          if (err.isNetworkError || err.status === 404) {
            setAuthNotice(
              `Person A session check (/api/v1/auth/me) is currently unavailable at ${AUTH_API_BASE_URL}.`
            );
          }
        }
      });

    return () => {
      active = false;
    };
  }, [router]);

  const resetLocalWorkspaceState = () => {
    setSelectedFile(null);
    setUploadResult(null);
    setBatchId(null);
    setBatchData(null);
    setBatchError(null);
    setPendingRemapFileId(null);
    setAvailableColumns([]);
    setMappingSuggestions({});
    setDetectedHeaderRow(null);
    setMissingFields([]);
    setManualMapping({});
    setShowMappingPanel(false);
    setUploadError(null);
    setMappingError(null);
    setDeleteError(null);
    setProgress(0);
  };

  const syncBatchFromParsedResult = async (parsed: UploadResponse) => {
    setBatchId(null);
    setBatchData(null);
    setBatchError(null);

    if (parsed.items.length === 0) {
      return;
    }

    setIsSyncingBatch(true);
    try {
      const idempotencyKey = generateIdempotencyKey();
      const created = await createBatch(
        {
          filename: parsed.filename,
          items: parsed.items,
        },
        idempotencyKey
      );

      const createdId = created.batch.id;
      setBatchId(createdId);

      // Retrieve persisted batch record via GET /api/v1/batches/:id
      const fetched = await getBatchById(createdId);
      setBatchData(fetched.batch);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          return;
        }
        if (err.isNetworkError || err.status === 0) {
          setBatchError(
            `Batch sync unavailable: could not reach Person A's batch API at ${AUTH_API_BASE_URL}/api/v1/batches. Showing local parser results only.`
          );
        } else if (err.status === 404) {
          setBatchError(
            `Batch endpoint /api/v1/batches is not available on ${AUTH_API_BASE_URL} (HTTP 404). Showing local parser results without duplicate detection.`
          );
        } else {
          setBatchError(`Batch creation/lookup failed: ${err.message}`);
        }
      } else {
        setBatchError('Unexpected error while creating batch with Person A backend.');
      }
    } finally {
      setIsSyncingBatch(false);
    }
  };

  const runUpload = async (file: File, mappingOverride?: ManualColumnMapping) => {
    setSelectedFile(file);
    setIsUploading(true);
    setProgress(0);
    setUploadError(null);
    setMappingError(null);
    setDeleteError(null);
    setBatchError(null);
    setBatchId(null);
    setBatchData(null);
    setUploadResult(null);
    setShowMappingPanel(false);
    setMissingFields([]);

    try {
      const response = await uploadDocumentWithProgress({
        file,
        columnMapping: mappingOverride,
        onProgress: setProgress,
      });

      setUploadResult(response);
      setPendingRemapFileId(response.file_id ?? null);
      setAvailableColumns(response.available_columns ?? []);
      setMappingSuggestions(response.mapping_suggestions ?? {});
      setDetectedHeaderRow(response.detected_header_row ?? null);
      setManualMapping(extractInitialMapping(response.mapping_suggestions));
      setShowMappingPanel(false);

      await syncBatchFromParsedResult(response);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          return;
        }
        if (err.status === 422 && err.payload?.available_columns && err.payload.file_id) {
          setPendingRemapFileId(err.payload.file_id);
          setAvailableColumns(err.payload.available_columns);
          setMappingSuggestions(err.payload.mapping_suggestions ?? {});
          setDetectedHeaderRow(err.payload.detected_header_row ?? null);
          setMissingFields(err.payload.missing_fields ?? ['part_number', 'product_name']);
          setManualMapping(extractInitialMapping(err.payload.mapping_suggestions));
          setShowMappingPanel(true);
          setMappingError(formatUploadErrorMessage(err));
        } else {
          setPendingRemapFileId(null);
          setAvailableColumns([]);
          setMappingSuggestions({});
          setDetectedHeaderRow(null);
          setShowMappingPanel(false);
          setUploadError(formatUploadErrorMessage(err));
        }
      } else {
        setUploadError('An unexpected error occurred while uploading the file.');
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleApplyMapping = async () => {
    const fileId = uploadResult?.file_id ?? pendingRemapFileId;
    if (!fileId) {
      setMappingError('No active uploaded file session was found. Re-upload the spreadsheet first.');
      return;
    }

    setIsRemapping(true);
    setMappingError(null);
    setUploadError(null);
    setDeleteError(null);

    try {
      const response = await remapUploadedFile({
        fileId,
        columnMapping: manualMapping,
      });
      setUploadResult(response);
      setPendingRemapFileId(response.file_id ?? fileId);
      setAvailableColumns(response.available_columns ?? availableColumns);
      setMappingSuggestions(response.mapping_suggestions ?? mappingSuggestions);
      setDetectedHeaderRow(response.detected_header_row ?? detectedHeaderRow);
      setMissingFields([]);
      setShowMappingPanel(false);

      await syncBatchFromParsedResult(response);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          return;
        }
        if (err.payload?.available_columns) {
          setAvailableColumns(err.payload.available_columns);
        }
        if (err.payload?.mapping_suggestions) {
          setMappingSuggestions(err.payload.mapping_suggestions);
        }
        if (err.payload?.missing_fields) {
          setMissingFields(err.payload.missing_fields);
        }
        setMappingError(formatUploadErrorMessage(err));
      } else {
        setMappingError('Failed to apply manual column mapping.');
      }
    } finally {
      setIsRemapping(false);
    }
  };

  const handleClear = async () => {
    const fileId = uploadResult?.file_id ?? pendingRemapFileId;
    setDeleteError(null);

    if (!fileId) {
      resetLocalWorkspaceState();
      return;
    }

    setIsClearing(true);
    try {
      await clearUploadedFile(fileId);
      resetLocalWorkspaceState();
    } catch (err) {
      setDeleteError(
        `Failed to delete uploaded file on the server: ${formatUploadErrorMessage(err)}`
      );
    } finally {
      setIsClearing(false);
    }
  };

  const handleRetry = () => {
    if (!selectedFile) return;
    runUpload(selectedFile);
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 text-slate-700">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-sky-600" />
        <p className="text-sm font-medium">Checking operator session...</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <AppHeader
        currentUser={currentUser}
        onLogout={() => {
          clearAuthSession();
          router.replace('/login');
        }}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Catalog &amp; BOM Ingestion Workspace
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Upload Excel or PDF product sheets (up to 10 MB), verify Zod validation, and run
              ERP batch persistence &amp; duplicate detection.
            </p>
          </div>

          {uploadResult?.file_type === 'excel' && availableColumns.length > 0 && !showMappingPanel && (
            <button
              type="button"
              onClick={() => setShowMappingPanel(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <Columns3 className="h-4 w-4 text-sky-600" />
              Adjust Mapping
            </button>
          )}
        </div>

        {authNotice && (
          <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>{authNotice}</span>
          </div>
        )}

        {isSyncingBatch && (
          <div className="flex items-center gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-medium text-sky-900">
            <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
            <span>Creating batch record and running ERP duplicate detection...</span>
          </div>
        )}

        {batchData && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 shrink-0 text-emerald-700" />
              <div>
                <span className="font-semibold">Batch Persisted:</span>{' '}
                <span className="font-mono-code font-semibold">{batchData.id}</span>
                <span className="mx-2 text-emerald-400">&bull;</span>
                <span>
                  Status: <strong className="font-mono-code">{batchData.status}</strong>
                </span>
                <span className="mx-2 text-emerald-400">&bull;</span>
                <span>{batchData.itemCount} items classified</span>
              </div>
            </div>
          </div>
        )}

        {batchError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Batch Sync &amp; Duplicate Detection Notice</p>
                <p className="mt-0.5 text-amber-900">{batchError}</p>
                {batchId && (
                  <p className="mt-0.5 font-mono-code text-[11px] text-amber-800">
                    Created Batch ID: {batchId}
                  </p>
                )}
              </div>
            </div>
            {uploadResult && uploadResult.items.length > 0 && (
              <button
                type="button"
                disabled={isSyncingBatch}
                onClick={() => syncBatchFromParsedResult(uploadResult)}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry Batch Sync
              </button>
            )}
          </div>
        )}

        {deleteError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            <div className="flex items-start gap-2.5">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">Delete Request Failed</p>
                <p className="mt-0.5 text-rose-800">{deleteError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetLocalWorkspaceState}
              className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Dismiss Locally
            </button>
          </div>
        )}

        {uploadResult && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total Records Parsed</span>
                <CheckCircle2 className="h-4 w-4 text-sky-600" />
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
                <span>Valid Records</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-700">
                {uploadResult.valid_items}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Passed Zod schema validation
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
                <span>Invalid Records</span>
                <XCircle className="h-4 w-4 text-rose-500" />
              </div>
              <div className="mt-2 text-2xl font-bold text-rose-700">
                {uploadResult.invalid_items}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Failed validation checks
              </div>
            </div>
          </div>
        )}

        <FileDropzone
          selectedFile={selectedFile}
          isUploading={isUploading || isClearing}
          progress={progress}
          hasResult={Boolean(uploadResult)}
          hasError={Boolean(uploadError || mappingError || deleteError)}
          onFileSelected={(file) => runUpload(file)}
          onRetry={handleRetry}
          onClear={handleClear}
        />

        <WarningsAndErrorsPanel
          warnings={uploadResult?.warnings ?? []}
          validationErrors={uploadResult?.validation_errors ?? []}
          fatalError={uploadError}
        />

        {showMappingPanel && availableColumns.length > 0 && (
          <ColumnMappingPanel
            availableColumns={availableColumns}
            mappingSuggestions={mappingSuggestions}
            detectedHeaderRow={detectedHeaderRow}
            missingFields={missingFields}
            mappingError={mappingError}
            value={manualMapping}
            isApplying={isRemapping}
            onChange={setManualMapping}
            onApply={handleApplyMapping}
            onCancel={uploadResult ? () => setShowMappingPanel(false) : undefined}
          />
        )}

        {uploadResult && (
          <ProductPreviewTable
            rows={uploadResult.preview_rows}
            filename={uploadResult.filename}
            totalItems={uploadResult.total_items}
            validItems={uploadResult.valid_items}
            invalidItems={uploadResult.invalid_items}
            batchData={batchData}
          />
        )}
      </main>
    </div>
  );
}
