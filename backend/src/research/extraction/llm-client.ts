import OpenAI from 'openai';

export const DEFAULT_LLM_TIMEOUT_MS = 30_000;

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
    throw new Error('Missing LLM_MODEL environment configuration.');
  }

  const baseURL = options?.baseURL?.trim() || process.env.LLM_BASE_URL?.trim() || undefined;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const jsonMode = resolveJsonMode(options?.jsonMode);

  let client = options?.client;
  if (!client) {
    const apiKey = options?.apiKey?.trim() || process.env.LLM_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('Missing LLM_API_KEY environment configuration.');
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
    throw new Error('LLM returned an empty completion message.');
  }

  return {
    text,
    model: completion.model?.trim() || model,
  };
}
