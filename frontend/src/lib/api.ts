import {
  clearAuthSession,
  getStoredAccessToken,
  isTokenExpired,
  redirectToLogin,
} from './auth';
import type {
  BatchResponse,
  CreateBatchRequest,
  DeleteUploadResponse,
  LoginRequest,
  LoginResponse,
  ManualColumnMapping,
  MappingSuggestions,
  MeResponse,
  UploadResponse,
} from './types';

function normalizeBaseUrl(rawUrl: string | undefined, fallback: string): string {
  const cleaned = rawUrl?.trim().replace(/\/+$/, '');
  return cleaned || fallback;
}

export const API_BASE_URL = normalizeBaseUrl(
  process.env.NEXT_PUBLIC_API_URL,
  'http://localhost:4000'
);

export const AUTH_API_BASE_URL = normalizeBaseUrl(
  process.env.NEXT_PUBLIC_AUTH_API_URL,
  API_BASE_URL
);

function buildVersionedUrl(baseUrl: string, apiV1Path: string): string {
  const root = baseUrl.replace(/\/api\/v1$/i, '');
  const normalizedPath = apiV1Path.startsWith('/') ? apiV1Path : `/${apiV1Path}`;
  return `${root}/api/v1${normalizedPath}`;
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
  missing_fields?: string[];
  detected_header_row?: number | null;
  issues?: Array<{ path: string; message: string }>;
}

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly isNetworkError: boolean;
  public readonly payload?: ApiErrorResponse;

  constructor(
    message: string,
    status: number,
    payload?: ApiErrorResponse,
    options?: { code?: string; isNetworkError?: boolean }
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.payload = payload;
    this.isNetworkError = options?.isNetworkError ?? status === 0;
    this.code = options?.code ?? payload?.code ?? (status === 0 ? 'NETWORK_ERROR' : 'API_ERROR');
  }
}

function parseErrorPayload(raw: unknown, status: number): ApiErrorResponse {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const nestedError =
      obj.error && typeof obj.error === 'object'
        ? (obj.error as Record<string, unknown>)
        : undefined;

    const code =
      (typeof obj.code === 'string' && obj.code) ||
      (typeof nestedError?.code === 'string' && nestedError.code) ||
      undefined;
    const message =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof nestedError?.message === 'string' && nestedError.message) ||
      `Request failed with HTTP ${status}.`;
    const issues = Array.isArray(nestedError?.issues)
      ? (nestedError.issues as Array<{ path: string; message: string }>)
      : undefined;

    return {
      success: false,
      code,
      message,
      file_id: typeof obj.file_id === 'string' ? obj.file_id : undefined,
      filename: typeof obj.filename === 'string' ? obj.filename : undefined,
      file_type:
        obj.file_type === 'excel' || obj.file_type === 'pdf' ? obj.file_type : undefined,
      available_columns: Array.isArray(obj.available_columns)
        ? (obj.available_columns as string[])
        : undefined,
      mapping_suggestions:
        obj.mapping_suggestions && typeof obj.mapping_suggestions === 'object'
          ? (obj.mapping_suggestions as MappingSuggestions)
          : undefined,
      missing_fields: Array.isArray(obj.missing_fields)
        ? (obj.missing_fields as string[])
        : undefined,
      detected_header_row:
        typeof obj.detected_header_row === 'number' || obj.detected_header_row === null
          ? obj.detected_header_row
          : undefined,
      issues,
    };
  }

  return {
    success: false,
    message: `Request failed with HTTP ${status}.`,
  };
}

export function formatUploadErrorMessage(err: unknown): string {
  if (!(err instanceof ApiRequestError)) {
    return 'An unexpected error occurred while processing the request.';
  }

  if (err.isNetworkError || err.status === 0) {
    return `Network error: unable to connect to ${API_BASE_URL}. Confirm the backend server is running and reachable.`;
  }

  switch (err.code) {
    case 'NO_FILE':
      return 'No file was provided. Select a valid .xlsx, .xls, or .pdf catalog file.';
    case 'EMPTY_FILE':
      return err.message || 'The uploaded file is empty or contains no extractable product rows (scanned PDFs without text are not supported).';
    case 'UNSUPPORTED_FILE_TYPE':
    case 'INVALID_MIME_TYPE':
      return err.message || 'Unsupported file type. Only .xlsx, .xls, and .pdf files are accepted.';
    case 'INVALID_FILE_CONTENT':
    case 'MALFORMED_FILE':
      return err.message || 'Invalid or corrupted file content for the selected extension.';
    case 'FILE_TOO_LARGE':
      return 'The uploaded file exceeds the 10 MB maximum upload limit.';
    case 'MISSING_REQUIRED_COLUMNS': {
      const missingList = err.payload?.missing_fields?.length
        ? ` (${err.payload.missing_fields.join(', ')})`
        : '';
      return `Missing required columns${missingList}. Map Part Number and Product Name below to parse this Excel sheet.`;
    }
    case 'UPLOAD_NOT_FOUND':
      return 'Upload session not found or cleared (active file IDs are kept in memory and cleared on backend restart or after 1 hour). Please re-upload the file.';
    default:
      return err.message || `Request failed with HTTP ${err.status}.`;
  }
}

