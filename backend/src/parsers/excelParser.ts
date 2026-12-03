import fs from 'node:fs';
import * as XLSX from 'xlsx';
import {
  ColumnMappingTarget,
  ManualColumnMapping,
  MappingSuggestions,
} from '@persynix/shared';
import {
  EmptyFileError,
  ExcelParseOptions,
  MalformedFileError,
  MissingColumnsError,
  ParseResult,
  ParserFileInput,
} from './types';
import { CandidateRecord, normalizeCellString, validateParsedRecords } from './validation';

const HEADER_ALIASES: Record<ColumnMappingTarget, { exact: string[]; partial: string[] }> = {
  part_number: {
    exact: [
      'part number',
      'part no',
      'part #',
      'partnumber',
      'partno',
      'pn',
      'p n',
      'sku',
      'item code',
      'item no',
      'item number',
      'catalog no',
      'catalog number',
      'cat no',
      'mpn',
      'model',
      'model no',
      'model number',
      'product code',
      'article no',
      'article number',
      'order code',
      'material no',
      'material number',
      'ref no',
    ],
    partial: ['part', 'sku', 'item code', 'mpn', 'catalog', 'article', 'order code'],
  },
  product_name: {
    exact: [
      'product name',
      'productname',
      'name',
      'description',
      'product description',
      'item description',
      'item name',
      'title',
      'desc',
      'part name',
      'material description',
      'component name',
    ],
    partial: ['product', 'description', 'desc', 'name', 'title'],
  },
  manufacturer: {
    exact: [
      'manufacturer',
      'brand',
      'mfg',
      'mfr',
      'make',
      'vendor',
      'supplier',
      'oem',
      'producer',
      'company',
      'brand name',
      'manufacturer name',
    ],
    partial: ['manufactur', 'brand', 'mfg', 'mfr', 'vendor', 'supplier', 'oem'],
  },
  size: {
    exact: [
      'size',
      'spec',
      'specification',
      'specifications',
      'dimensions',
      'dimension',
      'size spec',
      'size specification',
      'dimensions spec',
      'technical spec',
      'technical specification',
      'rating',
      'capacity',
      'size dimensions',
    ],
    partial: ['size', 'spec', 'dimension', 'rating', 'bore', 'capacity'],
  },
};

function normalizeHeaderToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_.\-/\\]+/g, ' ')
    .replace(/[^a-z0-9#\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreHeaderMatch(
  header: string,
  target: ColumnMappingTarget
): { score: number; matchedAlias: string | null } {
  const normalized = normalizeHeaderToken(header);
  if (!normalized) return { score: 0, matchedAlias: null };

  const aliases = HEADER_ALIASES[target];

  // Check full header exact match
  if (aliases.exact.includes(normalized)) {
    return { score: 1.0, matchedAlias: normalized };
  }

  // Check compound parts like "SKU / Item Code" or "Dimensions / Spec"
  const segments = header
    .split(/[\/|,;]+/)
    .map((s) => normalizeHeaderToken(s))
    .filter(Boolean);

  for (const seg of segments) {
    if (aliases.exact.includes(seg)) {
      return { score: 0.94, matchedAlias: seg };
    }
  }

  // Check partial keyword matches
  for (const kw of aliases.partial) {
    if (normalized === kw) {
      return { score: 0.88, matchedAlias: kw };
    }
    if (normalized.includes(kw)) {
      // Slightly penalize longer noisy strings
      const penalty = Math.min(0.2, (normalized.length - kw.length) * 0.01);
      return { score: Math.max(0.6, 0.82 - penalty), matchedAlias: kw };
    }
  }

  return { score: 0, matchedAlias: null };
}

function buildMappingSuggestions(headers: string[]): MappingSuggestions {
  const targets: ColumnMappingTarget[] = [
    'part_number',
    'product_name',
    'manufacturer',
    'size',
  ];

  // Build all candidate (target, header, score) pairs and assign greedily 1-to-1
  const candidates: Array<{
    target: ColumnMappingTarget;
    header: string;
    score: number;
    matchedAlias: string | null;
  }> = [];

  for (const target of targets) {
    for (const header of headers) {
      const { score, matchedAlias } = scoreHeaderMatch(header, target);
      if (score >= 0.55) {
        candidates.push({ target, header, score, matchedAlias });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const assignedTargets = new Set<ColumnMappingTarget>();
  const assignedHeaders = new Set<string>();
  const result: MappingSuggestions = {
    part_number: { suggested_column: null, confidence: 0, matched_alias: null },
    product_name: { suggested_column: null, confidence: 0, matched_alias: null },
    manufacturer: { suggested_column: null, confidence: 0, matched_alias: null },
    size: { suggested_column: null, confidence: 0, matched_alias: null },
  };

  for (const cand of candidates) {
    if (assignedTargets.has(cand.target) || assignedHeaders.has(cand.header)) {
      continue;
    }
    assignedTargets.add(cand.target);
    assignedHeaders.add(cand.header);
    result[cand.target] = {
      suggested_column: cand.header,
      confidence: Number(cand.score.toFixed(2)),
      matched_alias: cand.matchedAlias,
    };
  }

  return result;
}

function readInputBuffer(file: ParserFileInput): Buffer {
  if (Buffer.isBuffer(file)) {
    return file;
  }
  if (!fs.existsSync(file)) {
    throw new MalformedFileError(`File not found: ${file}`);
  }
  return fs.readFileSync(file);
}

function isRowBlank(row: unknown[]): boolean {
  return row.every((cell) => normalizeCellString(cell) === '');
}

function detectHeaderRow(
  aoa: unknown[][],
  merges: XLSX.Range[]
): {
  headerRowIndex: number;
  headersByCol: Map<number, string>;
  availableColumns: string[];
  suggestions: MappingSuggestions;
} {
  const maxScan = Math.min(aoa.length, 30);
  let bestRowIdx = -1;
  let bestTotalScore = -1;
  let bestNonEmptyCount = 0;

  for (let r = 0; r < maxScan; r++) {
    const row = aoa[r] ?? [];
    if (isRowBlank(row)) continue;

    // Skip single-cell wide merged banner rows (e.g., A1:H1 title)
    const wideMergeOnRow = merges.some(
      (m) => m.s.r <= r && m.e.r >= r && m.e.c - m.s.c >= 2 && m.s.c === 0
    );

    const nonEmptyCells = row
      .map((cell, c) => ({ c, val: normalizeCellString(cell) }))
      .filter((x) => x.val.length > 0);

    if (wideMergeOnRow && nonEmptyCells.length <= 1) {
      continue;
    }

    // Also include vertically merged header cell from row r-1 if it spans into r
    const candidateHeaders: string[] = [];
    const maxCols = row.length;
    for (let c = 0; c < maxCols; c++) {
      let val = normalizeCellString(row[c]);
      if (!val) {
        const vertMerge = merges.find(
          (m) => m.s.r < r && m.e.r >= r && m.s.c <= c && m.e.c >= c && m.e.c === m.s.c
        );
        if (vertMerge) {
          val = normalizeCellString(aoa[vertMerge.s.r]?.[vertMerge.s.c]);
        }
      }
      if (val) candidateHeaders.push(val);
    }

    if (candidateHeaders.length === 0) continue;

    const suggestions = buildMappingSuggestions(candidateHeaders);
    const totalScore =
      suggestions.part_number.confidence * 1.4 +
      suggestions.product_name.confidence * 1.4 +
      suggestions.manufacturer.confidence +
      suggestions.size.confidence;

    // Bonus for having >= 2 columns and multiple matched fields
    const matchedFields = [
      suggestions.part_number,
      suggestions.product_name,
      suggestions.manufacturer,
      suggestions.size,
    ].filter((m) => m.suggested_column !== null).length;

    const compositeScore =
      totalScore + matchedFields * 0.4 + (candidateHeaders.length >= 2 ? 0.2 : -0.5);

    if (
      compositeScore > bestTotalScore ||
      (compositeScore === bestTotalScore && candidateHeaders.length > bestNonEmptyCount)
    ) {
      bestTotalScore = compositeScore;
      bestNonEmptyCount = candidateHeaders.length;
      bestRowIdx = r;
    }
  }

  if (bestRowIdx === -1) {
    throw new EmptyFileError('Spreadsheet contains no detectable header or data rows.');
  }

  const rawHeaderRow = aoa[bestRowIdx] ?? [];
  const headersByCol = new Map<number, string>();
  const usedNames = new Map<string, number>();
  const availableColumns: string[] = [];

  const maxCols = rawHeaderRow.length;
  for (let c = 0; c < maxCols; c++) {
    let headerVal = normalizeCellString(rawHeaderRow[c]);
    if (!headerVal && bestRowIdx > 0) {
      const vertMerge = merges.find(
        (m) =>
          m.s.r < bestRowIdx &&
          m.e.r >= bestRowIdx &&
          m.s.c <= c &&
          m.e.c >= c &&
          m.e.c === m.s.c
      );
      if (vertMerge) {
        headerVal = normalizeCellString(aoa[vertMerge.s.r]?.[vertMerge.s.c]);
      }
    }

    if (!headerVal) continue;

    // Deduplicate identical column headers safely
    const count = usedNames.get(headerVal) ?? 0;
    usedNames.set(headerVal, count + 1);
    const uniqueName = count === 0 ? headerVal : `${headerVal} (${count + 1})`;

    headersByCol.set(c, uniqueName);
    availableColumns.push(uniqueName);
  }

  const suggestions = buildMappingSuggestions(availableColumns);

  return {
    headerRowIndex: bestRowIdx,
    headersByCol,
    availableColumns,
    suggestions,
  };
}

function isValidZipOrOle2OrXml(buffer: Buffer): boolean {
  const isZip =
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
  const isOle2 =
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0;
  const head = buffer.subarray(0, Math.min(buffer.length, 256)).toString('utf8').trimStart();
  const isXml = head.startsWith('<?xml') || head.startsWith('<Workbook');
  return isZip || isOle2 || isXml;
}

function hasBinaryCorruption(buffer: Buffer): boolean {
  if (isValidZipOrOle2OrXml(buffer)) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 512));
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0x00 || (b < 0x09) || (b >= 0x0e && b <= 0x1f)) {
      return true;
    }
  }
  return false;
}

