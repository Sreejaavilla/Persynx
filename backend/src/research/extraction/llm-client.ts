import OpenAI from 'openai';
import {
  DEFAULT_LLM_BASE_DELAY_MS,
  DEFAULT_LLM_MAX_DELAY_MS,
  DEFAULT_LLM_MAX_RETRIES,
  LlmError,
  executeWithLlmRetry,
  type RetryOptions,
} from './llm-retry.js';

export const DEFAULT_LLM_TIMEOUT_MS = 30_000;

export {
  DEFAULT_LLM_BASE_DELAY_MS,
  DEFAULT_LLM_MAX_DELAY_MS,
  DEFAULT_LLM_MAX_RETRIES,
  LlmError,
};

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

export interface ChatJsonOptions extends RetryOptions {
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
    throw new LlmError(
      'LLM_CONFIGURATION_ERROR',
      'Missing LLM_MODEL environment configuration.',
      { transient: false, attempts: 1 }
    );
  }

  const baseURL = options?.baseURL?.trim() || process.env.LLM_BASE_URL?.trim() || undefined;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const jsonMode = resolveJsonMode(options?.jsonMode);

  let client = options?.client;
  if (!client) {
    const apiKey = options?.apiKey?.trim() || process.env.LLM_API_KEY?.trim();
    if (!apiKey) {
      throw new LlmError(
        'LLM_CONFIGURATION_ERROR',
        'Missing LLM_API_KEY environment configuration.',
        { transient: false, attempts: 1 }
      );
    }

    const factory =
      options?.clientFactory ??
      ((cfg: { apiKey: string; baseURL?: string; timeout: number }) =>
        new OpenAI({
          apiKey: cfg.apiKey,
          ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}),
          timeout: cfg.timeout,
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
 * with bounded retries on transient errors and returns text + responding model.
 */
export async function chatJson(
  input: ChatJsonInput,
  options?: ChatJsonOptions
): Promise<ChatJsonResult> {
  const { model, jsonMode, client } = resolveConfig(options);

  return executeWithLlmRetry(
    async () => {
      const completion = await client.chat.completions.create({
        model,
        temperature: 0,
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: input.user },
        ],
        ...(jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
      });

      const text = completion.choices?.[0]?.message?.content?.trim();
      if (!text) {
        throw new LlmError(
          'LLM_UNAVAILABLE',
          'LLM returned an empty completion message.',
          { transient: false, attempts: 1 }
        );
      }

      return {
        text,
        model: completion.model?.trim() || model,
      };
    },
    {
      maxRetries: options?.maxRetries,
      baseDelayMs: options?.baseDelayMs,
      maxDelayMs: options?.maxDelayMs,
      sleep: options?.sleep,
      onRetry: options?.onRetry,
    }
  );
}
