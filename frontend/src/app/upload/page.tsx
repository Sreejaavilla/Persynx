'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCheck2,
  Layers,
  XCircle,
} from 'lucide-react';
import type {
  ManualColumnMapping,
  MappingSuggestions,
  UploadResponse,
} from '@persynix/shared';
import { AppHeader } from '@/components/AppHeader';
import { ColumnMappingPanel } from '@/components/ColumnMappingPanel';
import { FileDropzone } from '@/components/FileDropzone';
import { ProductPreviewTable } from '@/components/ProductPreviewTable';
import { WarningsAndErrorsPanel } from '@/components/WarningsAndErrorsPanel';
import {
  ApiRequestError,
  clearUploadedFile,
  getIntegrationStatus,
  IntegrationStatus,
  remapUploadedFile,
  uploadDocumentWithProgress,
} from '@/lib/api';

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
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);
  const [authMode, setAuthMode] = useState<'authenticated' | 'standalone' | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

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

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('persynx_auth_token');
      const mode = localStorage.getItem('persynx_auth_mode') as
        | 'authenticated'
        | 'standalone'
        | null;
      const email = localStorage.getItem('persynx_user_email');
      setAuthToken(token);
      setAuthMode(mode ?? 'standalone');
      setUserEmail(email);
    }

    getIntegrationStatus()
      .then(setIntegrationStatus)
      .catch(() =>
        setIntegrationStatus({
          configured: false,
          reachable: false,
          base_url: null,
          message: 'Backend server unreachable. Start @persynix/backend on port 4000.',
        })
      );
  }, []);

  const runUpload = async (file: File, mappingOverride?: ManualColumnMapping) => {
    setSelectedFile(file);
    setIsUploading(true);
    setProgress(0);
    setFatalError(null);
    setUploadResult(null);

    try {
      const response = await uploadDocumentWithProgress({
        file,
        columnMapping: mappingOverride,
        authToken,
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
    const fileId = uploadResult?.file_id ?? pendingRemapFileId;
    if (!fileId) return;

    setIsRemapping(true);
    setFatalError(null);

    try {
      const response = await remapUploadedFile({
        fileId,
        columnMapping: manualMapping,
        authToken,
      });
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
    if (fileId) {
      await clearUploadedFile(fileId);
    }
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

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <AppHeader
        integrationStatus={integrationStatus}
        authMode={authMode}
        userEmail={userEmail}
        onSignOut={() => {
          setAuthToken(null);
          setAuthMode(null);
          setUserEmail(null);
        }}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* Top Summary Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Catalog &amp; BOM Ingestion Workspace
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Upload Excel or PDF product sheets, verify Zod schema validation, adjust Excel
              column mappings, and review ERP sync readiness.
            </p>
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
                Ready for Person A batch queue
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
                Duplicates, missing optional fields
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

        {/* Person A Integration Banner */}
        {uploadResult?.batch_integration && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              uploadResult.batch_integration.status === 'SYNCED'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-sky-200 bg-sky-50/70 text-slate-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 shrink-0 text-sky-700" />
              <div>
                <span className="font-semibold">
                  Person A Batch &amp; Duplicate Integration ({uploadResult.batch_integration.status}):
                </span>{' '}
                {uploadResult.batch_integration.message}
              </div>
            </div>
            {uploadResult.batch_integration.batch_id && (
              <span className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 font-mono-code font-semibold text-emerald-800 ring-1 ring-emerald-200">
                <FileCheck2 className="h-3.5 w-3.5" />
                Batch: {uploadResult.batch_integration.batch_id}
              </span>
            )}
          </div>
        )}

        {/* 1. Upload Zone */}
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

        {/* Warnings & Errors */}
        <WarningsAndErrorsPanel
          warnings={uploadResult?.warnings ?? []}
          validationErrors={uploadResult?.validation_errors ?? []}
          fatalError={fatalError}
        />

        {/* 2. Excel Manual Column Mapping */}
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

        {/* 3. Parsed Preview Table */}
        {uploadResult && (
          <ProductPreviewTable
            rows={uploadResult.preview_rows}
            filename={uploadResult.filename}
          />
        )}
      </main>
    </div>
  );
}