export async function parseExcel(
  file: ParserFileInput,
  options: ExcelParseOptions = {}
): Promise<ParseResult> {
  const buffer = readInputBuffer(file);
  if (!buffer || buffer.length === 0) {
    throw new EmptyFileError('The Excel file is empty (0 bytes).');
  }

  if (typeof file === 'string' && file.toLowerCase().endsWith('.xlsx')) {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
    if (!isZip) {
      throw new MalformedFileError('Invalid .xlsx file: missing ZIP archive signature.');
    }
  }

  if (hasBinaryCorruption(buffer)) {
    throw new MalformedFileError('Unable to read Excel workbook: corrupt or unrecognized binary stream.');
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  } catch (err) {
    throw new MalformedFileError(
      `Unable to read Excel workbook: ${err instanceof Error ? err.message : 'invalid format'}`
    );
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new EmptyFileError('The Excel workbook contains no worksheets.');
  }

  const targetSheetName =
    options.sheetName && workbook.SheetNames.includes(options.sheetName)
      ? options.sheetName
      : workbook.SheetNames[0];

  const worksheet = workbook.Sheets[targetSheetName];
  if (!worksheet || !worksheet['!ref']) {
    throw new EmptyFileError(`Worksheet "${targetSheetName}" is empty.`);
  }

  const aoa = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    blankrows: true,
    raw: false,
  });

  if (aoa.length === 0 || aoa.every((row) => isRowBlank(row))) {
    throw new EmptyFileError(`Worksheet "${targetSheetName}" contains only blank cells.`);
  }

  const merges = worksheet['!merges'] ?? [];
  const { headerRowIndex, headersByCol, availableColumns, suggestions } = detectHeaderRow(
    aoa,
    merges
  );

  // Resolve final mapping (auto suggestions + optional manual overrides)
  const manual: ManualColumnMapping = options.manualMapping ?? {};
  const resolvedMapping: Record<ColumnMappingTarget, string | null> = {
    part_number:
      manual.part_number !== undefined
        ? manual.part_number
        : suggestions.part_number.suggested_column,
    product_name:
      manual.product_name !== undefined
        ? manual.product_name
        : suggestions.product_name.suggested_column,
    manufacturer:
      manual.manufacturer !== undefined
        ? manual.manufacturer
        : suggestions.manufacturer.suggested_column,
    size: manual.size !== undefined ? manual.size : suggestions.size.suggested_column,
  };

  // Validate that manually selected columns actually exist
  const extraWarnings: Array<{ code: string; message: string }> = [];
  for (const target of ['part_number', 'product_name', 'manufacturer', 'size'] as const) {
    const col = resolvedMapping[target];
    if (col && !availableColumns.includes(col)) {
      extraWarnings.push({
        code: 'INVALID_MANUAL_MAPPING',
        message: `Mapped column "${col}" for "${target}" was not found in detected headers.`,
      });
      resolvedMapping[target] = null;
    }
  }

  if (!resolvedMapping.part_number || !resolvedMapping.product_name) {
    const missing: string[] = [];
    if (!resolvedMapping.part_number) missing.push('part_number');
    if (!resolvedMapping.product_name) missing.push('product_name');

    throw new MissingColumnsError(
      `Missing required column mapping(s): ${missing.join(', ')}. Detected columns: [${availableColumns.join(', ')}]`,
      {
        available_columns: availableColumns,
        mapping_suggestions: suggestions,
        detected_header_row: headerRowIndex + 1,
      }
    );
  }

  // Reverse map column name -> column index
  const colIndexByName = new Map<string, number>();
  for (const [colIdx, colName] of headersByCol.entries()) {
    colIndexByName.set(colName, colIdx);
  }

  const partColIdx = colIndexByName.get(resolvedMapping.part_number)!;
  const nameColIdx = colIndexByName.get(resolvedMapping.product_name)!;
  const mfgColIdx = resolvedMapping.manufacturer
    ? colIndexByName.get(resolvedMapping.manufacturer)
    : undefined;
  const sizeColIdx = resolvedMapping.size
    ? colIndexByName.get(resolvedMapping.size)
    : undefined;

  const candidates: CandidateRecord[] = [];
  for (let r = headerRowIndex + 1; r < aoa.length; r++) {
    const row = aoa[r] ?? [];
    if (isRowBlank(row)) continue;

    const rawData: Record<string, unknown> = {};
    for (const [colIdx, colName] of headersByCol.entries()) {
      const cellVal = normalizeCellString(row[colIdx]);
      if (cellVal !== '') {
        rawData[colName] = cellVal;
      }
    }

    candidates.push({
      part_number: row[partColIdx],
      product_name: row[nameColIdx],
      manufacturer: mfgColIdx !== undefined ? row[mfgColIdx] : undefined,
      size: sizeColIdx !== undefined ? row[sizeColIdx] : undefined,
      source_row: r + 1, // 1-based Excel row number
      raw_data: rawData,
    });
  }

  if (candidates.length === 0) {
    throw new EmptyFileError('Spreadsheet has headers but contains no product data rows.');
  }

  const validated = validateParsedRecords(candidates);
  const warnings = [
    ...extraWarnings.map((w) => ({ code: w.code, message: w.message })),
    ...validated.warnings,
  ];

  return {
    file_type: 'excel',
    items: validated.items,
    preview_rows: validated.preview_rows,
    mapping_suggestions: suggestions,
    available_columns: availableColumns,
    detected_header_row: headerRowIndex + 1,
    warnings,
    validation_errors: validated.validation_errors,
    total_items: validated.preview_rows.length,
    valid_items: validated.items.length,
    invalid_items: validated.validation_errors.length > 0
      ? validated.preview_rows.filter((r) => r.validation_status === 'INVALID').length
      : 0,
  };
}
