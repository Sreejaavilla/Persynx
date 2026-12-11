import { describe, expect, it } from 'vitest';
import {
  ProductSpecsSchema,
  SpecValueSchema,
  type ProductSpecs,
} from '@persynx/types';
import {
  ProductSpecsSchema as DirectProductSpecsSchema,
  type ProductSpecs as DirectProductSpecs,
} from '@persynx/types/specs';

function makeValidSpecs(): ProductSpecs {
  return {
    productTitle: 'Deep Groove Ball Bearing 6205-2RS1',
    description: 'Single row deep groove ball bearing with rubber seals on both sides.',
    partNumberOnPage: '6205-2RS1',
    partNumberFound: true,
    dimensions: '25 x 52 x 15 mm',
    weight: '0.13 kg',
    material: 'Bearing steel',
    operatingTemperature: '-30 to +100 °C',
    ratings: [
      { name: 'Basic dynamic load rating', value: '14.8', unit: 'kN' },
      { name: 'Limiting speed', value: '8500', unit: 'r/min' },
    ],
    otherSpecs: [
      { name: 'Sealing', value: 'Contact, NBR, both sides', unit: null },
    ],
    evidence: {
      description: 'Single row deep groove ball bearing with rubber seals on both sides.',
      dimensions: 'd 25 mm D 52 mm B 15 mm',
      weight: 'Mass bearing 0.13 kg',
      material: 'Bearing steel',
      operatingTemperature: 'Operating temperature -30 to +100 °C',
    },
    modelConfidence: 0.92,
  };
}

describe('ProductSpecsSchema', () => {
  it('accepts a valid full ProductSpecs object and matches inferred type', () => {
    const valid = makeValidSpecs();
    const parsed = ProductSpecsSchema.safeParse(valid);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const typedCheck: DirectProductSpecs = parsed.data;
      expect(typedCheck.partNumberOnPage).toBe('6205-2RS1');
      expect(typedCheck.ratings).toHaveLength(2);
    }
    expect(DirectProductSpecsSchema.safeParse(valid).success).toBe(true);
    expect(
      DirectProductSpecsSchema.safeParse({ ...valid, unknown: true }).success
    ).toBe(false);
  });

  it('accepts nullable fields set to null and confidence boundaries 0 and 1', () => {
    const minimal: ProductSpecs = {
      productTitle: null,
      description: null,
      partNumberOnPage: null,
      partNumberFound: false,
      dimensions: null,
      weight: null,
      material: null,
      operatingTemperature: null,
      ratings: [],
      otherSpecs: [],
      evidence: {
        description: null,
        dimensions: null,
        weight: null,
        material: null,
        operatingTemperature: null,
      },
      modelConfidence: 0,
    };

    expect(ProductSpecsSchema.safeParse(minimal).success).toBe(true);
    expect(
      ProductSpecsSchema.safeParse({ ...minimal, modelConfidence: 1 }).success
    ).toBe(true);
  });

  it('rejects unknown keys on ProductSpecs', () => {
    const withUnknownKey = {
      ...makeValidSpecs(),
      extraField: 'should-not-be-allowed',
    };

    const parsed = ProductSpecsSchema.safeParse(withUnknownKey);
    expect(parsed.success).toBe(false);
  });

  it('rejects modelConfidence outside [0, 1]', () => {
    const aboveOne = {
      ...makeValidSpecs(),
      modelConfidence: 1.01,
    };
    const farAboveOne = {
      ...makeValidSpecs(),
      modelConfidence: 1.4,
    };
    const belowZero = {
      ...makeValidSpecs(),
      modelConfidence: -0.01,
    };

    expect(ProductSpecsSchema.safeParse(aboveOne).success).toBe(false);
    expect(ProductSpecsSchema.safeParse(farAboveOne).success).toBe(false);
    expect(ProductSpecsSchema.safeParse(belowZero).success).toBe(false);
  });

  it('rejects strings exceeding their specified maximum limits', () => {
    const base = makeValidSpecs();

    const overLimitCases: Array<[string, Record<string, unknown>]> = [
      ['productTitle > 300', { ...base, productTitle: 'a'.repeat(301) }],
      ['description > 1500', { ...base, description: 'a'.repeat(1501) }],
      ['partNumberOnPage > 100', { ...base, partNumberOnPage: 'a'.repeat(101) }],
      ['dimensions > 200', { ...base, dimensions: 'a'.repeat(201) }],
      ['weight > 80', { ...base, weight: 'a'.repeat(81) }],
      ['material > 200', { ...base, material: 'a'.repeat(201) }],
      ['operatingTemperature > 120', { ...base, operatingTemperature: 'a'.repeat(121) }],
      [
        'evidence.description > 240',
        { ...base, evidence: { ...base.evidence, description: 'a'.repeat(241) } },
      ],
      [
        'evidence.dimensions > 240',
        { ...base, evidence: { ...base.evidence, dimensions: 'a'.repeat(241) } },
      ],
      [
        'evidence.weight > 240',
        { ...base, evidence: { ...base.evidence, weight: 'a'.repeat(241) } },
      ],
      [
        'evidence.material > 240',
        { ...base, evidence: { ...base.evidence, material: 'a'.repeat(241) } },
      ],
      [
        'evidence.operatingTemperature > 240',
        { ...base, evidence: { ...base.evidence, operatingTemperature: 'a'.repeat(241) } },
      ],
      [
        'ratings[].name > 80',
        { ...base, ratings: [{ name: 'a'.repeat(81), value: '10', unit: 'V' }] },
      ],
      [
        'ratings[].value > 200',
        { ...base, ratings: [{ name: 'Voltage', value: 'a'.repeat(201), unit: 'V' }] },
      ],
      [
        'ratings[].unit > 20',
        { ...base, ratings: [{ name: 'Voltage', value: '24', unit: 'a'.repeat(21) }] },
      ],
      [
        'otherSpecs[].name > 80',
        { ...base, otherSpecs: [{ name: 'a'.repeat(81), value: 'IP67', unit: null }] },
      ],
      [
        'otherSpecs[].value > 200',
        { ...base, otherSpecs: [{ name: 'Protection', value: 'a'.repeat(201), unit: null }] },
      ],
      [
        'otherSpecs[].unit > 20',
        { ...base, otherSpecs: [{ name: 'Protection', value: 'IP67', unit: 'a'.repeat(21) }] },
      ],
    ];

    for (const [, payload] of overLimitCases) {
      expect(ProductSpecsSchema.safeParse(payload).success).toBe(false);
    }

    expect(
      SpecValueSchema.safeParse({ name: '', value: '10', unit: null }).success
    ).toBe(false);
    expect(
      SpecValueSchema.safeParse({ name: 'Voltage', value: '', unit: null }).success
    ).toBe(false);
  });

  it('rejects ratings arrays over 20 items and otherSpecs arrays over 30 items', () => {
    const base = makeValidSpecs();
    const spec = { name: 'Rating', value: '1', unit: null };

    expect(
      ProductSpecsSchema.safeParse({
        ...base,
        ratings: Array.from({ length: 21 }, () => spec),
      }).success
    ).toBe(false);

    expect(
      ProductSpecsSchema.safeParse({
        ...base,
        otherSpecs: Array.from({ length: 31 }, () => spec),
      }).success
    ).toBe(false);
  });
});
