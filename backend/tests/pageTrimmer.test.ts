import { describe, expect, it } from 'vitest';
import {
  trimForPrompt,
  type TrimmablePage,
} from '../src/research/extraction/page-trimmer.js';

const skfBearingFixture: TrimmablePage = {
  title: '  6205-2RSH - Deep groove ball bearings | SKF  ',
  meta: {
    description: 'Single row deep groove ball bearing 6205-2RSH with contact seals on both sides.',
  },
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [{ name: 'Home' }, { name: 'Bearings' }],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'SKF 6205-2RSH Deep Groove Ball Bearing',
      sku: '6205-2RSH',
      brand: { '@type': 'Brand', name: 'SKF' },
      material: 'Bearing steel',
      additionalProperty: [
        { name: 'Bore diameter', value: 25, unitText: 'mm' },
        { name: 'Outside diameter', value: 52, unitText: 'mm' },
      ],
    },
  ],
  text: [
    'Skip to main content',
    'We use cookies to improve your browsing experience and analyze traffic.',
    'Accept all cookies',
    'Subscribe to our newsletter for weekly updates',
    'Technical Specifications',
    'Basic dynamic load rating: 14.8 kN',
    'Limiting speed: 8500 r/min',
    'Mass bearing: 0.13 kg',
    'Dynamic radial clearance 18 um nominal under light preload',
    'Add to cart',
    'Catalog Overview',
    'Random promotional paragraph with no metrics or labels at all.',
    'Operating temperature range up to 100 °C under continuous duty',
    'Design Reference',
    'Bearing SKU 6205-2RSH matches standard shaft seats.',
    'Width is 15 mm with NBR seals.',
    'Copyright 2026 SKF Group',
  ].join('\n'),
};

const festoCylinderFixture: TrimmablePage = {
  title: 'ISO cylinder DSBC-50-100-PPVA-N3 | Festo',
  meta: {
    'og:description': 'Pneumatic double-acting ISO cylinder with self-adjusting end-position cushioning.',
  },
  jsonLd: [
    {
      '@graph': [
        { '@type': 'Organization', name: 'Festo SE & Co. KG' },
        {
          '@type': 'Product',
          mpn: '1366952',
          sku: 'DSBC-50-100-PPVA-N3',
          weight: { value: 1.45, unitCode: 'kg' },
        },
      ],
    },
  ],
  text: [
    'Cookie settings',
    'View cart',
    ...Array.from({ length: 40 }, (_, idx) => `Auxiliary Spec ${idx + 1}: standard tolerance class ${idx + 1}`),
    'Pneumatic Connection Notes',
    'Variant DSBC 50 100 PPVA N3 mounting kit compatibility',
    'Stroke length 100 mm with 50 mm piston diameter',
    'Operating pressure 0.6 bar to 12 bar',
    'Ambient temperature -20 °C to +80 °C',
    'Privacy policy',
  ].join('\n'),
};

const schneiderContactorFixture: TrimmablePage = {
  title: 'TeSys Deca Contactor LC1D25P7 | Schneider Electric',
  meta: {
    description: '3-pole TeSys Deca contactor, 25 A AC-3, 230 V AC coil.',
  },
  jsonLd: [],
  text: [
    'Manage cookies',
    'Join our mailing list',
    'Rated operational current: 25 A',
    'Control circuit voltage: 230 VAC',
    'IP degree of protection IP20 front face',
    'Sign in',
    'Ordering Detail Section',
    'Reference LC1D25P7 mounts on 35 mm DIN rail.',
    'Mechanical durability 15000000 cycles',
    'Proceed to checkout',
    ...Array.from({ length: 60 }, (_, idx) => `Note line ${idx}: additional ordering option value ${idx} mm`),
  ].join('\n'),
};