function handleUnauthorizedResponse(redirectOn401: boolean): void {
  if (!redirectOn401) return;
  clearAuthSession();
  redirectToLogin('expired');
}

function getAuthHeaders(includeAuth: boolean): Record<string, string> {
  if (!includeAuth) return {};
  const token = getStoredAccessToken();
  if (!token) return {};
  if (isTokenExpired(token)) {
    clearAuthSession();
    redirectToLogin('expired');
    return {};
  }
  return { Authorization: `Bearer ${token}` };
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  includeAuth?: boolean;
  redirectOn401?: boolean;
  networkTargetLabel?: string;
}

export async function apiFetchJson<T>(
  url: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    headers = {},
    includeAuth = true,
    redirectOn401 = true,
    networkTargetLabel = url,
  } = options;

  const requestHeaders: Record<string, string> = {
    ...getAuthHeaders(includeAuth),
    ...headers,
  };

  let serializedBody: string | undefined;
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: requestHeaders,
      body: serializedBody,
    });
  } catch {
    throw new ApiRequestError(
      `Network error while connecting to ${networkTargetLabel}. Is the backend server running?`,
      0,
      {
        success: false,
        code: 'NETWORK_ERROR',
        message: `Network error while connecting to ${networkTargetLabel}.`,
      },
      { code: 'NETWORK_ERROR', isNetworkError: true }
    );
  }

  const rawBody = await res.json().catch(() => null);

  if (!res.ok) {
    if (res.status === 401) {
      handleUnauthorizedResponse(redirectOn401);
    }
    const errPayload = parseErrorPayload(rawBody, res.status);
    throw new ApiRequestError(errPayload.message, res.status, errPayload);
  }

  return rawBody as T;
}

export async function loginWithPassword(credentials: LoginRequest): Promise<LoginResponse> {
  return apiFetchJson<LoginResponse>(buildVersionedUrl(AUTH_API_BASE_URL, '/auth/login'), {
    method: 'POST',
    body: credentials,
    includeAuth: false,
    redirectOn401: false,
    networkTargetLabel: `${AUTH_API_BASE_URL} (/api/v1/auth/login)`,
  });
}

export async function fetchCurrentUser(): Promise<MeResponse> {
  return apiFetchJson<MeResponse>(buildVersionedUrl(AUTH_API_BASE_URL, '/auth/me'), {
    method: 'GET',
    includeAuth: true,
    redirectOn401: true,
    networkTargetLabel: `${AUTH_API_BASE_URL} (/api/v1/auth/me)`,
  });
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

    const authHeaders = getAuthHeaders(true);
    for (const [key, val] of Object.entries(authHeaders)) {
      xhr.setRequestHeader(key, val);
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
        if (xhr.status === 401) {
          handleUnauthorizedResponse(true);
        }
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
        if (xhr.status === 401) {
          handleUnauthorizedResponse(true);
        }
        const errPayload = parseErrorPayload(parsed, xhr.status);
        reject(new ApiRequestError(errPayload.message, xhr.status, errPayload));
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiRequestError(
          `Network error while connecting to ${API_BASE_URL}/upload. Is the backend server running?`,
          0,
          {
            success: false,
            code: 'NETWORK_ERROR',
            message: `Network error while connecting to ${API_BASE_URL}/upload.`,
          },
          { code: 'NETWORK_ERROR', isNetworkError: true }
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
  return apiFetchJson<UploadResponse>(
    `${API_BASE_URL}/upload/${encodeURIComponent(params.fileId)}/remap`,
    {
      method: 'POST',
      body: { column_mapping: params.columnMapping },
      includeAuth: true,
      redirectOn401: true,
      networkTargetLabel: `${API_BASE_URL}/upload/:fileId/remap`,
    }
  );
}

export async function clearUploadedFile(fileId: string): Promise<DeleteUploadResponse> {
  return apiFetchJson<DeleteUploadResponse>(
    `${API_BASE_URL}/upload/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      includeAuth: true,
      redirectOn401: true,
      networkTargetLabel: `${API_BASE_URL}/upload/:fileId`,
    }
  );
}

export async function createBatch(
  payload: CreateBatchRequest,
  idempotencyKey?: string
): Promise<BatchResponse> {
  return apiFetchJson<BatchResponse>(buildVersionedUrl(AUTH_API_BASE_URL, '/batches'), {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    includeAuth: true,
    redirectOn401: true,
    networkTargetLabel: `${AUTH_API_BASE_URL} (/api/v1/batches)`,
  });
}

export async function getBatchById(batchId: string): Promise<BatchResponse> {
  return apiFetchJson<BatchResponse>(
    buildVersionedUrl(AUTH_API_BASE_URL, `/batches/${encodeURIComponent(batchId)}`),
    {
      method: 'GET',
      includeAuth: true,
      redirectOn401: true,
      networkTargetLabel: `${AUTH_API_BASE_URL} (/api/v1/batches/:id)`,
    }
  );
}
