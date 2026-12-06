import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseExcel } from '../parsers/excelParser.js';
import { parsePdf } from '../parsers/pdfParser.js';

interface GroundTruthItem {
  part_number: string;
  product_name: string;
  manufacturer?: string | null;
  size?: string | null;
  source_row?: number;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENCHMARK_DIR = path.resolve(__dirname, '../../../benchmark');

function normalizeOptionalField(value: string | null | undefined): string {
  return value ?? '';
}

function evaluateAccuracy(
  label: string,
  groundTruth: GroundTruthItem[],
  parsedItems: Array<{
    part_number: string;
    product_name: string;
    manufacturer?: string | null;
    size?: string | null;
  }>
) {
  let partExact = 0;
  let nameExact = 0;
  let mfgExact = 0;
  let sizeExact = 0;
  let fullExact = 0;

  for (const gt of groundTruth) {
    const match = parsedItems.find((p) => p.part_number === gt.part_number);
    if (!match) continue;
    partExact++;

    const nameMatches = match.product_name === gt.product_name;
    const mfgMatches =
      normalizeOptionalField(match.manufacturer) === normalizeOptionalField(gt.manufacturer);
    const sizeMatches =
      normalizeOptionalField(match.size) === normalizeOptionalField(gt.size);

    if (nameMatches) nameExact++;
    if (mfgMatches) mfgExact++;
    if (sizeMatches) sizeExact++;
    if (nameMatches && mfgMatches && sizeMatches) {
      fullExact++;
    }
  }

  const total = groundTruth.length;
  console.log(`\n=== ${label} ===`);
  console.log(`Records extracted : ${parsedItems.length}/${total}`);
  console.log(`Part number exact : ${partExact}/${total} (${((partExact / total) * 100).toFixed(1)}%)`);
  console.log(`Product name exact: ${nameExact}/${total} (${((nameExact / total) * 100).toFixed(1)}%)`);
  console.log(`Manufacturer exact: ${mfgExact}/${total} (${((mfgExact / total) * 100).toFixed(1)}%)`);
  console.log(`Size exact        : ${sizeExact}/${total} (${((sizeExact / total) * 100).toFixed(1)}%)`);
  console.log(`Full record exact : ${fullExact}/${total} (${((fullExact / total) * 100).toFixed(1)}%)`);
}

async function main() {
  const gt: GroundTruthItem[] = JSON.parse(
    fs.readFileSync(path.join(BENCHMARK_DIR, 'ground_truth.json'), 'utf8')
  );

  const cleanRes = await parseExcel(path.join(BENCHMARK_DIR, 'benchmark_products.xlsx'));
  const messyRes = await parseExcel(path.join(BENCHMARK_DIR, 'benchmark_products_messy.xlsx'));
  const pdfRes = await parsePdf(path.join(BENCHMARK_DIR, 'benchmark_products.pdf'));

  evaluateAccuracy('benchmark_products.xlsx (Clean Excel)', gt, cleanRes.items);
  evaluateAccuracy('benchmark_products_messy.xlsx (Messy Excel)', gt, messyRes.items);
  evaluateAccuracy('benchmark_products.pdf (PDF Catalog)', gt, pdfRes.items);
}

main().catch((err) => {
  console.error('Benchmark accuracy evaluation failed:', err);
  process.exit(1);
});
