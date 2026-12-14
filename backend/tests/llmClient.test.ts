import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chatJson,
  DEFAULT_LLM_TIMEOUT_MS,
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

  it('throws when the LLM completion message is empty without retrying', async () => {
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

  it('does not retry transport errors (429, timeout, 503) inside chatJson', async () => {
    process.env.LLM_MODEL = 'single-call-model';

    for (const err of [
      Object.assign(new Error('Rate limit exceeded'), { status: 429 }),
      Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' }),
      Object.assign(new Error('Service unavailable'), { status: 503 }),
    ]) {
      const createMock = vi.fn().mockRejectedValueOnce(err);
      await expect(
        chatJson(
          { system: 's', user: 'u' },
          {
            client: {
              chat: {
                completions: { create: createMock },
              },
            },
          }
        )
      ).rejects.toThrow(err.message);
      expect(createMock).toHaveBeenCalledTimes(1);
    }
  });
});
