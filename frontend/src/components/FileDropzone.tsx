'use client';

import { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Loader2,
  RotateCcw,
  Trash2,
  UploadCloud,
} from 'lucide-react';

interface FileDropzoneProps {
  selectedFile: File | null;
  isUploading: boolean;
  progress: number;
  hasResult: boolean;
  hasError: boolean;
  onFileSelected: (file: File) => void;
  onRetry: () => void;
  onClear: () => void;
}

const ACCEPTED_EXTENSIONS = '.xlsx,.xls,.pdf';

export function FileDropzone({
  selectedFile,
  isUploading,
  progress,
  hasResult,
  hasError,
  onFileSelected,
  onRetry,
  onClear,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
            1. Document Upload
          </h2>
          <p className="text-xs text-slate-500">
            Upload industrial BOMs, supplier catalogs, or procurement sheets (.xlsx, .xls, .pdf up to 10 MB).
          </p>
        </div>

        {(selectedFile || hasResult || hasError) && (
          <div className="flex items-center gap-2">
            {selectedFile && !isUploading && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry Parse
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (inputRef.current) inputRef.current.value = '';
                onClear();
              }}
              disabled={isUploading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Upload
            </button>
          </div>
        )}
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => !isUploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isUploading) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!isUploading) {
            handleFiles(e.dataTransfer.files);
          }
        }}
        className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${
          isDragging
            ? 'border-sky-500 bg-sky-50/70'
            : 'border-slate-300 bg-slate-50/70 hover:border-sky-400 hover:bg-slate-50'
        } ${isUploading ? 'cursor-wait opacity-80' : 'cursor-pointer'}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
          aria-label="Select Excel or PDF product file"
        />

        {isUploading ? (
          <div className="flex w-full max-w-md flex-col items-center gap-3">
            <Loader2 className="h-9 w-9 animate-spin text-sky-600" />
            <div className="text-sm font-medium text-slate-800">
              {progress < 100
                ? `Uploading ${selectedFile?.name ?? 'document'}...`
                : 'Extracting & validating industrial product records...'}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-sky-600 transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-xs font-medium text-slate-500">{progress}%</div>
          </div>
        ) : selectedFile ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-100 text-sky-700">
              {selectedFile.name.toLowerCase().endsWith('.pdf') ? (
                <FileText className="h-6 w-6" />
              ) : (
                <FileSpreadsheet className="h-6 w-6" />
              )}
            </div>
            <p className="text-sm font-semibold text-slate-800">{selectedFile.name}</p>
            <p className="text-xs text-slate-500">
              {(selectedFile.size / 1024).toFixed(1)} KB &middot; Click or drop another file to replace
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-200/80 text-slate-600">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-slate-800">
              Drag &amp; drop an Excel or PDF catalog here, or{' '}
              <span className="font-semibold text-sky-600 underline underline-offset-2">
                browse files
              </span>
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
              <span className="rounded bg-white px-2 py-0.5 font-medium ring-1 ring-slate-200">
                .XLSX
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-medium ring-1 ring-slate-200">
                .XLS
              </span>
              <span className="rounded bg-white px-2 py-0.5 font-medium ring-1 ring-slate-200">
                .PDF
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
