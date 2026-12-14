export const DEFAULT_LLM_MAX_RETRIES = 2;
export const DEFAULT_LLM_BASE_DELAY_MS = 500;
export const DEFAULT_LLM_MAX_DELAY_MS = 10_000;
export const MAX_ALLOWED_LLM_RETRIES = 5;

export type LlmErrorCode =
  | 'LLM_CONFIGURATION_ERROR'
  | 'LLM_AUTH_ERROR'
  | 'LLM_BAD_REQUEST'
  | 'LLM_UNAVAILABLE';

export class LlmError extends Error {
  public readonly code: LlmErrorCode;
  public readonly transient: boolean;
  public readonly attempts: number;
  public readonly status?: number;

  constructor(
    code: LlmErrorCode,
    message: string,
    options: {
      transient: boolean;
      attempts: number;
      status?: number;
      cause?: unknown;
    }
  ) {
    super(message, { cause: options.cause });
    this.name = 'LlmError';
    this.code = code;
    this.transient = options.transient;
    this.attempts = options.attempts;
    this.status = options.status;
  }
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (info: {
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    error: unknown;
  }) => void;
}

const TRANSIENT_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);

const PERMANENT_ERROR_NAMES = new Set([
  'AuthenticationError',
  'PermissionDeniedError',
  'BadRequestError',
  'NotFoundError',
  'UnprocessableEntityError',
  'SyntaxError',
]);

const TRANSIENT_ERROR_NAMES = new Set([
  'APIConnectionTimeoutError',
  'APIConnectionError',
  'RateLimitError',
  'InternalServerError',
  'TimeoutError',
  'AbortError',
]);

const TRANSIENT_ERROR_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function extractHttpStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const candidate = (error as { status?: unknown; statusCode?: unknown }).status ??
    (error as { statusCode?: unknown }).statusCode;
  if (typeof candidate === 'number' && Number.isInteger(candidate)) {
    return candidate;
  }
  return undefined;
}

function extractErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const directCode = (error as { code?: unknown }).code;
  if (typeof directCode === 'string') {
    return directCode.toUpperCase();
  }
  const cause = (error as { cause?: unknown }).cause;
  if (typeof cause === 'object' && cause !== null) {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') {
      return causeCode.toUpperCase();
    }
  }
  return undefined;
}

function readHeaderValue(headers: unknown, targetName: string): string | null {
  if (!headers || typeof headers !== 'object') {
    return null;
  }
  const lowerTarget = targetName.toLowerCase();

  if (typeof (headers as { get?: unknown }).get === 'function') {
    const value = (headers as { get: (name: string) => string | null }).get(lowerTarget);
    return value ?? null;
  }

  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === lowerTarget) {
      if (typeof value === 'string') return value;
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
    }
  }
  return null;
}

/**
 * Parses a Retry-After header value (seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(error: unknown, nowMs = Date.now()): number | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const headers = (error as { headers?: unknown }).headers;
  const rawHeader = readHeaderValue(headers, 'retry-after');
  if (!rawHeader) {
    return null;
  }

  const trimmed = rawHeader.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number.parseFloat(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - nowMs);
  }
  return null;
}

/**
 * Determines whether an LLM error is transient (rate limit, timeout, 5xx, network hiccup).
 * Permanent config, auth (401/403), bad request (400/422), or empty-response errors return false.
 */
export function isTransientLlmError(error: unknown): boolean {
  if (error instanceof LlmError) {
    return error.transient;
  }

  const status = extractHttpStatus(error);
  if (status !== undefined) {
    if (TRANSIENT_STATUS_CODES.has(status)) {
      return true;
    }
    if (status >= 400 && status < 500) {
      return false;
    }
    if (status >= 500 && status < 600) {
      return true;
    }
  }

  if (error instanceof Error) {
    if (PERMANENT_ERROR_NAMES.has(error.name)) {
      return false;
    }
    if (/Missing LLM_(API_KEY|MODEL)/i.test(error.message)) {
      return false;
    }
    if (/empty completion message/i.test(error.message)) {
      return false;
    }
    if (TRANSIENT_ERROR_NAMES.has(error.name)) {
      return true;
    }
  }

  const code = extractErrorCode(error);
  if (code && TRANSIENT_ERROR_CODES.has(code)) {
    return true;
  }

  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof Error && TRANSIENT_ERROR_NAMES.has(cause.name)) {
      return true;
    }
    if (/\b(timed?\s*out|timeout|rate\s*limit|too many requests|econnreset|socket hang up|temporarily unavailable|service unavailable)\b/i.test(error.message)) {
      return true;
    }
  }

  return false;
}

