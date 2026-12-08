import fs from 'node:fs';
import * as XLSX from 'xlsx';
import {
  ColumnMappingTarget,
  EmptyFileError,
  ExcelParseOptions,
  MalformedFileError,
  ManualColumnMapping,
  MappingSuggestions,
  MissingColumnsError,
  ParseResult,
  ParserFileInput,
  ParseWarning,
} from './types.js';
import { CandidateRecord, normalizeCellString, validateParsedRecords } from './validation.js';

const MAX_HEADER_SCAN_ROWS = 20;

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
      'item',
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

export interface SheetReadResult {
  aoa: unknown[][];
  merges: XLSX.Range[];
  sheetName: string;
}

export interface HeaderDetectionResult {
  headerRowIndex: number;
  headersByCol: Map<number, string>;
  availableColumns: string[];
  suggestions: MappingSuggestions;
}

export interface ColumnMappingResult {
  mapping: Record<ColumnMappingTarget, string | null>;
  suggestions: MappingSuggestions;
}

export interface CleanedRowResult {
  part_number: string;
  product_name: string;
  manufacturer: string | undefined;
  size: string | undefined;
  source_row: number;
}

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

  for (const kw of aliases.partial) {
    if (normalized === kw) {
      return { score: 0.88, matchedAlias: kw };
    }
    if (normalized.includes(kw)) {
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
    if (b === 0x00 || b < 0x09 || (b >= 0x0e && b <= 0x1f)) {
      return true;
    }
  }
  return false;
}

/**
 * Reads an Excel file or buffer and extracts the target worksheet as a 2D array,
 * preserving blank rows so 1-based Excel row numbers (`source_row`) remain exact.
 */
export function readSheet(file: ParserFileInput, sheetName?: string): SheetReadResult {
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
    throw new MalformedFileError(
      'Unable to read Excel workbook: corrupt or unrecognized binary stream.'
    );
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
    sheetName && workbook.SheetNames.includes(sheetName)
      ? sheetName
      : workbook.SheetNames[0];

  const worksheet = workbook.Sheets[targetSheetName];
  if (!worksheet || !worksheet['!ref']) {
    throw new EmptyFileError(`Worksheet "${targetSheetName}" is empty.`);
  }

  const aoa = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    blankrows: true,
    raw: true,
  });

  if (aoa.length === 0 || aoa.every((row) => isRowBlank(row))) {
    throw new EmptyFileError(`Worksheet "${targetSheetName}" contains only blank cells.`);
  }

  return {
    aoa,
    merges: worksheet['!merges'] ?? [],
    sheetName: targetSheetName,
  };
}

function buildHeadersForRow(
  aoa: unknown[][],
  rowIdx: number,
  merges: XLSX.Range[]
): {
  headersByCol: Map<number, string>;
  availableColumns: string[];
} {
  const rawHeaderRow = aoa[rowIdx] ?? [];
  const headersByCol = new Map<number, string>();
  const usedNames = new Map<string, number>();
  const availableColumns: string[] = [];

  for (let c = 0; c < rawHeaderRow.length; c++) {
    let headerVal = normalizeCellString(rawHeaderRow[c]);
    if (!headerVal && rowIdx > 0) {
      const vertMerge = merges.find(
        (m) =>
          m.s.r < rowIdx &&
          m.e.r >= rowIdx &&
          m.s.c <= c &&
          m.e.c >= c &&
          m.e.c === m.s.c
      );
      if (vertMerge) {
        headerVal = normalizeCellString(aoa[vertMerge.s.r]?.[vertMerge.s.c]);
      }
    }

    if (!headerVal) continue;

    const count = usedNames.get(headerVal) ?? 0;
    usedNames.set(headerVal, count + 1);
    const uniqueName = count === 0 ? headerVal : `${headerVal} (${count + 1})`;

    headersByCol.set(c, uniqueName);
    availableColumns.push(uniqueName);
  }

  return { headersByCol, availableColumns };
}

