import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  InternalServerError,
  PermissionDeniedError,
  RateLimitError,
} from 'openai';

export const DEFAULT_LLM_TIMEOUT_MS = 30_000;

export type LlmErrorCode =
  | 'LLM_CONFIGURATION'
  | 'LLM_AUTHENTICATION'
  | 'LLM_BAD_REQUEST'
  | 'LLM_TRANSIENT'
  | 'LLM_EMPTY_RESPONSE'
  | 'LLM_UNKNOWN';

export class LlmError extends Error {
  public readonly code: LlmErrorCode;
  public readonly transient: boolean;
  public readonly status?: number;
  /** Suggested retry delay in seconds parsed from a Retry-After header, when provided. */
  public readonly retryAfter?: number;

  constructor(
    code: LlmErrorCode,
    message: string,
    details?: {
      transient?: boolean;
      status?: number;
      retryAfter?: number;
      cause?: unknown;
    }
  ) {
    super(message, details?.cause !== undefined ? { cause: details.cause } : undefined);
    this.name = 'LlmError';
    this.code = code;
    this.transient = details?.transient ?? code === 'LLM_TRANSIENT';
    if (details?.status !== undefined) {
      this.status = details.status;
    }
    if (details?.retryAfter !== undefined) {
      this.retryAfter = details.retryAfter;
    }
  }
}

const TRANSIENT_NETWORK_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_ABORTED',
  'ERR_SOCKET_TIMEOUT',
]);

const TRANSIENT_ERROR_NAMES = new Set([
  'APIConnectionError',
  'APIConnectionTimeoutError',
  'TimeoutError',
]);

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error.trim()) {
    return error;
  }
  return fallback;
}

function readHttpStatus(error: unknown): number | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current && typeof current === 'object'; depth += 1) {
    const record = current as Record<string, unknown>;
    if (typeof record.status === 'number' && Number.isInteger(record.status)) {
      return record.status;
    }
    if (typeof record.statusCode === 'number' && Number.isInteger(record.statusCode)) {
      return record.statusCode;
    }
    if (record.response && typeof record.response === 'object') {
      const respStatus = (record.response as Record<string, unknown>).status;
      if (typeof respStatus === 'number' && Number.isInteger(respStatus)) {
        return respStatus;
      }
    }
    current = record.cause;
  }
  return undefined;
}

function hasTransientConnectionSignal(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current && typeof current === 'object'; depth += 1) {
    const record = current as Record<string, unknown>;
    if (typeof record.code === 'string' && TRANSIENT_NETWORK_CODES.has(record.code)) {
      return true;
    }
    if (typeof record.name === 'string' && TRANSIENT_ERROR_NAMES.has(record.name)) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function readHeaderFromSource(headers: unknown, targetName: string): string | undefined {
  if (!headers || typeof headers !== 'object') {
    return undefined;
  }
  if ('get' in headers && typeof (headers as { get: unknown }).get === 'function') {
    const value = (headers as { get(name: string): string | null }).get(targetName);
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }
  const targetLower = targetName.toLowerCase();
  for (const [key, rawValue] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() !== targetLower) {
      continue;
    }
    const candidate = Array.isArray(rawValue) ? rawValue[0] : rawValue;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return undefined;
}

function parseRetryAfterSeconds(rawValue: string, nowMs = Date.now()): number | undefined {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isNaN(targetMs)) {
    return undefined;
  }
  const deltaMs = targetMs - nowMs;
  if (deltaMs <= 0) {
    return 0;
  }
  return Math.ceil(deltaMs / 1000);
}

function extractRetryAfterSeconds(error: unknown): number | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current && typeof current === 'object'; depth += 1) {
    const record = current as Record<string, unknown>;
    const headerValue =
      readHeaderFromSource(record.headers, 'retry-after') ??
      (record.response && typeof record.response === 'object'
        ? readHeaderFromSource((record.response as Record<string, unknown>).headers, 'retry-after')
        : undefined);
    if (headerValue !== undefined) {
      return parseRetryAfterSeconds(headerValue);
    }
    current = record.cause;
  }
  return undefined;
}

function classifyHttpStatus(status: number, error: unknown): LlmError {
  const message = extractErrorMessage(error, `LLM request failed with HTTP status ${status}.`);

  if (status === 401 || status === 403) {
    return new LlmError('LLM_AUTHENTICATION', message, {
      transient: false,
      status,
      cause: error,
    });
  }

  if (status === 408 || status === 429 || (status >= 500 && status <= 599)) {
    const retryAfter = extractRetryAfterSeconds(error);
    return new LlmError('LLM_TRANSIENT', message, {
      transient: true,
      status,
      ...(retryAfter !== undefined ? { retryAfter } : {}),
      cause: error,
    });
  }

  if (status >= 400 && status <= 499) {
    return new LlmError('LLM_BAD_REQUEST', message, {
      transient: false,
      status,
      cause: error,
    });
  }

  return new LlmError('LLM_UNKNOWN', message, {
    transient: false,
    status,
    cause: error,
  });
}

/**
 * Classifies SDK, HTTP, and transport failures into a typed LlmError
 * without fragile message-string matching.
 */
