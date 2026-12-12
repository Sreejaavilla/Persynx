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
      dimensions: 'Bore diameter: 25 mm / Outside diameter: 52 mm / Width: 15 mm',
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
});
