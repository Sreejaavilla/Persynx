'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  XCircle,
} from 'lucide-react';
import type {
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
  ApiRequestError,
  clearUploadedFile,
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

        {/* Honest Integration Notice */}
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <Clock className="h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <span className="font-semibold">ERP Batch Sync &amp; Duplicate Check Pending:</span>{' '}
            Person A&apos;s batch persistence and duplicate-checking APIs are not yet connected.
            Records below reflect live parser extraction and Zod validation only.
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
      </main>
    </div>
  );
}
