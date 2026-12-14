import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductSpecs } from '@persynx/types';

const llmMocks = vi.hoisted(() => ({
  chatJson: vi.fn(),
}));

vi.mock('../src/research/extraction/llm-client.js', () => ({
  chatJson: llmMocks.chatJson,
}));

import {
  ExtractionError,
  createExtractor,
  extractSpecs,
  type ExtractionInput,
} from '../src/research/extraction/extractor.js';
import { PROMPT_VERSION } from '../src/research/extraction/prompts.js';
import { LlmError } from '../src/research/extraction/llm-retry.js';

function makeValidSpecsPayload(): ProductSpecs {
  return {
    productTitle: '6205-2RSH Deep Groove Ball Bearing',
    description: 'Single row deep groove ball bearing with contact seals on both sides.',
    partNumberOnPage: '6205-2RSH',
    partNumberFound: true,
    dimensions: '25 x 52 x 15 mm',
    weight: '0.13 kg',
    material: 'Bearing steel',
    operatingTemperature: null,
    ratings: [{ name: 'Basic dynamic load rating', value: '14.8', unit: 'kN' }],
    otherSpecs: [{ name: 'Sealing', value: 'Contact, NBR, both sides', unit: null }],
    evidence: {
      description: 'Single row deep groove ball bearing with contact seals on both sides.',
      dimensions: 'Bore diameter: 25 mm',
      weight: 'Mass bearing: 0.13 kg',
      material: 'Material: Bearing steel',
      operatingTemperature: null,
    },
    modelConfidence: 0.94,
  };
}

function makeInput(): ExtractionInput {
  return {
    partNumber: '6205-2RSH',
    manufacturer: 'SKF',
    productName: 'Deep Groove Ball Bearing with Contact Seals',
    size: '25x52x15 mm',
    page: {
      title: '6205-2RSH Deep Groove Ball Bearing | SKF',
      meta: {
        description: 'Single row deep groove ball bearing with contact seals on both sides.',
      },
      jsonLd: [
        {
          '@type': 'Product',
          sku: '6205-2RSH',
          material: 'Bearing steel',
        },
      ],
      text: [
        'Bore diameter: 25 mm',
        'Outside diameter: 52 mm',
        'Width: 15 mm',
        'Mass bearing: 0.13 kg',
        'Basic dynamic load rating: 14.8 kN',
        'We use cookies to track traffic.',
      ].join('\n'),
    },
  };
}

