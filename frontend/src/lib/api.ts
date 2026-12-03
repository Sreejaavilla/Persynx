import type {
  ManualColumnMapping,
  MappingSuggestions,
  UploadResponse,
} from '@persynix/shared';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000';

export const AUTH_BASE_URL =
  process.env.NEXT_PUBLIC_AUTH_API_URL?.replace(/\/+$/, '') || API_BASE_URL;

export interface IntegrationStatus {
  configured: boolean;
  reachable: boolean;
  base_url: string | null;
  message: string;
}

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

export async function getIntegrationStatus(): Promise<IntegrationStatus> {
  const res = await fetch(`${API_BASE_URL}/integration/status`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Failed to fetch backend integration status');
  }
  return res.json();
}

export async function loginWithPersonA(credentials: {
  email: string;
  password: string;
}): Promise<{ token?: string; user?: Record<string, unknown>; raw: Record<string, unknown> }> {
  const res = await fetch(`${AUTH_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: credentials.email,
      username: credentials.email,
      password: credentials.password,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errMsg =
      typeof data.message === 'string'
        ? data.message
        : `Authentication failed (HTTP ${res.status})`;
    throw new ApiRequestError(errMsg, res.status, data as unknown as ApiErrorResponse);
  }

  const token =
    (typeof data.token === 'string' && data.token) ||
    (typeof data.access_token === 'string' && data.access_token) ||
    (typeof data.accessToken === 'string' && data.accessToken) ||
    undefined;

  return {
    token,
    user: (data.user as Record<string, unknown> | undefined) ?? undefined,
    raw: data,
  };
}

export function uploadDocumentWithProgress(params: {
  file: File;
  columnMapping?: ManualColumnMapping;
  authToken?: string | null;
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

    if (params.authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${params.authToken}`);
    }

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
  authToken?: string | null;
}): Promise<UploadResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.authToken) {
    headers.Authorization = `Bearer ${params.authToken}`;
  }

  const res = await fetch(`${API_BASE_URL}/upload/${encodeURIComponent(params.fileId)}/remap`, {
    method: 'POST',
    headers,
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
