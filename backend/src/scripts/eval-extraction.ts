import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { ProductSpecs } from '@persynx/types';
import {
  extractSpecs,
  type ExtractionInput,
  type ExtractionResult,
} from '../research/extraction/extractor.js';
import { trimForPrompt, type TrimmablePage } from '../research/extraction/page-trimmer.js';

export const EVALUATED_FIELDS = [
  'dimensions',
  'material',
  'operatingTemperature',
  'weight',
  'description',
] as const;

export type EvaluatedField = (typeof EVALUATED_FIELDS)[number];

export const GoldProductExpectedSchema = z
  .object({
    dimensions: z.string().nullable().optional(),
    material: z.string().nullable().optional(),
    operatingTemperature: z.string().nullable().optional(),
    weight: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
  })
  .strict();

export const GoldProductEntrySchema = z
  .object({
    manufacturer: z.string().trim().min(1),
    partNumber: z.string().trim().min(1),
    split: z.enum(['dev', 'holdout']).optional(),
    expectedUrl: z.string().url().optional(),
    needsBrowser: z.boolean().optional(),
    expected: GoldProductExpectedSchema,
    hasDatasheet: z.boolean().optional(),
    hasCad: z.boolean().optional(),
    hasImage: z.boolean().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const GoldProductsFileSchema = z.array(GoldProductEntrySchema).min(1);

export type GoldProductEntry = z.infer<typeof GoldProductEntrySchema>;

export interface FieldComparison {
  field: EvaluatedField;
  gold: string | null;
  extracted: string | null;
  normalizedGold: string | null;
  normalizedExtracted: string | null;
  evaluated: boolean;
  matched: boolean;
  fabricated: boolean;
}

export interface FieldAccuracyRow {
  field: EvaluatedField;
  totalNonNullGold: number;
  correct: number;
  accuracyPct: number | null;
  goldNullCount: number;
  fabricatedCount: number;
}

export interface RowEvaluationResult {
  manufacturer: string;
  partNumber: string;
  split: string;
  pageFile: string;
  trimmedChars: number;
  model: string | null;
  promptVersion: string | null;
  error: string | null;
  fields: FieldComparison[];
}

export interface SplitAccuracySummary {
  rowsEvaluated: number;
  rowsFailed: number;
  perField: FieldAccuracyRow[];
}

export interface EvalExtractionReport {
  timestamp: string;
  pagesCount: number;
  goldCount: number;
  rowsEvaluated: number;
  rowsFailed: number;
  perField: FieldAccuracyRow[];
  bySplit: {
    dev: SplitAccuracySummary;
    holdout: SplitAccuracySummary;
  };
  resultsFilePath: string;
  rows: RowEvaluationResult[];
}

export type ParsePageFn = (
  html: string,
  url: string,
  fetchedAt: string
) => TrimmablePage | Promise<TrimmablePage>;

export interface EvalExtractionOptions {
  benchmarkDir?: string;
  pagesDir?: string;
  goldPath?: string;
  resultsDir?: string;
  minSavedPages?: number;
  parsePage?: ParsePageFn;
  extractor?: (input: ExtractionInput) => Promise<ExtractionResult>;
  logger?: {
    log: (message: string) => void;
    error: (message: string) => void;
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_BENCHMARK_DIR = path.resolve(__dirname, '../../../benchmark');
const DEFAULT_PAGE_PARSER_PATH = path.resolve(__dirname, '../research/scrape/page-parser.ts');
const DEFAULT_PAGE_PARSER_JS_PATH = path.resolve(__dirname, '../research/scrape/page-parser.js');

/**
 * Normalizes a field value for comparison:
 * - lowercases
 * - collapses repeated whitespace
 * - treats `×` and `x` as equivalent (and collapses spacing around dimension `x`)
 * - ignores spacing around `mm`
 */
export function normalizeComparisonValue(
  value: string | null | undefined
): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  let normalized = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) {
    return null;
  }

  normalized = normalized.replace(/×/g, 'x');
  normalized = normalized.replace(/(\d)\s*x\s*(\d)/g, '$1x$2');
  normalized = normalized.replace(/\s*mm\b/g, 'mm');
  normalized = normalized.replace(/\bmm\s+(?=[\d(x/-]|$)/g, 'mm');
  normalized = normalized.replace(/\s+/g, ' ').trim();

  return normalized.length > 0 ? normalized : null;
}

function slugifyToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function resolveSavedPageFilename(
  htmlFiles: string[],
  manufacturer: string,
  partNumber: string
): string | null {
  const exactCandidate = `${manufacturer}-${partNumber}.html`.toLowerCase();
  const slugCandidate = `${slugifyToken(manufacturer)}-${slugifyToken(partNumber)}.html`;

  for (const file of htmlFiles) {
    const lower = file.toLowerCase();
    if (lower === exactCandidate || slugifyToken(lower.replace(/\.html$/i, '')) + '.html' === slugCandidate) {
      return file;
    }
  }
  return null;
}

export interface BenchmarkAvailabilityCheck {
  ok: boolean;
  pagesDir: string;
  goldPath: string;
  htmlFiles: string[];
  goldEntries: GoldProductEntry[];
  errors: string[];
}

/**
 * Validates that saved HTML pages in `benchmark/pages/` and gold labels in
 * `benchmark/gold/products.json` are present before running extraction.
 */
export function checkBenchmarkInputs(options: {
  benchmarkDir?: string;
  pagesDir?: string;
  goldPath?: string;
  minSavedPages?: number;
} = {}): BenchmarkAvailabilityCheck {
  const benchmarkDir = options.benchmarkDir ?? DEFAULT_BENCHMARK_DIR;
  const pagesDir = options.pagesDir ?? path.join(benchmarkDir, 'pages');
  const goldPath = options.goldPath ?? path.join(benchmarkDir, 'gold', 'products.json');
  const minSavedPages = options.minSavedPages ?? 9;
  const errors: string[] = [];

  let htmlFiles: string[] = [];
  if (!fs.existsSync(pagesDir)) {
    errors.push(
      `Missing saved HTML pages directory: ${pagesDir}. Save the ${minSavedPages} benchmark product pages before running eval:extraction.`
    );
  } else {
    htmlFiles = fs
      .readdirSync(pagesDir)
      .filter((name) => name.toLowerCase().endsWith('.html'))
      .sort((a, b) => a.localeCompare(b));

    if (htmlFiles.length < minSavedPages) {
      errors.push(
        `Insufficient saved HTML pages in ${pagesDir}: found ${htmlFiles.length}, expected at least ${minSavedPages}.`
      );
    }
  }

  let goldEntries: GoldProductEntry[] = [];
  if (!fs.existsSync(goldPath)) {
    errors.push(
      `Missing gold labels file: ${goldPath}. Confirm benchmark manufacturers/ownership and create benchmark/gold/products.json first.`
    );
  } else {
    try {
      const raw = fs.readFileSync(goldPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const validated = GoldProductsFileSchema.safeParse(parsed);
      if (!validated.success) {
        const issueText = validated.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.map(String).join('.') || 'root'}: ${issue.message}`)
          .join('; ');
        errors.push(`Gold labels file ${goldPath} failed schema validation: ${issueText}`);
      } else {
        goldEntries = validated.data;
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errors.push(`Failed to read or parse gold labels at ${goldPath}: ${msg}`);
    }
  }

  return {
    ok: errors.length === 0,
    pagesDir,
    goldPath,
    htmlFiles,
    goldEntries,
    errors,
  };
}

export function compareExtractedFields(
  expected: Partial<Record<EvaluatedField, string | null>>,
  extracted: ProductSpecs
): FieldComparison[] {
  const comparisons: FieldComparison[] = [];

  for (const field of EVALUATED_FIELDS) {
    if (!(field in expected)) {
      continue;
    }

    const goldValue = expected[field] ?? null;
    const extractedValue = extracted[field] ?? null;
    const normalizedGold = normalizeComparisonValue(goldValue);
    const normalizedExtracted = normalizeComparisonValue(extractedValue);

    const evaluated = normalizedGold !== null;
    const matched =
      evaluated &&
      normalizedExtracted !== null &&
      (field === 'description'
        ? normalizedExtracted.includes(normalizedGold) ||
          normalizedGold.includes(normalizedExtracted)
        : normalizedExtracted === normalizedGold);
    const fabricated = normalizedGold === null && normalizedExtracted !== null;

    comparisons.push({
      field,
      gold: goldValue,
      extracted: extractedValue,
      normalizedGold,
      normalizedExtracted,
      evaluated,
      matched,
      fabricated,
    });
  }

  return comparisons;
}

export function computePerFieldAccuracy(
  rows: RowEvaluationResult[]
): FieldAccuracyRow[] {
  const stats = new Map<
    EvaluatedField,
    { nonNullGold: number; correct: number; goldNull: number; fabricated: number }
  >();

  for (const field of EVALUATED_FIELDS) {
    stats.set(field, { nonNullGold: 0, correct: 0, goldNull: 0, fabricated: 0 });
  }

  for (const row of rows) {
    for (const cmp of row.fields) {
      const entry = stats.get(cmp.field);
      if (!entry) continue;
      if (cmp.evaluated) {
        entry.nonNullGold += 1;
        if (cmp.matched) {
          entry.correct += 1;
        }
      } else {
        entry.goldNull += 1;
        if (cmp.fabricated) {
          entry.fabricated += 1;
        }
      }
    }
  }

  return EVALUATED_FIELDS.map((field) => {
    const s = stats.get(field)!;
    return {
      field,
      totalNonNullGold: s.nonNullGold,
      correct: s.correct,
      accuracyPct:
        s.nonNullGold > 0 ? Number(((s.correct / s.nonNullGold) * 100).toFixed(1)) : null,
      goldNullCount: s.goldNull,
      fabricatedCount: s.fabricated,
    };
  });
}

export function computeSplitMetrics(
  rows: RowEvaluationResult[]
): SplitAccuracySummary {
  return {
    rowsEvaluated: rows.filter((r) => r.error === null).length,
    rowsFailed: rows.filter((r) => r.error !== null).length,
    perField: computePerFieldAccuracy(rows),
  };
}

export function formatAccuracyTable(rows: FieldAccuracyRow[]): string {
  const lines = [
    'Field                 | Correct / Gold | Accuracy | Gold Null | Fabricated',
    '----------------------+----------------+----------+-----------+-----------',
  ];

  for (const row of rows) {
    const fieldCol = row.field.padEnd(21, ' ');
    const countCol = `${row.correct}/${row.totalNonNullGold}`.padEnd(14, ' ');
    const accCol = (row.accuracyPct === null ? 'n/a' : `${row.accuracyPct.toFixed(1)}%`).padEnd(8, ' ');
    const nullCol = String(row.goldNullCount).padEnd(9, ' ');
    const fabCol = String(row.fabricatedCount);
    lines.push(`${fieldCol} | ${countCol} | ${accCol} | ${nullCol} | ${fabCol}`);
  }

  return lines.join('\n');
}

export function formatEvalSummary(report: EvalExtractionReport): string {
  return [
    `Overall: rowsEvaluated=${report.rowsEvaluated}, rowsFailed=${report.rowsFailed}`,
    formatAccuracyTable(report.perField),
    '',
    `Split [dev]: rowsEvaluated=${report.bySplit.dev.rowsEvaluated}, rowsFailed=${report.bySplit.dev.rowsFailed}`,
    formatAccuracyTable(report.bySplit.dev.perField),
    '',
    `Split [holdout]: rowsEvaluated=${report.bySplit.holdout.rowsEvaluated}, rowsFailed=${report.bySplit.holdout.rowsFailed}`,
    formatAccuracyTable(report.bySplit.holdout.perField),
  ].join('\n');
}

async function resolveDefaultParsePage(): Promise<ParsePageFn> {
  const candidatePath = fs.existsSync(DEFAULT_PAGE_PARSER_PATH)
    ? DEFAULT_PAGE_PARSER_PATH
    : fs.existsSync(DEFAULT_PAGE_PARSER_JS_PATH)
      ? DEFAULT_PAGE_PARSER_JS_PATH
      : null;

  if (!candidatePath) {
    throw new Error(
      "Person A's page-parser.ts (parsePage) has not been merged yet at backend/src/research/scrape/page-parser.ts."
    );
  }

  const mod = (await import(pathToFileURL(candidatePath).href)) as {
    parsePage?: ParsePageFn;
  };
  if (typeof mod.parsePage !== 'function') {
    throw new Error(`Module ${candidatePath} does not export parsePage(html, url, fetchedAt).`);
  }
  return mod.parsePage;
}

/**
 * Runs extraction evaluation over saved benchmark HTML pages and gold labels.
 */
export async function runEvalExtraction(
  options: EvalExtractionOptions = {}
): Promise<EvalExtractionReport> {
  const benchmarkDir = options.benchmarkDir ?? DEFAULT_BENCHMARK_DIR;
  const resultsDir = options.resultsDir ?? path.join(benchmarkDir, 'results');
  const logger = options.logger ?? console;

  const availability = checkBenchmarkInputs({
    benchmarkDir,
    pagesDir: options.pagesDir,
    goldPath: options.goldPath,
    minSavedPages: options.minSavedPages,
  });

  if (!availability.ok) {
    const message = `eval:extraction cannot run:\n- ${availability.errors.join('\n- ')}`;
    logger.error(message);
    throw new Error(message);
  }

  const parsePage = options.parsePage ?? (await resolveDefaultParsePage());
  const runExtract = options.extractor ?? ((input: ExtractionInput) => extractSpecs(input));

  const rows: RowEvaluationResult[] = [];
  for (const entry of availability.goldEntries) {
    const pageFile = resolveSavedPageFilename(
      availability.htmlFiles,
      entry.manufacturer,
      entry.partNumber
    );

    if (!pageFile) {
      rows.push({
        manufacturer: entry.manufacturer,
        partNumber: entry.partNumber,
        split: entry.split ?? 'dev',
        pageFile: '<missing>',
        trimmedChars: 0,
        model: null,
        promptVersion: null,
        error: `Saved HTML file not found for ${entry.manufacturer} ${entry.partNumber}`,
        fields: [],
      });
      continue;
    }

    const fullHtmlPath = path.join(availability.pagesDir, pageFile);
    const html = fs.readFileSync(fullHtmlPath, 'utf8');
    const url = entry.expectedUrl ?? `https://example.invalid/${encodeURIComponent(pageFile)}`;
    const fetchedAt = new Date().toISOString();

    const parsedPage = await parsePage(html, url, fetchedAt);
    const trimmedText = trimForPrompt(parsedPage, { partNumber: entry.partNumber });

    try {
      const result = await runExtract({
        partNumber: entry.partNumber,
        manufacturer: entry.manufacturer,
        page: parsedPage,
      });

      rows.push({
        manufacturer: entry.manufacturer,
        partNumber: entry.partNumber,
        split: entry.split ?? 'dev',
        pageFile,
        trimmedChars: trimmedText.length,
        model: result.model,
        promptVersion: result.promptVersion,
        error: null,
        fields: compareExtractedFields(entry.expected, result.specs),
      });
    } catch (error) {
      rows.push({
        manufacturer: entry.manufacturer,
        partNumber: entry.partNumber,
        split: entry.split ?? 'dev',
        pageFile,
        trimmedChars: trimmedText.length,
        model: null,
        promptVersion: null,
        error: error instanceof Error ? error.message : String(error),
        fields: [],
      });
    }
  }

  const perField = computePerFieldAccuracy(rows);
  const devRows = rows.filter((r) => r.split === 'dev');
  const holdoutRows = rows.filter((r) => r.split === 'holdout');
  const bySplit = {
    dev: computeSplitMetrics(devRows),
    holdout: computeSplitMetrics(holdoutRows),
  };
  const timestamp = new Date().toISOString();
  const safeTimestamp = timestamp.replace(/[:.]/g, '-');

  fs.mkdirSync(resultsDir, { recursive: true });
  const resultsFilePath = path.join(resultsDir, `extraction-${safeTimestamp}.json`);

  const report: EvalExtractionReport = {
    timestamp,
    pagesCount: availability.htmlFiles.length,
    goldCount: availability.goldEntries.length,
    rowsEvaluated: rows.filter((r) => r.error === null).length,
    rowsFailed: rows.filter((r) => r.error !== null).length,
    perField,
    bySplit,
    resultsFilePath,
    rows,
  };

  fs.writeFileSync(resultsFilePath, JSON.stringify(report, null, 2), 'utf8');

  logger.log(formatEvalSummary(report));
  logger.log(`Raw evaluation results written to ${resultsFilePath}`);

  return report;
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entryPath === __filename) {
  runEvalExtraction().catch(() => {
    process.exitCode = 1;
  });
}
