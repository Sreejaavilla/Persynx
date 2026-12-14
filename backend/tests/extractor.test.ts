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

describe('Extractor B0.1 retry-once (extractor.ts)', () => {
  beforeEach(() => {
    llmMocks.chatJson.mockReset();
  });

  it('succeeds on the first valid attempt with retried=false and attempts=1', async () => {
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
    expect(result.retried).toBe(false);
    expect(result.attempts).toBe(1);

    const callArg = llmMocks.chatJson.mock.calls[0][0] as { system: string; user: string };
    expect(callArg.system).toContain(`Prompt version: ${PROMPT_VERSION}`);
    expect(callArg.user).toContain('Part Number: 6205-2RSH');
    expect(callArg.user).toContain('Bore diameter: 25 mm');
    expect(callArg.user).not.toContain('We use cookies');
  });

  it('retries once on invalid JSON and succeeds when the second response is valid JSON', async () => {
    const validPayload = makeValidSpecsPayload();
    const invalidFirstResponse = '```json\nSENTINEL_FULL_RESPONSE_1\n{ broken json';

    llmMocks.chatJson
      .mockResolvedValueOnce({
        text: invalidFirstResponse,
        model: 'test-model',
      })
      .mockResolvedValueOnce({
        text: JSON.stringify(validPayload),
        model: 'test-model',
      });

    const result = await extractSpecs(makeInput());

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(2);
    expect(result.specs).toEqual(validPayload);
    expect(result.retried).toBe(true);
    expect(result.attempts).toBe(2);

    const firstCall = llmMocks.chatJson.mock.calls[0][0] as { system: string; user: string };
    const secondCall = llmMocks.chatJson.mock.calls[1][0] as { system: string; user: string };
    expect(secondCall.system).toBe(firstCall.system);
    expect(secondCall.user).toContain(firstCall.user);
    expect(secondCall.user).toContain('Invalid JSON:');
    expect(secondCall.user).toContain('Return the corrected JSON object only.');
    expect(secondCall.user).not.toContain('SENTINEL_FULL_RESPONSE_1');
  });

  it('retries once on schema-invalid output and succeeds when the second response satisfies ProductSpecsSchema', async () => {
    const schemaInvalidPayload = {
      ...makeValidSpecsPayload(),
      modelConfidence: 1.4,
      productTitle: 'SENTINEL_SCHEMA_BAD_TITLE',
    };
    const validPayload = makeValidSpecsPayload();

    llmMocks.chatJson
      .mockResolvedValueOnce({
        text: JSON.stringify(schemaInvalidPayload),
        model: 'test-model',
      })
      .mockResolvedValueOnce({
        text: JSON.stringify(validPayload),
        model: 'test-model',
      });

    const result = await extractSpecs(makeInput());

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(2);
    expect(result.specs).toEqual(validPayload);
    expect(result.retried).toBe(true);
    expect(result.attempts).toBe(2);

    const firstCall = llmMocks.chatJson.mock.calls[0][0] as { system: string; user: string };
    const secondCall = llmMocks.chatJson.mock.calls[1][0] as { system: string; user: string };
    expect(secondCall.system).toBe(firstCall.system);
    expect(secondCall.user).toContain(firstCall.user);
    expect(secondCall.user).toContain('Schema validation failed:');
    expect(secondCall.user).toContain('modelConfidence');
    expect(secondCall.user).toContain('Return the corrected JSON object only.');
    expect(secondCall.user).not.toContain('SENTINEL_SCHEMA_BAD_TITLE');
  });

  it('throws after two consecutive invalid responses, exposing attempts=2 and last attempt code/rawText/rawJson', async () => {
    const firstSchemaBad = {
      ...makeValidSpecsPayload(),
      modelConfidence: 1.4,
    };
    const secondSchemaBad = {
      ...makeValidSpecsPayload(),
      unexpectedKey: 'still-invalid',
    };
    const secondText = JSON.stringify(secondSchemaBad);

    llmMocks.chatJson
      .mockResolvedValueOnce({
        text: JSON.stringify(firstSchemaBad),
        model: 'test-model',
      })
      .mockResolvedValueOnce({
        text: secondText,
        model: 'test-model',
      });

    let caught: unknown;
    try {
      await extractSpecs(makeInput());
    } catch (error) {
      caught = error;
    }

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(2);
    expect(caught).toBeInstanceOf(ExtractionError);
    const err = caught as ExtractionError;
    expect(err.code).toBe('EXTRACTION_SCHEMA_FAILED');
    expect(err.attempts).toBe(2);
    expect(err.rawText).toBe(secondText);
    expect(err.rawJson).toEqual(secondSchemaBad);
    expect(err.message).toContain('Attempt 1 (EXTRACTION_SCHEMA_FAILED)');
    expect(err.message).toContain('Attempt 2 (EXTRACTION_SCHEMA_FAILED)');
  });

  it('preserves the second attempt error code and clears rawJson when attempt 1 is schema-invalid and attempt 2 is invalid JSON', async () => {
    const firstSchemaBad = {
      ...makeValidSpecsPayload(),
      modelConfidence: 1.8,
    };

    llmMocks.chatJson
      .mockResolvedValueOnce({
        text: JSON.stringify(firstSchemaBad),
        model: 'test-model',
      })
      .mockResolvedValueOnce({
        text: '{ broken second response',
        model: 'test-model',
      });

    let caught: unknown;
    try {
      await extractSpecs(makeInput());
    } catch (error) {
      caught = error;
    }

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(2);
    expect(caught).toBeInstanceOf(ExtractionError);
    const err = caught as ExtractionError;
    expect(err.code).toBe('EXTRACTION_INVALID_JSON');
    expect(err.attempts).toBe(2);
    expect(err.rawText).toBe('{ broken second response');
    expect(err.rawJson).toBeUndefined();
    expect(err.message).toContain('Attempt 1 (EXTRACTION_SCHEMA_FAILED)');
    expect(err.message).toContain('Attempt 2 (EXTRACTION_INVALID_JSON)');
  });

  it('throws EXTRACTION_INVALID_INPUT immediately with zero LLM calls when partNumber is blank', async () => {
    const input = { ...makeInput(), partNumber: '   ' };

    let caught: unknown;
    try {
      await extractSpecs(input);
    } catch (error) {
      caught = error;
    }

    expect(llmMocks.chatJson).not.toHaveBeenCalled();
    expect(caught).toBeInstanceOf(ExtractionError);
    expect((caught as ExtractionError).code).toBe('EXTRACTION_INVALID_INPUT');
    expect((caught as ExtractionError).attempts).toBe(0);
  });

  it('does not retry LLM transport errors such as timeouts, 429, or 5xx', async () => {
    for (const transportError of [
      Object.assign(new Error('Request timed out'), { name: 'APIConnectionTimeoutError' }),
      Object.assign(new Error('Rate limit exceeded'), { status: 429 }),
      Object.assign(new Error('Upstream 503 Service Unavailable'), { status: 503 }),
    ]) {
      llmMocks.chatJson.mockReset();
      llmMocks.chatJson.mockRejectedValueOnce(transportError);

      await expect(extractSpecs(makeInput())).rejects.toThrow(transportError.message);
      expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    }
  });

  it('drops unverified or fabricated field values via verifyEvidence while preserving verified fields', async () => {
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

    expect(llmMocks.chatJson).toHaveBeenCalledTimes(1);
    expect(result.retried).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.specs.description).toBe(withFabrication.description);
    expect(result.specs.weight).toBe('0.13 kg');
    expect(result.specs.material).toBe('Bearing steel');
    expect(result.specs.dimensions).toBeNull();
    expect(result.specs.operatingTemperature).toBeNull();
    expect(result.warnings).toEqual([
      'UNVERIFIED_FIELD_DROPPED:dimensions',
      'UNVERIFIED_FIELD_DROPPED:operatingTemperature',
    ]);
  });
});