export function clampMaxRetries(rawMaxRetries?: number): number {
  const candidate =
    rawMaxRetries ??
    (process.env.LLM_MAX_RETRIES !== undefined && process.env.LLM_MAX_RETRIES.trim() !== ''
      ? Number.parseInt(process.env.LLM_MAX_RETRIES.trim(), 10)
      : DEFAULT_LLM_MAX_RETRIES);

  if (!Number.isFinite(candidate) || Number.isNaN(candidate)) {
    return DEFAULT_LLM_MAX_RETRIES;
  }
  return Math.min(MAX_ALLOWED_LLM_RETRIES, Math.max(0, Math.floor(candidate)));
}

export function computeRetryDelayMs(
  failedAttempt: number,
  error: unknown,
  options: { baseDelayMs?: number; maxDelayMs?: number } = {}
): number {
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_LLM_BASE_DELAY_MS);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? DEFAULT_LLM_MAX_DELAY_MS);
  const exponentialDelay = Math.min(
    maxDelayMs,
    baseDelayMs * 2 ** Math.max(0, failedAttempt - 1)
  );
  const retryAfterMs = parseRetryAfterMs(error);
  if (retryAfterMs !== null) {
    return Math.min(maxDelayMs, Math.max(exponentialDelay, retryAfterMs));
  }
  return exponentialDelay;
}

export function normalizeFinalLlmError(error: unknown, attempts: number): LlmError {
  if (error instanceof LlmError) {
    return error;
  }

  const status = extractHttpStatus(error);
  const rawMessage = error instanceof Error ? error.message : String(error);

  if (error instanceof Error && /Missing LLM_(API_KEY|MODEL)/i.test(rawMessage)) {
    return new LlmError('LLM_CONFIGURATION_ERROR', rawMessage, {
      transient: false,
      attempts,
      cause: error,
    });
  }

  if (status === 401 || status === 403 || (error instanceof Error && (error.name === 'AuthenticationError' || error.name === 'PermissionDeniedError'))) {
    return new LlmError(
      'LLM_AUTH_ERROR',
      `LLM authentication/permission error${status ? ` (status ${status})` : ''}: ${rawMessage}`,
      { transient: false, attempts, status, cause: error }
    );
  }

  const transient = isTransientLlmError(error);
  if (!transient && ((status !== undefined && status >= 400 && status < 500) || (error instanceof Error && PERMANENT_ERROR_NAMES.has(error.name)))) {
    return new LlmError(
      'LLM_BAD_REQUEST',
      `LLM rejected request${status ? ` (status ${status})` : ''}: ${rawMessage}`,
      { transient: false, attempts, status, cause: error }
    );
  }

  return new LlmError(
    'LLM_UNAVAILABLE',
    `LLM request failed after ${attempts} attempt${attempts === 1 ? '' : 's'}${status ? ` (status ${status})` : ''}: ${rawMessage}`,
    { transient, attempts, status, cause: error }
  );
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes an async LLM operation with bounded retries and exponential backoff
 * exclusively for transient failures.
 */
export async function executeWithLlmRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = clampMaxRetries(options.maxRetries);
  const maxAttempts = maxRetries + 1;
  const sleepFn = options.sleep ?? defaultSleep;

  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      const transient = isTransientLlmError(error);
      if (!transient || attempt >= maxAttempts) {
        throw normalizeFinalLlmError(error, attempt);
      }

      const delayMs = computeRetryDelayMs(attempt, error, {
        baseDelayMs: options.baseDelayMs,
        maxDelayMs: options.maxDelayMs,
      });

      options.onRetry?.({
        attempt,
        maxAttempts,
        delayMs,
        error,
      });

      if (delayMs > 0) {
        await sleepFn(delayMs);
      }
    }
  }
}
