import {
  APIConnectionError,
  APIConnectionTimeoutError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from 'openai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chatJson,
  classifyLlmError,
  DEFAULT_LLM_TIMEOUT_MS,
  LlmError,
  type ChatCompletionsClient,
} from '../src/research/extraction/llm-client.js';

function makeFailingClient(error: unknown): {
  client: ChatCompletionsClient;
  createMock: ReturnType<typeof vi.fn>;
} {
  const createMock = vi.fn().mockRejectedValueOnce(error);
  return {
    createMock,
    client: {
      chat: {
        completions: {
          create: createMock,
        },
      },
    },
  };
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected promise to reject');
}

describe('llm-client', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.useRealTimers();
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

  it('throws LlmError(LLM_CONFIGURATION) when LLM_MODEL or LLM_API_KEY is missing', async () => {
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;

    const missingModelErr = await captureRejection(chatJson({ system: 's', user: 'u' }));
    expect(missingModelErr).toBeInstanceOf(LlmError);
    expect(missingModelErr).toMatchObject({
      code: 'LLM_CONFIGURATION',
      transient: false,
      status: undefined,
      message: 'Missing LLM_MODEL environment configuration.',
    });

    process.env.LLM_MODEL = 'some-model';
    const missingKeyErr = await captureRejection(chatJson({ system: 's', user: 'u' }));
    expect(missingKeyErr).toBeInstanceOf(LlmError);
    expect(missingKeyErr).toMatchObject({
      code: 'LLM_CONFIGURATION',
      transient: false,
      status: undefined,
      message: 'Missing LLM_API_KEY environment configuration.',
    });
  });

  it('throws LlmError(LLM_EMPTY_RESPONSE) when the completion message is empty without retrying', async () => {
    process.env.LLM_MODEL = 'some-model';

    const createMock = vi.fn().mockResolvedValue({
      choices: [{ message: { content: '   ' } }],
    });

    const caught = await captureRejection(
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
    );

    expect(caught).toBeInstanceOf(LlmError);
    expect(caught).toMatchObject({
      code: 'LLM_EMPTY_RESPONSE',
      transient: false,
      status: undefined,
      message: 'LLM returned an empty completion message.',
    });
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('classifies transient HTTP errors (408, 429, 5xx) as LLM_TRANSIENT with single attempt', async () => {
    process.env.LLM_MODEL = 'single-call-model';
    const headers = new Headers();

    const cases: Array<{ err: unknown; expectedStatus: number }> = [
      {
        err: Object.assign(new Error('Request Timeout'), { status: 408 }),
        expectedStatus: 408,
      },
      {
        err: new RateLimitError(429, { message: 'Rate limit exceeded' }, undefined, headers),
        expectedStatus: 429,
      },
      {
        err: new InternalServerError(500, { message: 'Internal server error' }, undefined, headers),
        expectedStatus: 500,
      },
      {
        err: Object.assign(new Error('Bad Gateway'), { statusCode: 502 }),
        expectedStatus: 502,
      },
      {
        err: Object.assign(new Error('Service unavailable'), { response: { status: 503 } }),
        expectedStatus: 503,
      },
    ];

    for (const { err, expectedStatus } of cases) {
      const { client, createMock } = makeFailingClient(err);
      const caught = await captureRejection(chatJson({ system: 's', user: 'u' }, { client }));

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(caught).toBeInstanceOf(LlmError);
      expect(caught).toMatchObject({
        code: 'LLM_TRANSIENT',
        transient: true,
        status: expectedStatus,
        cause: err,
      });
    }
  });

  it('classifies connection and timeout errors as LLM_TRANSIENT without retrying', async () => {
    process.env.LLM_MODEL = 'single-call-model';

    const fetchConnRefused = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }),
    });
    const cases: unknown[] = [
      new APIConnectionTimeoutError(),
      new APIConnectionError({ message: 'Connection failed' }),
      Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' }),
      Object.assign(new Error('DNS lookup temporary failure'), { code: 'EAI_AGAIN' }),
      Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' }),
      fetchConnRefused,
    ];

    for (const err of cases) {
      const { client, createMock } = makeFailingClient(err);
      const caught = await captureRejection(chatJson({ system: 's', user: 'u' }, { client }));

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(caught).toBeInstanceOf(LlmError);
      const llmErr = caught as LlmError;
      expect(llmErr.code).toBe('LLM_TRANSIENT');
      expect(llmErr.transient).toBe(true);
      expect(llmErr.status).toBeUndefined();
      expect(llmErr.cause).toBe(err);
    }
  });

  it('classifies 401 and 403 responses as non-transient LLM_AUTHENTICATION', async () => {
    process.env.LLM_MODEL = 'single-call-model';
    const headers = new Headers();

    const cases: Array<{ err: unknown; expectedStatus: number }> = [
      {
        err: new AuthenticationError(401, { message: 'Invalid API key' }, undefined, headers),
        expectedStatus: 401,
      },
      {
        err: new PermissionDeniedError(403, { message: 'Access denied' }, undefined, headers),
        expectedStatus: 403,
      },
      {
        err: Object.assign(new Error('Unauthorized'), { status: 401 }),
        expectedStatus: 401,
      },
    ];

    for (const { err, expectedStatus } of cases) {
      const { client, createMock } = makeFailingClient(err);
      const caught = await captureRejection(chatJson({ system: 's', user: 'u' }, { client }));

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(caught).toBeInstanceOf(LlmError);
      expect(caught).toMatchObject({
        code: 'LLM_AUTHENTICATION',
        transient: false,
        status: expectedStatus,
        cause: err,
      });
    }
  });

  it('classifies other 4xx responses as non-transient LLM_BAD_REQUEST', async () => {
    process.env.LLM_MODEL = 'single-call-model';
    const headers = new Headers();

    const cases: Array<{ err: unknown; expectedStatus: number }> = [
      {
        err: new BadRequestError(400, { message: 'Malformed request' }, undefined, headers),
        expectedStatus: 400,
      },
      {
        err: Object.assign(new Error('Model not found'), { status: 404 }),
        expectedStatus: 404,
      },
      {
        err: new UnprocessableEntityError(422, { message: 'Unprocessable' }, undefined, headers),
        expectedStatus: 422,
      },
    ];

    for (const { err, expectedStatus } of cases) {
      const { client, createMock } = makeFailingClient(err);
      const caught = await captureRejection(chatJson({ system: 's', user: 'u' }, { client }));

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(caught).toBeInstanceOf(LlmError);
      expect(caught).toMatchObject({
        code: 'LLM_BAD_REQUEST',
        transient: false,
        status: expectedStatus,
        cause: err,
      });
    }
  });

  it('classifies unrecognized errors as non-transient LLM_UNKNOWN and preserves cause', () => {
    const raw = new Error('Unexpected serialization glitch');
    const classified = classifyLlmError(raw);

    expect(classified).toBeInstanceOf(LlmError);
    expect(classified).toMatchObject({
      code: 'LLM_UNKNOWN',
      transient: false,
      status: undefined,
      message: 'Unexpected serialization glitch',
      cause: raw,
    });
    expect(classifyLlmError(classified)).toBe(classified);
  });

  it('extracts numeric seconds Retry-After header from OpenAI SDK 429 RateLimitError', async () => {
    process.env.LLM_MODEL = 'single-call-model';
    const headers = new Headers({ 'Retry-After': '12' });
    const rateLimitErr = new RateLimitError(
      429,
      { message: 'Rate limit exceeded' },
      undefined,
      headers
    );

    const { client, createMock } = makeFailingClient(rateLimitErr);
    const caught = await captureRejection(chatJson({ system: 's', user: 'u' }, { client }));

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(LlmError);
    expect(caught).toMatchObject({
      code: 'LLM_TRANSIENT',
      transient: true,
      status: 429,
      retryAfter: 12,
      cause: rateLimitErr,
    });
  });

  it('extracts HTTP-date Retry-After header from OpenAI SDK 429 RateLimitError and handles invalid/past dates', async () => {
    process.env.LLM_MODEL = 'single-call-model';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));

    const futureHeaders = new Headers({ 'retry-after': 'Tue, 15 Dec 2026 12:00:45 GMT' });
    const futureRateLimit = new RateLimitError(
      429,
      { message: 'Rate limit exceeded' },
      undefined,
      futureHeaders
    );
    const futureClient = makeFailingClient(futureRateLimit);
    const futureCaught = await captureRejection(
      chatJson({ system: 's', user: 'u' }, { client: futureClient.client })
    );
    expect(futureClient.createMock).toHaveBeenCalledTimes(1);
    expect(futureCaught).toMatchObject({
      code: 'LLM_TRANSIENT',
      transient: true,
      status: 429,
      retryAfter: 45,
    });

    const pastHeaders = new Headers({ 'Retry-After': 'Tue, 15 Dec 2026 11:59:50 GMT' });
    const pastRateLimit = new RateLimitError(429, { message: 'Past date' }, undefined, pastHeaders);
    expect(classifyLlmError(pastRateLimit).retryAfter).toBe(0);

    const invalidHeaders = new Headers({ 'Retry-After': 'not-a-valid-header' });
    const invalidRateLimit = new RateLimitError(
      429,
      { message: 'Invalid header' },
      undefined,
      invalidHeaders
    );
    expect(classifyLlmError(invalidRateLimit).retryAfter).toBeUndefined();
  });
});
