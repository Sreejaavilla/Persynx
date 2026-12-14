import { describe, expect, it } from 'vitest';
import { ProductSpecsSchema, type ProductSpecs } from '@persynx/types';
import {
  normalizeForEvidenceMatch,
  verifyEvidence,
} from '../src/research/extraction/evidence.js';

function makeSpecs(overrides: Partial<ProductSpecs> = {}): ProductSpecs {
  return {
    productTitle: '6205-2RSH Deep Groove Ball Bearing',
    description: 'Single row deep groove ball bearing with contact seals.',
    partNumberOnPage: '6205-2RSH',
    partNumberFound: true,
    dimensions: '25 x 52 x 15 mm',
    weight: '0.13 kg',
    material: 'Bearing steel',
    operatingTemperature: '-30 to +100 °C',
    ratings: [{ name: 'Basic dynamic load rating', value: '14.8', unit: 'kN' }],
    otherSpecs: [{ name: 'Sealing', value: 'Contact NBR', unit: null }],
    evidence: {
      description: 'Single row deep groove ball bearing with contact seals.',
      dimensions: 'd 25 mm D 52 mm B 15 mm',
      weight: 'Mass bearing: 0.13 kg',
      material: 'Material: Bearing steel',
      operatingTemperature: 'Operating temperature: -30 to +100 °C',
    },
    modelConfidence: 0.9,
    ...overrides,
  };
}

describe('verifyEvidence', () => {
  it('preserves all verified fields and original evidence quotes verbatim', () => {
    const pageText = [
      'Product Title: 6205-2RSH Deep Groove Ball Bearing',
      'Single row deep groove ball bearing with contact seals.',
      'Dimensions: d 25 mm D 52 mm B 15 mm',
      'Mass bearing: 0.13 kg',
      'Material: Bearing steel',
      'Operating temperature: -30 to +100 °C',
    ].join('\n');

    const input = makeSpecs();
    const { specs, warnings } = verifyEvidence(input, pageText);

    expect(warnings).toEqual([]);
    expect(specs).toEqual(input);
    expect(ProductSpecsSchema.safeParse(specs).success).toBe(true);
  });

  it('tolerates whitespace and casing differences while preserving original evidence casing/formatting', () => {
    const pageText = [
      'SINGLE ROW DEEP   GROOVE',
      'BALL BEARING WITH CONTACT SEALS.',
      '  d   25 mm   D 52 mm   B   15 mm ',
      'MASS BEARING:   0.13 KG',
      'material:\tBearing   Steel',
      'OPERATING TEMPERATURE:   -30 TO +100 °C',
    ].join('\n');

    const input = makeSpecs();
    const { specs, warnings } = verifyEvidence(input, pageText);

    expect(warnings).toEqual([]);
    expect(specs.description).toBe(input.description);
    expect(specs.evidence.description).toBe(input.evidence.description);
    expect(specs.dimensions).toBe('25 x 52 x 15 mm');
    expect(specs.weight).toBe('0.13 kg');
    expect(specs.material).toBe('Bearing steel');
    expect(specs.operatingTemperature).toBe('-30 to +100 °C');
    expect(normalizeForEvidenceMatch('  Foo \n  BAR ')).toBe('foo bar');
  });

  it('drops fields whose evidence quote is null, whitespace-only, or absent from page text', () => {
    const pageText = [
      'Single row deep groove ball bearing with contact seals.',
      'Mass bearing: 0.13 kg',
    ].join('\n');

    const input = makeSpecs({
      evidence: {
        description: 'Single row deep groove ball bearing with contact seals.',
        dimensions: 'd 25 mm D 52 mm B 15 mm', // fabricated / missing from pageText
        weight: 'Mass bearing: 0.13 kg',
        material: null, // missing quote
        operatingTemperature: '   ', // whitespace-only quote
      },
    });

    const snapshotBefore = JSON.parse(JSON.stringify(input));
    const { specs, warnings } = verifyEvidence(input, pageText);

    // Input must not be mutated
    expect(input).toEqual(snapshotBefore);

    // Verified fields preserved
    expect(specs.description).toBe(input.description);
    expect(specs.evidence.description).toBe(input.evidence.description);
    expect(specs.weight).toBe('0.13 kg');
    expect(specs.evidence.weight).toBe('Mass bearing: 0.13 kg');

    // Unverified / missing-quote fields dropped to null alongside evidence
    expect(specs.dimensions).toBeNull();
    expect(specs.evidence.dimensions).toBeNull();
    expect(specs.material).toBeNull();
    expect(specs.evidence.material).toBeNull();
    expect(specs.operatingTemperature).toBeNull();
    expect(specs.evidence.operatingTemperature).toBeNull();

    expect(warnings).toEqual([
      'UNVERIFIED_FIELD_DROPPED:dimensions',
      'UNVERIFIED_FIELD_DROPPED:material',
      'UNVERIFIED_FIELD_DROPPED:operatingTemperature',
    ]);
    expect(ProductSpecsSchema.safeParse(specs).success).toBe(true);
  });

  it('handles partial extraction objects where some fields are null and others have partial verbatim quotes', () => {
    const pageText = [
      'Festo ISO cylinder DSBC-50-100-PPVA-N3 with 50 mm bore diameter and 100 mm stroke length.',
      'Housing is wrought aluminum alloy.',
    ].join('\n');

    const partial = makeSpecs({
      description: 'Double-acting ISO cylinder',
      dimensions: '50 mm bore x 100 mm stroke',
      weight: null,
      material: 'Wrought aluminum alloy',
      operatingTemperature: null,
      evidence: {
        description: 'not actually written anywhere on page',
        dimensions: '50 mm bore diameter and 100 mm stroke',
        weight: null,
        material: 'wrought aluminum alloy',
        operatingTemperature: null,
      },
    });

    const { specs, warnings } = verifyEvidence(partial, pageText);

    expect(specs.description).toBeNull();
    expect(specs.dimensions).toBe('50 mm bore x 100 mm stroke');
    expect(specs.material).toBe('Wrought aluminum alloy');
    expect(specs.weight).toBeNull();
    expect(specs.operatingTemperature).toBeNull();
    expect(warnings).toEqual(['UNVERIFIED_FIELD_DROPPED:description']);
  });
});