describe('Extractor v1 (extractor.ts)', () => {
  beforeEach(() => {
    llmMocks.chatJson.mockReset();
  });

  it('returns schema-valid specs, model, promptVersion, rawJson, and retried=false for valid LLM JSON', async () => {
    const validPayload = makeValidSpecsPayload();
    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify(validPayload),
      model: 'gemini-2.5-flash',
    });

    const extractor = createExtractor();
    const result = await extractor.extract(makeInput());

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    expect(result.specs).toEqual(validPayload);
    expect(result.rawJson).toEqual(validPayload);
    expect(result.model).toBe('gemini-2.5-flash');
    expect(result.promptVersion).toBe(PROMPT_VERSION);
    expect(result.promptVersion).toBe('v1');
    expect(result.retried).toBe(false);
  });

  it('passes the requested part number and trimmed page context into the prompt', async () => {
    const validPayload = makeValidSpecsPayload();
    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify(validPayload),
      model: 'test-model',
    });

    await extractSpecs(makeInput());

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    const callArg = llmMocks.chatJson.mock.calls[0][0] as { system: string; user: string };
    expect(callArg.system).toContain(`Prompt version: ${PROMPT_VERSION}`);
    expect(callArg.user).toContain('Part Number: 6205-2RSH');
    expect(callArg.user).toContain('Manufacturer: SKF');
    expect(callArg.user).toContain('Bore diameter: 25 mm');
    expect(callArg.user).not.toContain('We use cookies');
  });

  it('rejects invalid JSON without retrying', async () => {
    llmMocks.chatJson.mockResolvedValueOnce({
      text: '```json\n{ "productTitle": "broken"\n```',
      model: 'test-model',
    });

    let caught: unknown;
    try {
      await extractSpecs(makeInput());
    } catch (error) {
      caught = error;
    }

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(ExtractionError);
    expect((caught as ExtractionError).code).toBe('EXTRACTION_INVALID_JSON');
    expect((caught as ExtractionError).message).toMatch(/not valid JSON/i);
  });

  it('rejects schema-invalid JSON (e.g. confidence > 1 or unknown fields) without retrying', async () => {
    const badConfidence = {
      ...makeValidSpecsPayload(),
      modelConfidence: 1.4,
    };
    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify(badConfidence),
      model: 'test-model',
    });

    let caught: unknown;
    try {
      await extractSpecs(makeInput());
    } catch (error) {
      caught = error;
    }

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(ExtractionError);
    expect((caught as ExtractionError).code).toBe('EXTRACTION_SCHEMA_FAILED');
    expect((caught as ExtractionError).message).toMatch(/ProductSpecsSchema/);

    const unknownField = {
      ...makeValidSpecsPayload(),
      unexpectedField: 'nope',
    };
    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify(unknownField),
      model: 'test-model',
    });

    await expect(extractSpecs(makeInput())).rejects.toMatchObject({
      code: 'EXTRACTION_SCHEMA_FAILED',
    });
  });

  it('rejects blank requested partNumber before calling the LLM', async () => {
    const input = { ...makeInput(), partNumber: '   ' };

    await expect(extractSpecs(input)).rejects.toMatchObject({
      code: 'EXTRACTION_INVALID_INPUT',
    });
    expect(llmMocks.chatJson).not.toHaveBeenCalled();
  });

  it('succeeds on the first attempt with zero retry sleeps', async () => {
    const validPayload = makeValidSpecsPayload();
    const sleeps: number[] = [];
    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify(validPayload),
      model: 'mock-model',
    });

    const result = await extractSpecs(makeInput(), {
      maxRetries: 2,
      baseDelayMs: 250,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
    expect(result.specs).toEqual(validPayload);
    expect(result.retried).toBe(false);
  });

  it('succeeds after temporary LLM failures (rate limit and timeout) with exponential backoff', async () => {
    const validPayload = makeValidSpecsPayload();
    const sleeps: number[] = [];
    const retryEvents: number[] = [];

    const rateLimitError = Object.assign(new Error('Too many requests'), {
      status: 429,
    });
    const timeoutError = Object.assign(new Error('Request timeout'), {
      name: 'APIConnectionTimeoutError',
    });

    llmMocks.chatJson
      .mockRejectedValueOnce(rateLimitError)
      .mockRejectedValueOnce(timeoutError)
      .mockResolvedValueOnce({
        text: JSON.stringify(validPayload),
        model: 'mock-model',
      });

    const result = await extractSpecs(makeInput(), {
      maxRetries: 2,
      baseDelayMs: 150,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onRetry: ({ attempt }) => {
        retryEvents.push(attempt);
      },
    });

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([150, 300]);
    expect(retryEvents).toEqual([1, 2]);
    expect(result.specs).toEqual(validPayload);
    expect(result.retried).toBe(false);
  });

  it('fails with clear ExtractionError after exhausting configured retries', async () => {
    const sleeps: number[] = [];
    const transientServerError = Object.assign(new Error('Upstream 502 Bad Gateway'), {
      status: 502,
    });

    llmMocks.chatJson.mockRejectedValue(transientServerError);

    let caught: unknown;
    try {
      await extractSpecs(makeInput(), {
        maxRetries: 2,
        baseDelayMs: 250,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      });
    } catch (error) {
      caught = error;
    }

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([250, 500]);
    expect(caught).toBeInstanceOf(ExtractionError);
    expect((caught as ExtractionError).code).toBe('LLM_UNAVAILABLE');
    expect((caught as ExtractionError).transient).toBe(true);
    expect((caught as ExtractionError).attempts).toBe(3);
    expect((caught as ExtractionError).message).toMatch(/after 3 attempts.*502.*Bad Gateway/i);
  });

  it('does not retry permanent API or configuration errors', async () => {
    const sleeps: number[] = [];

    llmMocks.chatJson.mockRejectedValueOnce(
      new LlmError('LLM_AUTH_ERROR', 'LLM authentication/permission error (status 401): Invalid API key', {
        transient: false,
        attempts: 1,
        status: 401,
      })
    );

    await expect(
      extractSpecs(makeInput(), {
        maxRetries: 3,
        baseDelayMs: 200,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      })
    ).rejects.toMatchObject({
      code: 'EXTRACTION_PERMANENT_ERROR',
      transient: false,
      attempts: 1,
    });
    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);

    llmMocks.chatJson.mockRejectedValueOnce(
      new LlmError('LLM_CONFIGURATION_ERROR', 'Missing LLM_API_KEY environment configuration.', {
        transient: false,
        attempts: 1,
      })
    );

    await expect(
      extractSpecs(makeInput(), {
        maxRetries: 3,
        baseDelayMs: 200,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      })
    ).rejects.toMatchObject({
      code: 'EXTRACTION_CONFIGURATION_ERROR',
      transient: false,
    });
    expect(llmMocks.chatJson).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([]);
  });

  it('does not sleep or retry on invalid JSON or schema validation errors', async () => {
    const sleeps: number[] = [];
    llmMocks.chatJson.mockResolvedValueOnce({
      text: '{ invalid json',
      model: 'mock-model',
    });

    await expect(
      extractSpecs(makeInput(), {
        maxRetries: 2,
        baseDelayMs: 100,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      })
    ).rejects.toMatchObject({ code: 'EXTRACTION_INVALID_JSON' });

    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify({ ...makeValidSpecsPayload(), modelConfidence: 2 }),
      model: 'mock-model',
    });

    await expect(
      extractSpecs(makeInput(), {
        maxRetries: 2,
        baseDelayMs: 100,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      })
    ).rejects.toMatchObject({ code: 'EXTRACTION_SCHEMA_FAILED' });

    expect(sleeps).toEqual([]);
  });

  it('drops unverified or fabricated field values in extractSpecs while retaining verified fields and warnings', async () => {
    const withFabrication = {
      ...makeValidSpecsPayload(),
      operatingTemperature: '-40 to +150 °C',
      evidence: {
        ...makeValidSpecsPayload().evidence,
        dimensions: 'Hallucinated 99 x 99 x 99 mm',
        operatingTemperature: null,
      },
    };

    llmMocks.chatJson.mockResolvedValueOnce({
      text: JSON.stringify(withFabrication),
      model: 'mock-model',
    });

    const result = await extractSpecs(makeInput());

    expect(result.specs.description).toBe(withFabrication.description);
    expect(result.specs.weight).toBe('0.13 kg');
    expect(result.specs.material).toBe('Bearing steel');
    expect(result.specs.dimensions).toBeNull();
    expect(result.specs.evidence.dimensions).toBeNull();
    expect(result.specs.operatingTemperature).toBeNull();
    expect(result.warnings).toEqual([
      'UNVERIFIED_FIELD_DROPPED:dimensions',
      'UNVERIFIED_FIELD_DROPPED:operatingTemperature',
    ]);
  });
});
