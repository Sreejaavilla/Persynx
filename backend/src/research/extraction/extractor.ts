import { ProductSpecsSchema, type ProductSpecs } from '@persynx/types';
import {
  EVIDENCE_VERIFIED_FIELDS,
  verifyEvidence,
  type EvidenceVerificationResult,
  type EvidenceVerifiedField,
} from './evidence.js';
import {
  chatJson,
  type ChatJsonInput,
  type ChatJsonOptions,
  type ChatJsonResult,
} from './llm-client.js';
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
  | 'EXTRACTION_SCHEMA_FAILED';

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
  attempts: 1 | 2;
  warnings?: string[];
}

export interface Extractor {
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}

export interface ExtractorDeps {
  chatJson?: (input: ChatJsonInput) => Promise<ChatJsonResult>;
  chatOptions?: ChatJsonOptions;
  maxChars?: number;
  verifyEvidence?: boolean;
}

export class ExtractionError extends Error {
  public readonly code: ExtractionErrorCode;
  public readonly attempts: number;
  public readonly rawText?: string;
  public readonly rawJson?: unknown;

  constructor(
    code: ExtractionErrorCode,
    message: string,
    details?: {
      attempts?: number;
      rawText?: string;
      rawJson?: unknown;
      cause?: unknown;
    }
  ) {
    super(message, { cause: details?.cause });
    this.name = 'ExtractionError';
    this.code = code;
    this.attempts = details?.attempts ?? 1;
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

function buildRetryUserPrompt(
  originalUserPrompt: string,
  failureDescription: string
): string {
  return [
    originalUserPrompt,
    '',
    'Previous response validation error:',
    failureDescription,
    'Return the corrected JSON object only.',
  ].join('\n');
}

interface ParsedAttemptSuccess {
  ok: true;
  specs: ProductSpecs;
  rawJson: unknown;
}

interface ParsedAttemptFailure {
  ok: false;
  code: 'EXTRACTION_INVALID_JSON' | 'EXTRACTION_SCHEMA_FAILED';
  failureSummary: string;
  message: string;
  rawText: string;
  rawJson?: unknown;
}

function parseAndValidateResponse(
  responseText: string
): ParsedAttemptSuccess | ParsedAttemptFailure {
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(responseText);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      code: 'EXTRACTION_INVALID_JSON',
      failureSummary: `Invalid JSON: ${reason}`,
      message: `LLM response was not valid JSON (${PROMPT_VERSION}): ${reason}`,
      rawText: responseText,
    };
  }

  const validated = ProductSpecsSchema.safeParse(rawJson);
  if (!validated.success) {
    const details = formatZodIssues(validated.error.issues);
    return {
      ok: false,
      code: 'EXTRACTION_SCHEMA_FAILED',
      failureSummary: `Schema validation failed: ${details}`,
      message: `LLM JSON failed ProductSpecsSchema validation (${PROMPT_VERSION}): ${details}`,
      rawText: responseText,
      rawJson,
    };
  }

  return {
    ok: true,
    specs: validated.data,
    rawJson,
  };
}

/**
 * Extracts and strictly validates ProductSpecs from a scraped page.
 * Performs at most one corrective retry when LLM output fails JSON parsing
 * or ProductSpecsSchema validation. Never retries invalid inputs or transport errors.
 */
export async function extractSpecs(
  input: ExtractionInput,
  deps: ExtractorDeps = {}
): Promise<ExtractionResult> {
  const partNumber = input.partNumber.trim();
  if (!partNumber) {
    throw new ExtractionError(
      'EXTRACTION_INVALID_INPUT',
      'Requested partNumber is required for extraction.',
      { attempts: 0 }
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

  const runChatJson =
    deps.chatJson ?? ((prompt: ChatJsonInput) => chatJson(prompt, deps.chatOptions));
  const shouldVerifyEvidence = deps.verifyEvidence !== false;

  const buildResult = (
    parsed: ParsedAttemptSuccess,
    response: ChatJsonResult,
    retried: boolean,
    attempts: 1 | 2
  ): ExtractionResult => {
    const verification = shouldVerifyEvidence
      ? verifyEvidence(parsed.specs, pageText)
      : { specs: parsed.specs, warnings: [] };

    return {
      specs: verification.specs,
      model: response.model,
      promptVersion,
      rawJson: parsed.rawJson,
      retried,
      attempts,
      warnings: verification.warnings,
    };
  };

  const firstResponse = await runChatJson({ system, user });
  const firstParsed = parseAndValidateResponse(firstResponse.text);
  if (firstParsed.ok) {
    return buildResult(firstParsed, firstResponse, false, 1);
  }

  const retryUserPrompt = buildRetryUserPrompt(user, firstParsed.failureSummary);
  const secondResponse = await runChatJson({ system, user: retryUserPrompt });
  const secondParsed = parseAndValidateResponse(secondResponse.text);
  if (secondParsed.ok) {
    return buildResult(secondParsed, secondResponse, true, 2);
  }

  throw new ExtractionError(
    secondParsed.code,
    `Extraction failed after 2 attempts. Attempt 1 (${firstParsed.code}): ${firstParsed.failureSummary}. Attempt 2 (${secondParsed.code}): ${secondParsed.failureSummary}.`,
    {
      attempts: 2,
      rawText: secondParsed.rawText,
      rawJson: secondParsed.rawJson,
    }
  );
}

export function createExtractor(deps: ExtractorDeps = {}): Extractor {
  return {
    extract: (input) => extractSpecs(input, deps),
  };
}
