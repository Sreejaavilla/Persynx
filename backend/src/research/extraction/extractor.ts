import { ProductSpecsSchema, type ProductSpecs } from '@persynx/types';
import {
  chatJson,
  type ChatJsonInput,
  type ChatJsonOptions,
  type ChatJsonResult,
} from './llm-client.js';
import {
  LlmError,
  executeWithLlmRetry,
  type RetryOptions,
} from './llm-retry.js';
import {
  EVIDENCE_VERIFIED_FIELDS,
  verifyEvidence,
  type EvidenceVerificationResult,
  type EvidenceVerifiedField,
} from './evidence.js';
import { trimForPrompt, type TrimmablePage } from './page-trimmer.js';
import { buildExtractionPrompt, PROMPT_VERSION } from './prompts.js';

export {
  EVIDENCE_VERIFIED_FIELDS,
  verifyEvidence,
  type EvidenceVerificationResult,
  type EvidenceVerifiedField,
};

export type ExtractionErrorCode =
  | 'EXTRACTION_INVALID_INPUT'
  | 'EXTRACTION_INVALID_JSON'
  | 'EXTRACTION_SCHEMA_FAILED'
  | 'EXTRACTION_CONFIGURATION_ERROR'
  | 'EXTRACTION_PERMANENT_ERROR'
  | 'LLM_UNAVAILABLE';

export interface ExtractionInput {
  partNumber: string;
  manufacturer?: string | null;
  productName?: string | null;
  size?: string | null;
  page: TrimmablePage;
}

export interface ExtractionResult {
  specs: ProductSpecs;
  model: string;
  promptVersion: string;
  rawJson: unknown;
  retried: boolean;
  warnings?: string[];
}

export interface Extractor {
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}

export interface ExtractorDeps extends RetryOptions {
  chatJson?: (input: ChatJsonInput) => Promise<ChatJsonResult>;
  chatOptions?: Omit<ChatJsonOptions, keyof RetryOptions>;
  maxChars?: number;
  verifyEvidence?: boolean;
}

export class ExtractionError extends Error {
  public readonly code: ExtractionErrorCode;
  public readonly transient: boolean;
  public readonly attempts?: number;
  public readonly rawText?: string;
  public readonly rawJson?: unknown;

  constructor(
    code: ExtractionErrorCode,
    message: string,
    details?: {
      transient?: boolean;
      attempts?: number;
      rawText?: string;
      rawJson?: unknown;
      cause?: unknown;
    }
  ) {
    super(message, { cause: details?.cause });
    this.name = 'ExtractionError';
    this.code = code;
    this.transient = details?.transient ?? false;
    this.attempts = details?.attempts;
    this.rawText = details?.rawText;
    this.rawJson = details?.rawJson;
  }
}

function formatZodIssues(
  issues: Array<{ path: PropertyKey[]; message: string }>
): string {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'root';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

function mapLlmFailureToExtractionError(error: unknown): ExtractionError {
  if (error instanceof ExtractionError) {
    return error;
  }

  if (error instanceof LlmError) {
    const code: ExtractionErrorCode =
      error.code === 'LLM_CONFIGURATION_ERROR'
        ? 'EXTRACTION_CONFIGURATION_ERROR'
        : error.code === 'LLM_AUTH_ERROR' || error.code === 'LLM_BAD_REQUEST'
          ? 'EXTRACTION_PERMANENT_ERROR'
          : 'LLM_UNAVAILABLE';

    return new ExtractionError(code, `Extraction failed: ${error.message}`, {
      transient: error.transient,
      attempts: error.attempts,
      cause: error,
    });
  }

  const msg = error instanceof Error ? error.message : String(error);
  return new ExtractionError('LLM_UNAVAILABLE', `Extraction failed: ${msg}`, {
    transient: false,
    cause: error,
  });
}

/**
 * Extracts and strictly validates ProductSpecs from a scraped page.
 * Retries transient LLM API failures with bounded exponential backoff, while
 * failing immediately on permanent API errors, invalid JSON, and schema failures.
 */
export async function extractSpecs(
  input: ExtractionInput,
  deps: ExtractorDeps = {}
): Promise<ExtractionResult> {
  const partNumber = input.partNumber.trim();
  if (!partNumber) {
    throw new ExtractionError(
      'EXTRACTION_INVALID_INPUT',
      'Requested partNumber is required for extraction.'
    );
  }

  const pageText = trimForPrompt(input.page, {
    partNumber,
    ...(deps.maxChars !== undefined ? { maxChars: deps.maxChars } : {}),
  });

  const { promptVersion, system, user } = buildExtractionPrompt({
    partNumber,
    manufacturer: input.manufacturer,
    productName: input.productName,
    size: input.size,
    pageText,
  });

  const runSingleChatCall =
    deps.chatJson ??
    ((prompt: ChatJsonInput) =>
      chatJson(prompt, {
        ...deps.chatOptions,
        // Disable inner retry so extractor controls one bounded retry loop cleanly.
        maxRetries: 0,
      }));

  let llmResponse: ChatJsonResult;
  try {
    llmResponse = await executeWithLlmRetry(
      () => runSingleChatCall({ system, user }),
      {
        maxRetries: deps.maxRetries,
        baseDelayMs: deps.baseDelayMs,
        maxDelayMs: deps.maxDelayMs,
        sleep: deps.sleep,
        onRetry: deps.onRetry,
      }
    );
  } catch (error) {
    throw mapLlmFailureToExtractionError(error);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(llmResponse.text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ExtractionError(
      'EXTRACTION_INVALID_JSON',
      `LLM response was not valid JSON (${PROMPT_VERSION}): ${reason}`,
      { rawText: llmResponse.text, cause: error }
    );
  }

  const validated = ProductSpecsSchema.safeParse(rawJson);
  if (!validated.success) {
    const details = formatZodIssues(validated.error.issues);
    throw new ExtractionError(
      'EXTRACTION_SCHEMA_FAILED',
      `LLM JSON failed ProductSpecsSchema validation (${PROMPT_VERSION}): ${details}`,
      { rawText: llmResponse.text, rawJson }
    );
  }

  const shouldVerifyEvidence = deps.verifyEvidence !== false;
  const verification = shouldVerifyEvidence
    ? verifyEvidence(validated.data, pageText)
    : { specs: validated.data, warnings: [] };

  return {
    specs: verification.specs,
    model: llmResponse.model,
    promptVersion,
    rawJson,
    retried: false,
    warnings: verification.warnings,
  };
}

export function createExtractor(deps: ExtractorDeps = {}): Extractor {
  return {
    extract: (input) => extractSpecs(input, deps),
  };
}