export function classifyLlmError(error: unknown): LlmError {
  if (error instanceof LlmError) {
    return error;
  }

  if (error instanceof APIConnectionTimeoutError || error instanceof APIConnectionError) {
    return new LlmError(
      'LLM_TRANSIENT',
      extractErrorMessage(error, 'LLM connection error.'),
      { transient: true, cause: error }
    );
  }

  if (error instanceof APIUserAbortError) {
    return new LlmError(
      'LLM_UNKNOWN',
      extractErrorMessage(error, 'LLM request was aborted.'),
      { transient: false, cause: error }
    );
  }

  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return new LlmError(
      'LLM_AUTHENTICATION',
      extractErrorMessage(error, 'LLM authentication error.'),
      {
        transient: false,
        ...(typeof error.status === 'number' ? { status: error.status } : {}),
        cause: error,
      }
    );
  }

  if (error instanceof RateLimitError || error instanceof InternalServerError) {
    const retryAfter = extractRetryAfterSeconds(error);
    return new LlmError(
      'LLM_TRANSIENT',
      extractErrorMessage(error, 'LLM transient service error.'),
      {
        transient: true,
        ...(typeof error.status === 'number' ? { status: error.status } : {}),
        ...(retryAfter !== undefined ? { retryAfter } : {}),
        cause: error,
      }
    );
  }

  if (error instanceof APIError && typeof error.status === 'number') {
    return classifyHttpStatus(error.status, error);
  }

  const status = readHttpStatus(error);
  if (status !== undefined) {
    return classifyHttpStatus(status, error);
  }

  if (hasTransientConnectionSignal(error)) {
    return new LlmError(
      'LLM_TRANSIENT',
      extractErrorMessage(error, 'LLM connection or timeout error.'),
      { transient: true, cause: error }
    );
  }

  return new LlmError(
    'LLM_UNKNOWN',
    extractErrorMessage(error, 'LLM request failed.'),
    { transient: false, cause: error }
  );
}

export interface ChatJsonInput {
  system: string;
  user: string;
}

export interface ChatJsonResult {
  text: string;
  model: string;
}

export interface ChatCompletionsClient {
  chat: {
    completions: {
      create(params: {
        model: string;
        temperature?: number;
        messages: Array<{ role: 'system' | 'user'; content: string }>;
        response_format?: { type: 'json_object' };
      }): Promise<{
        model?: string | null;
        choices?: Array<{
          message?: {
            content?: string | null;
          } | null;
        }>;
      }>;
    };
  };
}

export interface ChatJsonOptions {
  apiKey?: string;
  baseURL?: string;
  model?: string;
  timeoutMs?: number;
  jsonMode?: boolean;
  client?: ChatCompletionsClient;
  clientFactory?: (config: {
    apiKey: string;
    baseURL?: string;
    timeout: number;
  }) => ChatCompletionsClient;
}

function resolveJsonMode(explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  const envValue = process.env.LLM_JSON_MODE?.trim().toLowerCase();
  if (envValue === 'false' || envValue === '0' || envValue === 'no') {
    return false;
  }
  return true;
}

function resolveConfig(options?: ChatJsonOptions) {
  const model = options?.model?.trim() || process.env.LLM_MODEL?.trim();
  if (!model) {
    throw new LlmError('LLM_CONFIGURATION', 'Missing LLM_MODEL environment configuration.', {
      transient: false,
    });
  }

  const baseURL = options?.baseURL?.trim() || process.env.LLM_BASE_URL?.trim() || undefined;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const jsonMode = resolveJsonMode(options?.jsonMode);

  let client = options?.client;
  if (!client) {
    const apiKey = options?.apiKey?.trim() || process.env.LLM_API_KEY?.trim();
    if (!apiKey) {
      throw new LlmError('LLM_CONFIGURATION', 'Missing LLM_API_KEY environment configuration.', {
        transient: false,
      });
    }

    const factory =
      options?.clientFactory ??
      ((cfg: { apiKey: string; baseURL?: string; timeout: number }) =>
        new OpenAI({
          apiKey: cfg.apiKey,
          ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}),
          timeout: cfg.timeout,
          maxRetries: 0,
        }));

    client = factory({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      timeout: timeoutMs,
    });
  }

  return { model, jsonMode, client };
}

/**
 * Sends a single system/user prompt pair to an OpenAI-compatible chat endpoint
 * and returns the raw text content and responding model name.
 */
export async function chatJson(
  input: ChatJsonInput,
  options?: ChatJsonOptions
): Promise<ChatJsonResult> {
  const { model, jsonMode, client } = resolveConfig(options);

  let completion: Awaited<ReturnType<ChatCompletionsClient['chat']['completions']['create']>>;
  try {
    completion = await client.chat.completions.create({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: input.system },
        { role: 'user', content: input.user },
      ],
      ...(jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
    });
  } catch (error) {
    throw classifyLlmError(error);
  }

  const text = completion.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new LlmError('LLM_EMPTY_RESPONSE', 'LLM returned an empty completion message.', {
      transient: false,
    });
  }

  return {
    text,
    model: completion.model?.trim() || model,
  };
}
