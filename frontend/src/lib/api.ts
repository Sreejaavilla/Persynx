import type {
  ManualColumnMapping,
  MappingSuggestions,
  UploadResponse,
} from './types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:5000';

export interface ApiErrorResponse {
  success: false;
  code?: string;
  message: string;
  file_id?: string;
  filename?: string;
  file_type?: 'excel' | 'pdf';
  available_columns?: string[];
  mapping_suggestions?: MappingSuggestions;
  detected_header_row?: number | null;
}

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly payload?: ApiErrorResponse;

  constructor(message: string, status: number, payload?: ApiErrorResponse) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.payload = payload;
  }
}

export function uploadDocumentWithProgress(params: {
  file: File;
  columnMapping?: ManualColumnMapping;
  onProgress?: (percent: number) => void;
}): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', params.file);
    if (params.columnMapping) {
      formData.append('column_mapping', JSON.stringify(params.columnMapping));
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/upload`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && params.onProgress) {
        const pct = Math.min(95, Math.round((event.loaded / event.total) * 95));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (params.onProgress) params.onProgress(100);
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        reject(
          new ApiRequestError(
            `Unexpected server response (HTTP ${xhr.status}).`,
            xhr.status
          )
        );
        return;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed as UploadResponse);
      } else {
        const errPayload = parsed as ApiErrorResponse;
        reject(
          new ApiRequestError(
            errPayload.message || `Upload failed with HTTP ${xhr.status}`,
            xhr.status,
            errPayload
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiRequestError(
          `Network error while connecting to ${API_BASE_URL}/upload. Is the backend server running?`,
          0
        )
      );
    };

    xhr.send(formData);
  });
}

export async function remapUploadedFile(params: {
  fileId: string;
  columnMapping: ManualColumnMapping;
}): Promise<UploadResponse> {
  const res = await fetch(`${API_BASE_URL}/upload/${encodeURIComponent(params.fileId)}/remap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ column_mapping: params.columnMapping }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errPayload = data as ApiErrorResponse;
    throw new ApiRequestError(
      errPayload.message || `Column remapping failed (HTTP ${res.status})`,
      res.status,
      errPayload
    );
  }
  return data as UploadResponse;
}

export async function clearUploadedFile(fileId: string): Promise<void> {
  await fetch(`${API_BASE_URL}/upload/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  }).catch(() => undefined);
}
