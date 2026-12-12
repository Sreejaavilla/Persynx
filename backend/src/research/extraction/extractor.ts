import { ProductSpecsSchema, type ProductSpecs } from '@persynx/types';
import {
  chatJson,
  type ChatJsonInput,
  type ChatJsonResult,
} from './llm-client.js';
import { trimForPrompt, type TrimmablePage } from './page-trimmer.js';
import { buildExtractionPrompt, PROMPT_VERSION } from './prompts.js';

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
}

export interface Extractor {
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}

export interface ExtractorDeps {
  chatJson?: (input: ChatJsonInput) => Promise<ChatJsonResult>;
  maxChars?: number;
}

export class ExtractionError extends Error {
  public readonly code: ExtractionErrorCode;
  public readonly rawText?: string;
  public readonly rawJson?: unknown;

  constructor(
    code: ExtractionErrorCode,
    message: string,
    details?: { rawText?: string; rawJson?: unknown }
  ) {
    super(message);
    this.name = 'ExtractionError';
    this.code = code;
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

/**
 * Extracts and strictly validates ProductSpecs from a scraped page without retries (v1).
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

  const runChatJson = deps.chatJson ?? ((prompt: ChatJsonInput) => chatJson(prompt));
  const llmResponse = await runChatJson({ system, user });

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(llmResponse.text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ExtractionError(
      'EXTRACTION_INVALID_JSON',
      `LLM response was not valid JSON (${PROMPT_VERSION}): ${reason}`,
      { rawText: llmResponse.text }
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

  return {
    specs: validated.data,
    model: llmResponse.model,
    promptVersion,
    rawJson,
    retried: false,
  };
}

export function createExtractor(deps: ExtractorDeps = {}): Extractor {
  return {
    extract: (input) => extractSpecs(input, deps),
  };
}
