'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  Database,
  Loader2,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { AuthUser } from '@/lib/types';
import { AppHeader } from '@/components/AppHeader';
import { ColumnMappingPanel } from '@/components/ColumnMappingPanel';
import { FileDropzone } from '@/components/FileDropzone';
import { ProductPreviewTable } from '@/components/ProductPreviewTable';
import { WarningsAndErrorsPanel } from '@/components/WarningsAndErrorsPanel';
import { AUTH_API_BASE_URL, ApiRequestError, fetchCurrentUser } from '@/lib/api';
import {
  clearAuthSession,
  getStoredAccessToken,
  getStoredUser,
  isTokenExpired,
} from '@/lib/auth';
import {
  createInitialUploadWorkflowState,
  createUploadWorkflowController,
  type UploadWorkflowState,
} from '@/lib/workflow';

export default function UploadWorkspacePage() {
  const router = useRouter();

  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [workflow, setWorkflow] = useState<UploadWorkflowState>(
    createInitialUploadWorkflowState
  );
  const controllerRef = useRef<ReturnType<typeof createUploadWorkflowController> | null>(null);

  const getController = () => {
    if (!controllerRef.current) {
      controllerRef.current = createUploadWorkflowController((nextState) => {
        setWorkflow(nextState);
      });
    }
    return controllerRef.current;
  };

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

  if (!authChecked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 text-slate-700">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-sky-600" />
        <p className="text-sm font-medium">Checking operator session...</p>
      </div>
    );
  }

  const {
    selectedFile,
    isUploading,
    isRemapping,
    isClearing,
    isSyncingBatch,
    progress,
    uploadResult,
    batchId,
    batchData,
    batchError,
    availableColumns,
    mappingSuggestions,
    detectedHeaderRow,
    missingFields,
    manualMapping,
    showMappingPanel,
    uploadError,
    mappingError,
    deleteError,
  } = workflow;

  const canConfirmBatch =
    Boolean(uploadResult) &&
    (uploadResult?.items.length ?? 0) > 0 &&
    !batchData &&
    !isSyncingBatch &&
    !isUploading &&
    !isRemapping &&
    !isClearing;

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
              Upload Excel or PDF product sheets (up to 10 MB), review and adjust mappings if
              needed, then confirm once to create the ERP batch and run duplicate detection.
            </p>
          </div>

          {uploadResult?.file_type === 'excel' &&
            availableColumns.length > 0 &&
            !showMappingPanel &&
            !batchData && (
              <button
                type="button"
                disabled={isSyncingBatch || isRemapping || isUploading || isClearing}
                onClick={() => getController().setShowMappingPanel(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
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

        {uploadResult && !batchData && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-white px-5 py-4 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-sky-200">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Review Parsed Preview &amp; Confirm Batch
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {uploadResult.items.length === 0
                    ? 'No valid parsed items are available to submit as a batch.'
                    : uploadResult.file_type === 'excel'
                      ? 'Adjust Excel column mappings as needed above. No batch is created in the database until you confirm below.'
                      : 'Review all parsed PDF rows below. Click Confirm & Create Batch once you are ready to persist and run ERP duplicate detection.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={!canConfirmBatch}
              onClick={() => {
                void getController().confirmBatch();
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSyncingBatch ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                  Creating Batch...
                </>
              ) : (
                <>
                  <Database className="h-4 w-4 text-sky-400" />
                  Confirm &amp; Create Batch
                </>
              )}
            </button>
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
                <p className="font-semibold">Batch Creation Error</p>
                <p className="mt-0.5 text-amber-900">{batchError}</p>
                {batchId && (
                  <p className="mt-0.5 font-mono-code text-[11px] text-amber-800">
                    Created Batch ID: {batchId}
                  </p>
                )}
              </div>
            </div>
            {uploadResult && uploadResult.items.length > 0 && !batchData && (
              <button
                type="button"
                disabled={isSyncingBatch}
                onClick={() => {
                  void getController().confirmBatch();
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry Create Batch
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
              onClick={() => getController().resetLocalWorkspaceState()}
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
          onFileSelected={(file) => {
            void getController().runUpload(file);
          }}
          onRetry={() => {
            void getController().retryUpload();
          }}
          onClear={() => {
            void getController().clearUpload();
          }}
        />

        <WarningsAndErrorsPanel
          warnings={uploadResult?.warnings ?? []}
          validationErrors={uploadResult?.validation_errors ?? []}
          fatalError={uploadError}
        />

        {showMappingPanel && availableColumns.length > 0 && !batchData && (
          <ColumnMappingPanel
            availableColumns={availableColumns}
            mappingSuggestions={mappingSuggestions}
            detectedHeaderRow={detectedHeaderRow}
            missingFields={missingFields}
            mappingError={mappingError}
            value={manualMapping}
            isApplying={isRemapping}
            onChange={(next) => getController().setManualMapping(next)}
            onApply={() => {
              void getController().applyMapping();
            }}
            onCancel={uploadResult ? () => getController().setShowMappingPanel(false) : undefined}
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