function detectHeaderRowInternal(
  rows: unknown[][],
  merges: XLSX.Range[] = []
): HeaderDetectionResult & { hasValidHeader: boolean } {
  const maxScan = Math.min(rows.length, MAX_HEADER_SCAN_ROWS);
  let bestValidRowIdx = -1;
  let bestValidScore = -1;
  let bestValidCount = 0;

  let fallbackRowIdx = -1;
  let fallbackScore = -1;
  let fallbackCount = 0;

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] ?? [];
    if (isRowBlank(row)) continue;

    // Skip single-cell wide merged banner rows (e.g., A1:G1 title)
    const wideMergeOnRow = merges.some(
      (m) => m.s.r <= r && m.e.r >= r && m.e.c - m.s.c >= 2 && m.s.c === 0
    );

    const nonEmptyCells = row
      .map((cell, c) => ({ c, val: normalizeCellString(cell) }))
      .filter((x) => x.val.length > 0);

    if (wideMergeOnRow && nonEmptyCells.length <= 1) {
      continue;
    }

    const candidateHeaders: string[] = [];
    for (let c = 0; c < row.length; c++) {
      let val = normalizeCellString(row[c]);
      if (!val) {
        const vertMerge = merges.find(
          (m) => m.s.r < r && m.e.r >= r && m.s.c <= c && m.e.c >= c && m.e.c === m.s.c
        );
        if (vertMerge) {
          val = normalizeCellString(rows[vertMerge.s.r]?.[vertMerge.s.c]);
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

    const matchedFields = [
      suggestions.part_number,
      suggestions.product_name,
      suggestions.manufacturer,
      suggestions.size,
    ].filter((m) => m.suggested_column !== null).length;

    const compositeScore =
      totalScore + matchedFields * 0.4 + (candidateHeaders.length >= 2 ? 0.2 : -0.5);

    if (
      compositeScore > fallbackScore ||
      (compositeScore === fallbackScore && candidateHeaders.length > fallbackCount)
    ) {
      fallbackScore = compositeScore;
      fallbackCount = candidateHeaders.length;
      fallbackRowIdx = r;
    }

    // Valid header row requires >= 2 recognized fields including a part_number column
    const isValidHeader =
      matchedFields >= 2 && suggestions.part_number.suggested_column !== null;

    if (
      isValidHeader &&
      (compositeScore > bestValidScore ||
        (compositeScore === bestValidScore && candidateHeaders.length > bestValidCount))
    ) {
      bestValidScore = compositeScore;
      bestValidCount = candidateHeaders.length;
      bestValidRowIdx = r;
    }
  }

  const chosenIdx = bestValidRowIdx !== -1 ? bestValidRowIdx : fallbackRowIdx;
  if (chosenIdx === -1) {
    throw new EmptyFileError('Spreadsheet contains no detectable header or data rows.');
  }

  const { headersByCol, availableColumns } = buildHeadersForRow(rows, chosenIdx, merges);
  const suggestions = buildMappingSuggestions(availableColumns);

  return {
    headerRowIndex: chosenIdx,
    headersByCol,
    availableColumns,
    suggestions,
    hasValidHeader: bestValidRowIdx !== -1,
  };
}

/**
 * Scans up to the first 20 rows and returns the highest-scoring header row.
 * Requires at least two recognized fields including a part_number column.
 */
export function detectHeaderRow(
  rows: unknown[][],
  merges: XLSX.Range[] = []
): HeaderDetectionResult {
  const detected = detectHeaderRowInternal(rows, merges);
  if (!detected.hasValidHeader) {
    throw new MissingColumnsError(
      `No valid header row found in the first ${MAX_HEADER_SCAN_ROWS} rows (requires at least 2 recognized columns including a part number column). Detected columns: [${detected.availableColumns.join(', ')}]`,
      {
        available_columns: detected.availableColumns,
        mapping_suggestions: detected.suggestions,
        detected_header_row: detected.headerRowIndex + 1,
      }
    );
  }
  return {
    headerRowIndex: detected.headerRowIndex,
    headersByCol: detected.headersByCol,
    availableColumns: detected.availableColumns,
    suggestions: detected.suggestions,
  };
}

/**
 * Maps header column names to the agreed ParsedItem fields using alias matching.
 * Throws MissingColumnsError if the required part_number or product_name column is missing.
 */
export function mapColumns(
  headerRow: string[],
  manualMapping?: ManualColumnMapping
): ColumnMappingResult & { warnings: ParseWarning[] } {
  const suggestions = buildMappingSuggestions(headerRow);
  const manual = manualMapping ?? {};
  const warnings: ParseWarning[] = [];

  const mapping: Record<ColumnMappingTarget, string | null> = {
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

  for (const target of ['part_number', 'product_name', 'manufacturer', 'size'] as const) {
    const col = mapping[target];
    if (col && !headerRow.includes(col)) {
      warnings.push({
        code: 'INVALID_MANUAL_MAPPING',
        message: `Mapped column "${col}" for "${target}" was not found in detected headers.`,
      });
      mapping[target] = null;
    }
  }

  if (!mapping.part_number || !mapping.product_name) {
    const missing: string[] = [];
    if (!mapping.part_number) missing.push('part_number');
    if (!mapping.product_name) missing.push('product_name');

    throw new MissingColumnsError(
      `Missing required column mapping(s): ${missing.join(', ')}. Detected columns: [${headerRow.join(', ')}]`,
      {
        available_columns: headerRow,
        mapping_suggestions: suggestions,
        detected_header_row: null,
      }
    );
  }

  return { mapping, suggestions, warnings };
}

/**
 * Cleans a raw Excel row into normalized strings while preserving exact part-number
 * formatting (no hyphen stripping, space stripping, or case normalization).
 * Returns null for completely blank rows.
 */
export function cleanRow(
  row: unknown[],
  columnIndices: {
    partColIdx: number;
    nameColIdx: number;
    mfgColIdx?: number;
    sizeColIdx?: number;
  },
  sourceRow: number
): CleanedRowResult | null {
  if (isRowBlank(row)) return null;

  const partNumber = normalizeCellString(row[columnIndices.partColIdx]);
  const productName = normalizeCellString(row[columnIndices.nameColIdx]);
  const manufacturerRaw =
    columnIndices.mfgColIdx !== undefined
      ? normalizeCellString(row[columnIndices.mfgColIdx])
      : '';
  const sizeRaw =
    columnIndices.sizeColIdx !== undefined
      ? normalizeCellString(row[columnIndices.sizeColIdx])
      : '';

  return {
    part_number: partNumber,
    product_name: productName,
    manufacturer: manufacturerRaw.length > 0 ? manufacturerRaw : undefined,
    size: sizeRaw.length > 0 ? sizeRaw : undefined,
    source_row: sourceRow,
  };
}

export async function parseExcel(
  file: ParserFileInput,
  options: ExcelParseOptions = {}
): Promise<ParseResult> {
  const { aoa, merges } = readSheet(file, options.sheetName);

  const detected = detectHeaderRowInternal(aoa, merges);
  const hasManualMapping =
    options.manualMapping !== undefined &&
    (options.manualMapping.part_number !== undefined ||
      options.manualMapping.product_name !== undefined);

  if (!detected.hasValidHeader && !hasManualMapping) {
    throw new MissingColumnsError(
      `No valid header row found in the first ${MAX_HEADER_SCAN_ROWS} rows (requires at least 2 recognized columns including a part number column). Detected columns: [${detected.availableColumns.join(', ')}]`,
      {
        available_columns: detected.availableColumns,
        mapping_suggestions: detected.suggestions,
        detected_header_row: detected.headerRowIndex + 1,
      }
    );
  }

  const { headerRowIndex, headersByCol, availableColumns, suggestions } = detected;

  let mapped: ReturnType<typeof mapColumns>;
  try {
    mapped = mapColumns(availableColumns, options.manualMapping);
  } catch (err) {
    if (err instanceof MissingColumnsError) {
      throw new MissingColumnsError(err.message, {
        available_columns: availableColumns,
        mapping_suggestions: suggestions,
        detected_header_row: headerRowIndex + 1,
      });
    }
    throw err;
  }

  const colIndexByName = new Map<string, number>();
  for (const [colIdx, colName] of headersByCol.entries()) {
    colIndexByName.set(colName, colIdx);
  }

  const partColIdx = colIndexByName.get(mapped.mapping.part_number!)!;
  const nameColIdx = colIndexByName.get(mapped.mapping.product_name!)!;
  const mfgColIdx = mapped.mapping.manufacturer
    ? colIndexByName.get(mapped.mapping.manufacturer)
    : undefined;
  const sizeColIdx = mapped.mapping.size
    ? colIndexByName.get(mapped.mapping.size)
    : undefined;

  const candidates: CandidateRecord[] = [];
  for (let r = headerRowIndex + 1; r < aoa.length; r++) {
    const row = aoa[r] ?? [];
    const cleaned = cleanRow(
      row,
      { partColIdx, nameColIdx, mfgColIdx, sizeColIdx },
      r + 1
    );
    if (!cleaned) continue;

    const rawData: Record<string, unknown> = {};
    for (const [colIdx, colName] of headersByCol.entries()) {
      const cellVal = normalizeCellString(row[colIdx]);
      if (cellVal !== '') {
        rawData[colName] = cellVal;
      }
    }

    candidates.push({
      part_number: cleaned.part_number,
      product_name: cleaned.product_name,
      manufacturer: cleaned.manufacturer,
      size: cleaned.size,
      source_row: cleaned.source_row,
      raw_data: rawData,
    });
  }

  if (candidates.length === 0) {
    throw new EmptyFileError('Spreadsheet has headers but contains no product data rows.');
  }

  const validated = validateParsedRecords(candidates);

  // Add row-level warnings for skipped/invalid rows so callers see exact skip reasons in warnings
  const skippedWarnings: ParseWarning[] = [];
  for (const previewRow of validated.preview_rows) {
    if (previewRow.validation_status !== 'INVALID') continue;
    const rowLabel = previewRow.source_row ?? previewRow.row_index;
    const isMissingPartNumber = previewRow.part_number === '';
    skippedWarnings.push({
      code: isMissingPartNumber ? 'MISSING_PART_NUMBER' : 'INVALID_PARSED_ITEM',
      message: isMissingPartNumber
        ? `Row ${rowLabel} skipped: missing part number.`
        : `Row ${rowLabel} skipped: invalid ParsedItem data (${previewRow.validation_messages.join('; ')}).`,
      source_row: previewRow.source_row,
    });
  }

  const warnings: ParseWarning[] = [
    ...mapped.warnings,
    ...skippedWarnings,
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
    invalid_items:
      validated.validation_errors.length > 0
        ? validated.preview_rows.filter((r) => r.validation_status === 'INVALID').length
        : 0,
  };
}
