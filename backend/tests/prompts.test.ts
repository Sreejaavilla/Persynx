import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ProductSpecsSchema } from '@persynx/types';
import {
  PROMPT_VERSION,
  buildExtractionPrompt,
  buildExtractionSystemPrompt,
  buildExtractionUserPrompt,
  matchesPartNumberIgnoringSpacesAndHyphens,
} from '../src/research/extraction/prompts.js';

describe('Prompt v1 (prompts.ts)', () => {
  it('exports PROMPT_VERSION as v1 and builds prompt messages with metadata and page text', () => {
    expect(PROMPT_VERSION).toBe('v1');

    const prompt = buildExtractionPrompt({
      partNumber: '6205-2RSH',
      manufacturer: 'SKF',
      productName: 'Deep Groove Ball Bearing',
      size: '25x52x15 mm',
      pageText: 'Product Title:\n6205-2RSH Deep Groove Ball Bearing\nBore: 25 mm',
    });

    expect(prompt.promptVersion).toBe('v1');
    expect(prompt.user).toContain('Part Number: 6205-2RSH');
    expect(prompt.user).toContain('Manufacturer: SKF');
    expect(prompt.user).toContain('<PAGE_TEXT>');
    expect(prompt.user).toContain('Bore: 25 mm');
  });

  it('demands JSON only without Markdown or extra text in the system prompt', () => {
    const system = buildExtractionSystemPrompt();

    expect(system).toMatch(/valid json object only/i);
    expect(system).toMatch(/do not include markdown/i);
    expect(system).toMatch(/code fences|extra text/i);
  });

  it('embeds the exact ProductSpecsSchema fields and constraints without duplicating the schema definition', () => {
    const system = buildExtractionSystemPrompt();
    const expectedJsonSchema = JSON.stringify(z.toJSONSchema(ProductSpecsSchema), null, 2);

    expect(system).toContain(expectedJsonSchema);
    for (const key of Object.keys(ProductSpecsSchema.shape)) {
      expect(system).toContain(`"${key}"`);
    }
  });

  it('enforces null handling, no invention, and verbatim evidence requirements', () => {
    const system = buildExtractionSystemPrompt();

    expect(system).toMatch(/use only facts explicitly present in the supplied page text/i);
    expect(system).toMatch(/never invent, guess/i);
    expect(system).toMatch(/set that field to null/i);
    expect(system).toMatch(/short verbatim quote copied directly from the supplied page text/i);
  });

  it('instructs the model to ignore related products, accessories, and recommendations', () => {
    const system = buildExtractionSystemPrompt();

    expect(system).toMatch(/ignore related products, accessories/i);
    expect(system).toMatch(/recommendations/i);
  });

  it('specifies and implements part-number matching ignoring spaces and hyphens', () => {
    const system = buildExtractionSystemPrompt();

    expect(system).toMatch(/partNumberFound/i);
    expect(system).toMatch(/ignoring spaces and hyphens/i);

    expect(
      matchesPartNumberIgnoringSpacesAndHyphens(
        'Festo cylinder DSBC 50 100 PPVA N3 mounting guide',
        'DSBC-50-100-PPVA-N3'
      )
    ).toBe(true);
    expect(
      matchesPartNumberIgnoringSpacesAndHyphens(
        'Bearing SKU 62052RSH in stock',
        '6205-2RSH'
      )
    ).toBe(true);
    expect(
      matchesPartNumberIgnoringSpacesAndHyphens(
        'Case-insensitive dsbc-50-100-ppva-n3 variant',
        'DSBC 50 100 PPVA N3'
      )
    ).toBe(true);
    expect(
      matchesPartNumberIgnoringSpacesAndHyphens(
        'Different bearing 6308-2Z only',
        '6205-2RSH'
      )
    ).toBe(false);
    expect(matchesPartNumberIgnoringSpacesAndHyphens('Any text', ' - ')).toBe(false);
  });

  it('handles omitted optional metadata safely without inventing values in user prompt', () => {
    const userPrompt = buildExtractionUserPrompt({
      partNumber: 'LC1D25P7',
      pageText: 'Schneider Electric LC1D25P7 Contactor',
    });

    expect(userPrompt).toContain('Part Number: LC1D25P7');
    expect(userPrompt).toContain('Manufacturer: Not provided');
    expect(userPrompt).toContain('Product Name: Not provided');
  });
});
