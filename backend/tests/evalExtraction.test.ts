import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProductSpecs } from '@persynx/types';
import {
  checkBenchmarkInputs,
  compareExtractedFields,
  computePerFieldAccuracy,
  formatAccuracyTable,
  normalizeComparisonValue,
  runEvalExtraction,
} from '../src/scripts/eval-extraction.js';

function makeSpecs(overrides: Partial<ProductSpecs> = {}): ProductSpecs {
  return {
    productTitle: 'Sample Product',
    description: null,
    partNumberOnPage: '6205-2RS1',
    partNumberFound: true,
    dimensions: '25 x 52 x 15 mm',
    weight: '0.13 kg',
    material: 'Bearing steel',
    operatingTemperature: null,
    ratings: [],
    otherSpecs: [],
    evidence: {
      description: null,
      dimensions: '25 x 52 x 15 mm',
      weight: '0.13 kg',
      material: 'Bearing steel',
      operatingTemperature: null,
    },
    modelConfidence: 0.9,
    ...overrides,
  };
}

describe('eval-extraction v1', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'persynx-eval-'));
    tempDirs.push(dir);
    return dir;
  }

  it('normalizes case, repeated whitespace, × vs x, and spacing around mm', () => {
    expect(normalizeComparisonValue('  25 × 52 × 15   MM ')).toBe('25x52x15mm');
    expect(normalizeComparisonValue('25 X 52 X 15mm')).toBe('25x52x15mm');
    expect(normalizeComparisonValue('25x52x15 mm')).toBe('25x52x15mm');
    expect(normalizeComparisonValue('  Stainless   Steel  ')).toBe('stainless steel');
    expect(normalizeComparisonValue('   ')).toBeNull();
    expect(normalizeComparisonValue(null)).toBeNull();
  });

  it('fails with a clear actionable error without running extraction when benchmark pages or gold labels are missing', async () => {
    const dir = makeTempDir();
    const extractorSpy = vi.fn();
    const errorLogSpy = vi.fn();

    const precheck = checkBenchmarkInputs({ benchmarkDir: dir });
    expect(precheck.ok).toBe(false);
    expect(precheck.errors).toHaveLength(2);
    expect(precheck.errors[0]).toMatch(/Missing saved HTML pages directory/);
    expect(precheck.errors[1]).toMatch(/Missing gold labels file/);

    await expect(
      runEvalExtraction({
        benchmarkDir: dir,
        extractor: extractorSpy,
        logger: { log: vi.fn(), error: errorLogSpy },
      })
    ).rejects.toThrow(/eval:extraction cannot run/);

    expect(extractorSpy).not.toHaveBeenCalled();
    expect(errorLogSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects benchmark directories with fewer than 9 saved HTML pages by default', async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'gold'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'pages', 'SKF-6205-2RS1.html'), '<html></html>', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'gold', 'products.json'),
      JSON.stringify([{ manufacturer: 'SKF', partNumber: '6205-2RS1', expected: { dimensions: '25 x 52 x 15 mm' } }]),
      'utf8'
    );

    const check = checkBenchmarkInputs({ benchmarkDir: dir });
    expect(check.ok).toBe(false);
    expect(check.errors[0]).toMatch(/found 1, expected at least 9/);
  });

  it('rejects malformed gold-label entries via GoldProductsFileSchema', () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'gold'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'gold', 'products.json'),
      JSON.stringify([{ manufacturer: '', partNumber: '6205', expected: { unknownField: 'bad' } }]),
      'utf8'
    );

    const check = checkBenchmarkInputs({ benchmarkDir: dir, minSavedPages: 0 });
    expect(check.ok).toBe(false);
    expect(check.errors.some((err) => /failed schema validation/i.test(err))).toBe(true);
  });

  it('evaluates parsed fixtures, detects fabrications, prints accuracy table, and writes results JSON', async () => {
    const dir = makeTempDir();
    const pagesDir = path.join(dir, 'pages');
    const goldDir = path.join(dir, 'gold');
    const resultsDir = path.join(dir, 'results');
    fs.mkdirSync(pagesDir, { recursive: true });
    fs.mkdirSync(goldDir, { recursive: true });

    fs.writeFileSync(
      path.join(pagesDir, 'SKF-6205-2RS1.html'),
      '<html><title>6205-2RS1</title><body>Dimensions: 25 × 52 × 15 mm</body></html>',
      'utf8'
    );

    fs.writeFileSync(
      path.join(goldDir, 'products.json'),
      JSON.stringify([
        {
          manufacturer: 'SKF',
          partNumber: '6205-2RS1',
          split: 'dev',
          expectedUrl: 'https://www.skf.com/product/6205-2RS1',
          expected: {
            dimensions: '25 x 52 x 15mm',
            material: 'Bearing steel',
            operatingTemperature: null,
            weight: '0.13 kg',
          },
        },
      ]),
      'utf8'
    );

    const logSpy = vi.fn();
    const report = await runEvalExtraction({
      benchmarkDir: dir,
      resultsDir,
      minSavedPages: 1,
      parsePage: async (html) => ({
        title: '6205-2RS1',
        text: html.replace(/<[^>]+>/g, ' '),
        jsonLd: [],
        meta: {},
      }),
      extractor: async () => ({
        specs: makeSpecs({
          dimensions: '25 × 52 × 15 mm',
          material: 'Bearing   steel',
          operatingTemperature: '-30 to +100 °C', // fabricated where gold is null
          weight: '0.13 kg',
        }),
        model: 'mock-model',
        promptVersion: 'v1',
        rawJson: {},
        retried: false,
      }),
      logger: { log: logSpy, error: vi.fn() },
    });

    expect(report.rowsEvaluated).toBe(1);
    expect(report.rowsFailed).toBe(0);

    const dimRow = report.perField.find((r) => r.field === 'dimensions');
    expect(dimRow?.correct).toBe(1);
    expect(dimRow?.accuracyPct).toBe(100);

    const tempRow = report.perField.find((r) => r.field === 'operatingTemperature');
    expect(tempRow?.goldNullCount).toBe(1);
    expect(tempRow?.fabricatedCount).toBe(1);

    expect(fs.existsSync(report.resultsFilePath)).toBe(true);
    const written = JSON.parse(fs.readFileSync(report.resultsFilePath, 'utf8'));
    expect(written.rowsEvaluated).toBe(1);

    const tableText = formatAccuracyTable(report.perField);
    expect(tableText).toContain('dimensions');
    expect(tableText).toContain('100.0%');
    expect(logSpy).toHaveBeenCalled();

    const directCompare = compareExtractedFields(
      { dimensions: '25 x 52 x 15mm', weight: null },
      makeSpecs({ dimensions: '25 × 52 × 15 mm', weight: null })
    );
    expect(directCompare[0].matched).toBe(true);
    expect(directCompare[1].fabricated).toBe(false);
    expect(computePerFieldAccuracy([])).toHaveLength(5);
  });
});
