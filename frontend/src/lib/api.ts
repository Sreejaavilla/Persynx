import type {
  ManualColumnMapping,
  MappingSuggestions,
  ParsedItem,
  UploadResponse,
} from './types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:5000';

export interface ApiErrorResponse {
  success?: false;
  code?: string;
  message?: string;
  error?: {
    code?: string;
    message?: string;
    issues?: Array<{ path?: string; message?: string }>;
  };
  file_id?: string;
  filename?: string;
  file_type?: 'excel' | 'pdf';
  available_columns?: string[];
  mapping_suggestions?: MappingSuggestions;
  detected_header_row?: number | null;
}

export type BatchMatchClassification = 'EXACT' | 'FUZZY' | 'NONE';

export interface BatchItemResponse {
  id?: string;
  partNumber: string;
  productName: string;
  manufacturer: string | null;
  sourceRow: number | null;
  status: string;
  duplicateFlag: boolean;
  matchScore: number | null;
  matchClassification: BatchMatchClassification;
}

export interface BatchRecord {
  id: string;
  filename: string;
  status: string;
  createdAt: string;
  itemCount: number;
  items: BatchItemResponse[];
}

export interface BatchApiResponse {
  success: true;
  batch: BatchRecord;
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

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(
  handler: (() => void) | null
): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

function handleUnauthorized(): void {
  unauthorizedHandler?.();
}

function getErrorMessage(
  payload: ApiErrorResponse,
  fallback: string
): string {
  return payload?.message || payload?.error?.message || fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isBatchApiResponse(value: unknown): value is BatchApiResponse {
  if (!isRecord(value) || value.success !== true || !isRecord(value.batch)) {
    return false;
  }

  const batch = value.batch;
  return (
    typeof batch.id === 'string' &&
    typeof batch.filename === 'string' &&
    typeof batch.status === 'string' &&
    typeof batch.createdAt === 'string' &&
    typeof batch.itemCount === 'number' &&
    Array.isArray(batch.items) &&
    batch.items.every(
      (item) =>
        isRecord(item) &&
        typeof item.partNumber === 'string' &&
        typeof item.productName === 'string' &&
        (typeof item.manufacturer === 'string' || item.manufacturer === null) &&
        (typeof item.sourceRow === 'number' || item.sourceRow === null) &&
        typeof item.status === 'string' &&
        typeof item.duplicateFlag === 'boolean' &&
        (typeof item.matchScore === 'number' || item.matchScore === null) &&
        (item.matchClassification === 'EXACT' ||
          item.matchClassification === 'FUZZY' ||
          item.matchClassification === 'NONE')
    )
  );
}

function getBatchErrorMessage(
  payload: ApiErrorResponse,
  fallback: string
): string {
  const message = getErrorMessage(payload, fallback);
  const issues = payload.error?.issues
    ?.map((issue) => issue.message)
    .filter((issue): issue is string => Boolean(issue));
  return issues?.length ? `${message}: ${issues.join(' ')}` : message;
}

async function requestBatch(
  path: string,
  method: 'GET' | 'POST',
  accessToken: string,
  body?: unknown,
  idempotencyKey?: string
): Promise<BatchApiResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/batches${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(idempotencyKey === undefined
          ? {}
          : { 'Idempotency-Key': idempotencyKey }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiRequestError(
      `Network error while ${method === 'POST' ? 'creating' : 'loading'} the batch.`,
      0
    );
  }

  if (response.status === 401) {
    handleUnauthorized();
    throw new ApiRequestError(
      'Your session has expired. Please sign in again.',
      response.status
    );
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = isRecord(data) ? (data as ApiErrorResponse) : {};
    throw new ApiRequestError(
      getBatchErrorMessage(
        payload,
        `Batch ${method === 'POST' ? 'creation' : 'retrieval'} failed (HTTP ${response.status}).`
      ),
      response.status,
      payload
    );
  }

  if (!isBatchApiResponse(data)) {
    throw new ApiRequestError(
      `Unexpected server response while ${method === 'POST' ? 'creating' : 'loading'} the batch.`,
      response.status
    );
  }

  return data;
}

export function createBatch(
  filename: string,
  items: readonly ParsedItem[],
  accessToken: string,
  idempotencyKey: string
): Promise<BatchApiResponse> {
  const requestItems = items.map((item) => ({
    part_number: item.part_number,
    product_name: item.product_name,
    ...(item.manufacturer === undefined ? {} : { manufacturer: item.manufacturer }),
    ...(item.size === undefined ? {} : { size: item.size }),
    ...(item.source_row === undefined ? {} : { source_row: item.source_row }),
  }));
  return requestBatch(
    '',
    'POST',
    accessToken,
    { filename, items: requestItems },
    idempotencyKey
  );
}

export function getBatch(
  batchId: string,
  accessToken: string
): Promise<BatchApiResponse> {
  return requestBatch(`/${encodeURIComponent(batchId)}`, 'GET', accessToken);
}

export function uploadDocumentWithProgress(params: {
  file: File;
  accessToken: string;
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
    xhr.setRequestHeader('Authorization', `Bearer ${params.accessToken}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && params.onProgress) {
        const pct = Math.min(95, Math.round((event.loaded / event.total) * 95));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (params.onProgress) params.onProgress(100);
      if (xhr.status === 401) {
        handleUnauthorized();
        reject(
          new ApiRequestError(
            'Your session has expired. Please sign in again.',
            xhr.status
          )
        );
        return;
      }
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
        const errPayload =
          parsed && typeof parsed === 'object'
            ? (parsed as ApiErrorResponse)
            : {};
        reject(
          new ApiRequestError(
            getErrorMessage(
              errPayload,
              `Upload failed with HTTP ${xhr.status}`
            ),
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
  accessToken: string;
}): Promise<UploadResponse> {
  const res = await fetch(`${API_BASE_URL}/upload/${encodeURIComponent(params.fileId)}/remap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.accessToken}`,
    },
    body: JSON.stringify({ column_mapping: params.columnMapping }),
  });

  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    handleUnauthorized();
    throw new ApiRequestError(
      'Your session has expired. Please sign in again.',
      res.status
    );
  }
  if (!res.ok) {
    const errPayload =
      data && typeof data === 'object' ? (data as ApiErrorResponse) : {};
    throw new ApiRequestError(
      getErrorMessage(
        errPayload,
        `Column remapping failed (HTTP ${res.status})`
      ),
      res.status,
      errPayload
    );
  }
  return data as UploadResponse;
}

export async function clearUploadedFile(
  fileId: string,
  accessToken: string
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/upload/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new ApiRequestError('Network error while deleting the uploaded file.', 0);
  }

  if (res.status === 401) {
    handleUnauthorized();
    throw new ApiRequestError(
      'Your session has expired. Please sign in again.',
      res.status
    );
  }
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => ({}));
    const payload =
      data && typeof data === 'object' ? (data as ApiErrorResponse) : {};
    throw new ApiRequestError(
      getErrorMessage(payload, `File deletion failed (HTTP ${res.status}).`),
      res.status,
      payload
    );
  }
}