describe('trimForPrompt', () => {
  it('prioritizes title, meta description, Product JSON-LD, specs, measurements, and headings while removing boilerplate', () => {
    const output = trimForPrompt(skfBearingFixture, { partNumber: '6205-2RSH' });

    expect(output).toContain('6205-2RSH - Deep groove ball bearings | SKF');
    expect(output).toContain('Single row deep groove ball bearing 6205-2RSH with contact seals on both sides.');
    expect(output).toContain('sku: 6205-2RSH');
    expect(output).toContain('Bore diameter: 25 mm');
    expect(output).toContain('Basic dynamic load rating: 14.8 kN');
    expect(output).toContain('Dynamic radial clearance 18 um nominal under light preload');
    expect(output).toContain('Operating temperature range up to 100 °C under continuous duty');
    expect(output).toContain('Technical Specifications');

    // Non-Product JSON-LD (BreadcrumbList) and boilerplate should be removed
    expect(output).not.toContain('BreadcrumbList');
    expect(output).not.toContain('We use cookies');
    expect(output).not.toContain('Subscribe to our newsletter');
    expect(output).not.toContain('Add to cart');
    expect(output).not.toContain('Copyright 2026 SKF Group');
    expect(output).not.toContain('Random promotional paragraph');

    // Priority order check: Title -> Meta -> JSON-LD -> Specs -> Measurements
    const idxTitle = output.indexOf('Product Title:');
    const idxMeta = output.indexOf('Meta Description:');
    const idxJsonLd = output.indexOf('Product JSON-LD:');
    const idxSpecs = output.indexOf('Specifications:');
    const idxMeasurements = output.indexOf('Measurements:');
    expect(idxTitle).toBeGreaterThanOrEqual(0);
    expect(idxMeta).toBeGreaterThan(idxTitle);
    expect(idxJsonLd).toBeGreaterThan(idxMeta);
    expect(idxSpecs).toBeGreaterThan(idxJsonLd);
    expect(idxMeasurements).toBeGreaterThan(idxSpecs);
  });

  it('always preserves surrounding context lines for occurrences of the requested part number (including space/hyphen variants)', () => {
    const output = trimForPrompt(festoCylinderFixture, {
      partNumber: 'DSBC-50-100-PPVA-N3',
      maxChars: 550,
    });

    expect(output.length).toBeLessThanOrEqual(550);
    // Target line matched ignoring spaces/hyphens plus surrounding context lines
    expect(output).toContain('Variant DSBC 50 100 PPVA N3 mounting kit compatibility');
    expect(output).toContain('Pneumatic Connection Notes');
    expect(output).toContain('Stroke length 100 mm with 50 mm piston diameter');
    expect(output).not.toContain('Cookie settings');
    expect(output).not.toContain('View cart');
  });

  it('never exceeds maxChars across tight and large limits', () => {
    for (const fixture of [skfBearingFixture, festoCylinderFixture, schneiderContactorFixture]) {
      for (const maxChars of [120, 300, 800, 12000]) {
        const result = trimForPrompt(fixture, {
          maxChars,
          partNumber: fixture === skfBearingFixture ? '6205-2RSH' : fixture === festoCylinderFixture ? 'DSBC-50-100-PPVA-N3' : 'LC1D25P7',
        });
        expect(result.length).toBeLessThanOrEqual(maxChars);
        expect(result.length).toBeGreaterThan(0);
      }
    }

    expect(trimForPrompt(schneiderContactorFixture, { maxChars: 0 })).toBe('');
  });

  it('produces identical deterministic output for identical inputs', () => {
    const first = trimForPrompt(schneiderContactorFixture, {
      partNumber: 'LC1D25P7',
      maxChars: 1200,
    });
    const second = trimForPrompt(schneiderContactorFixture, {
      partNumber: 'LC1D25P7',
      maxChars: 1200,
    });

    expect(first).toBe(second);
    expect(first).toContain('Reference LC1D25P7 mounts on 35 mm DIN rail.');
    expect(first).toContain('Ordering Detail Section');
    expect(first).toContain('Mechanical durability 15000000 cycles');
    expect(first).not.toContain('Manage cookies');
    expect(first).not.toContain('Join our mailing list');
    expect(first).not.toContain('Proceed to checkout');
  });

  it('caps part-number context to at most 50% of maxChars on a 400-line part-heavy page while keeping title, meta, and JSON-LD', () => {
    const heavyFixture: TrimmablePage = {
      title: '6205-2RSH Heavy Catalog Entry | SKF',
      meta: {
        description: 'Canonical SKF 6205-2RSH bearing technical datasheet summary.',
      },
      jsonLd: [
        {
          '@type': 'Product',
          name: 'SKF 6205-2RSH Deep Groove Ball Bearing',
          sku: '6205-2RSH',
          material: 'Bearing steel',
          additionalProperty: [
            { name: 'Bore diameter', value: 25, unitText: 'mm' },
            { name: 'Outside diameter', value: 52, unitText: 'mm' },
          ],
        },
      ],
      text: Array.from(
        { length: 400 },
        (_, idx) => `Row ${idx + 1}: Bearing 6205-2RSH variant assembly tolerance check #${idx + 1}`
      ).join('\n'),
    };

    const output = trimForPrompt(heavyFixture, {
      partNumber: '6205-2RSH',
      maxChars: 3000,
    });

    expect(output.length).toBeLessThanOrEqual(3000);
    expect(output).toContain('Product Title:\n6205-2RSH Heavy Catalog Entry | SKF');
    expect(output).toContain(
      'Meta Description:\nCanonical SKF 6205-2RSH bearing technical datasheet summary.'
    );
    expect(output).toContain('Product JSON-LD:\nname: SKF 6205-2RSH Deep Groove Ball Bearing');
    expect(output).toContain('Bore diameter: 25 mm');
    expect(output).toContain('Part Number Context:\nRow 1: Bearing 6205-2RSH');

    const partSectionStart = output.indexOf('Part Number Context:');
    expect(partSectionStart).toBeGreaterThan(-1);
    const partSection = output.slice(partSectionStart);
    expect(partSection.length).toBeLessThanOrEqual(1500);
  });
});
