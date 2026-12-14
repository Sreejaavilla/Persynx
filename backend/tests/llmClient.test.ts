import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chatJson,
  DEFAULT_LLM_TIMEOUT_MS,
  LlmError,
  type ChatCompletionsClient,
} from '../src/research/extraction/llm-client.js';

describe('llm-client', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('uses baseURL, 30s default timeout, and json_object mode when configured', async () => {
    process.env.LLM_API_KEY = 'test-key-not-secret';
    process.env.LLM_BASE_URL = 'https://example-llm.invalid/v1/';
    process.env.LLM_MODEL = 'test-model';
    delete process.env.LLM_JSON_MODE;

    const createMock = vi.fn().mockResolvedValue({
      model: 'test-model-resolved',
      choices: [{ message: { content: '  {"ok":true}  ' } }],
    });

    const factorySpy = vi.fn(
      (_cfg: { apiKey: string; baseURL?: string; timeout: number }): ChatCompletionsClient => ({
        chat: {
          completions: {
            create: createMock,
          },
        },
      })
    );

    const res = await chatJson(
      { system: 'JSON only', user: 'Return {"ok":true}' },
      { clientFactory: factorySpy }
    );

    expect(factorySpy).toHaveBeenCalledWith({
      apiKey: 'test-key-not-secret',
      baseURL: 'https://example-llm.invalid/v1/',
      timeout: DEFAULT_LLM_TIMEOUT_MS,
    });
    expect(DEFAULT_LLM_TIMEOUT_MS).toBe(30_000);
    expect(createMock).toHaveBeenCalledWith({
      model: 'test-model',
      temperature: 0,
      messages: [
        { role: 'system', content: 'JSON only' },
        { role: 'user', content: 'Return {"ok":true}' },
      ],
      response_format: { type: 'json_object' },
    });
    expect(res).toEqual({
      text: '{"ok":true}',
      model: 'test-model-resolved',
    });
  });

  it('omits response_format when LLM_JSON_MODE is false', async () => {
    process.env.LLM_API_KEY = 'test-key-not-secret';
    process.env.LLM_MODEL = 'plain-model';
    process.env.LLM_JSON_MODE = 'false';

    const createMock = vi.fn().mockResolvedValue({
      choices: [{ message: { content: '{"ok":true}' } }],
    });

    const res = await chatJson(
      { system: 'Return JSON', user: '{"ok":true}' },
      {
        client: {
          chat: {
            completions: {
              create: createMock,
            },
          },
        },
      }
    );

    const callArg = createMock.mock.calls[0][0];
    expect(callArg).not.toHaveProperty('response_format');
    expect(res).toEqual({
      text: '{"ok":true}',
      model: 'plain-model',
    });
  });

  it('throws clear errors when LLM_MODEL or LLM_API_KEY is missing', async () => {
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;

    await expect(chatJson({ system: 's', user: 'u' })).rejects.toThrow(
      'Missing LLM_MODEL environment configuration.'
    );

    process.env.LLM_MODEL = 'some-model';
    await expect(chatJson({ system: 's', user: 'u' })).rejects.toThrow(
      'Missing LLM_API_KEY environment configuration.'
    );
  });

  it('throws when the LLM completion message is empty', async () => {
    process.env.LLM_MODEL = 'some-model';

    const createMock = vi.fn().mockResolvedValue({
      choices: [{ message: { content: '   ' } }],
    });

    await expect(
      chatJson(
        { system: 's', user: 'u' },
        {
          client: {
            chat: {
              completions: {
                create: createMock,
              },
            },
          },
        }
      )
    ).rejects.toThrow('LLM returned an empty completion message.');
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('retries transient 429 and timeout errors with exponential backoff and honours Retry-After', async () => {
    process.env.LLM_MODEL = 'retry-model';
    const sleeps: number[] = [];

    const rateLimitError = Object.assign(new Error('Rate limit exceeded'), {
      status: 429,
      headers: { 'retry-after': '1' },
    });
    const timeoutError = Object.assign(new Error('Request timed out'), {
      code: 'ETIMEDOUT',
    });

    const createMock = vi
      .fn()
      .mockRejectedValueOnce(rateLimitError)
      .mockRejectedValueOnce(timeoutError)
      .mockResolvedValueOnce({
        model: 'retry-model',
        choices: [{ message: { content: '{"ok":true}' } }],
      });

    const result = await chatJson(
      { system: 's', user: 'u' },
      {
        maxRetries: 2,
        baseDelayMs: 200,
        maxDelayMs: 5000,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        client: {
          chat: {
            completions: { create: createMock },
          },
        },
      }
    );

    expect(createMock).toHaveBeenCalledTimes(3);
    // Attempt 1 -> max(200, Retry-After 1000ms) = 1000ms; Attempt 2 -> 200 * 2^1 = 400ms
    expect(sleeps).toEqual([1000, 400]);
    expect(result).toEqual({ text: '{"ok":true}', model: 'retry-model' });
  });

  it('exhausts retries on persistent 503 failures and throws descriptive LlmError', async () => {
    process.env.LLM_MODEL = 'retry-model';
    const sleeps: number[] = [];

    const serverError = Object.assign(new Error('Service unavailable'), {
      status: 503,
    });
    const createMock = vi.fn().mockRejectedValue(serverError);

    let caught: unknown;
    try {
      await chatJson(
        { system: 's', user: 'u' },
        {
          maxRetries: 2,
          baseDelayMs: 100,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
          client: {
            chat: {
              completions: { create: createMock },
            },
          },
        }
      );
    } catch (error) {
      caught = error;
    }

    expect(createMock).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([100, 200]);
    expect(caught).toBeInstanceOf(LlmError);
    expect((caught as LlmError).code).toBe('LLM_UNAVAILABLE');
    expect((caught as LlmError).attempts).toBe(3);
    expect((caught as LlmError).message).toMatch(/after 3 attempts.*503/);
  });

  it('does not retry permanent 401 authentication or 400 bad request errors', async () => {
    process.env.LLM_MODEL = 'retry-model';
    const sleeps: number[] = [];

    const authError = Object.assign(new Error('Invalid API key'), {
      name: 'AuthenticationError',
      status: 401,
    });
    const createAuthMock = vi.fn().mockRejectedValue(authError);

    await expect(
      chatJson(
        { system: 's', user: 'u' },
        {
          maxRetries: 3,
          baseDelayMs: 100,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
          client: { chat: { completions: { create: createAuthMock } } },
        }
      )
    ).rejects.toMatchObject({ code: 'LLM_AUTH_ERROR', transient: false, attempts: 1 });

    expect(createAuthMock).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);

    const badRequestError = Object.assign(new Error('Invalid model parameter'), {
      name: 'BadRequestError',
      status: 400,
    });
    const createBadMock = vi.fn().mockRejectedValue(badRequestError);

    await expect(
      chatJson(
        { system: 's', user: 'u' },
        {
          maxRetries: 3,
          baseDelayMs: 100,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
          client: { chat: { completions: { create: createBadMock } } },
        }
      )
    ).rejects.toMatchObject({ code: 'LLM_BAD_REQUEST', transient: false, attempts: 1 });

    expect(createBadMock).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });
});
