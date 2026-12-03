import fs from 'node:fs';
import { PDFParse } from 'pdf-parse';
import { ParseWarning } from '@persynix/shared';
import {
  EmptyFileError,
  MalformedFileError,
  ParseResult,
  ParserFileInput,
} from './types';
import { CandidateRecord, normalizeCellString, validateParsedRecords } from './validation';

const KNOWN_MANUFACTURERS = [
  'Rockwell Automation',
  'Schneider Electric',
  'Mitsubishi Electric',
  'Phoenix Contact',
  'Endress+Hauser',
  'Pepperl+Fuchs',
  'Bosch Rexroth',
  'Allen-Bradley',
  'Atlas Copco',
  'Weidmuller',
  'Honeywell',
  'Grundfos',
  'Beckhoff',
  'Mitutoyo',
  'Siemens',
  'Yaskawa',
  'Keyence',
  'Emerson',
  'Danfoss',
  'Camozzi',
  'Norgren',
  'Burkert',
  'Bürkert',
  'Balluff',
  'Omron',
  'Festo',
  'Eaton',
  'Parker',
  'Turck',
  'Leuze',
  'Fanuc',
  'Fluke',
  'Timken',
  'SKF',
  'SMC',
  'ABB',
  'Sick',
  'Wago',
  'NSK',
  'FAG',
  'INA',
  'Pilz',
  'Kuka',
].sort((a, b) => b.length - a.length);

const HEADER_LINE_PATTERNS = [
  /^part\s*(number|no\.?|#)?\s+.*(product|name|description)/i,
  /^sku\s+.*(description|name)/i,
  /^item\s*(code|no\.?)?\s+.*(description|manufacturer|brand)/i,
];

const FOOTER_OR_NOISE_PATTERNS = [
  /^page\s+\d+(\s+of\s+\d+)?$/i,
  /\|\s*page\s+\d+\s+of\s+\d+$/i,
  /^[-=_*]{3,}$/,
  /^persynx industrial product catalog(\s*\(continued\))?$/i,
  /^benchmark procurement specification sheet/i,
  /^generated\s+(on|by)\b/i,
  /^confidential\b/i,
];

// Matches realistic industrial part numbers (e.g. 6205-2RS1, 6ES7214-1AG40-0XB0, 2904600, LC1D25M7)
const PART_NUMBER_TOKEN_RE = /^(?=[A-Z0-9\-_/.]*\d)[A-Z0-9][A-Z0-9\-_/.]{2,31}$/i;

const SIZE_ANCHOR_RE =
  /(?:\b\d+(?:[.,x×/-]\d+)*\s*(?:mm2|mm|cm|m|in|inch|ft|V|VDC|VAC|mV|A|mA|kW|W|Hz|kHz|bar|mbar|psi|MPa|kPa|NPT|BSP|PT|um|µm|kg|g|L|ml|rpm)\b|\b(?:DN|PN|IP|M|G|R|Size)\s*\d+(?:\/\d+)?\b|\d+V\s*(?:DC|AC))/i;

function readPdfBuffer(file: ParserFileInput): Buffer {
  if (Buffer.isBuffer(file)) {
    return file;
  }
  if (!fs.existsSync(file)) {
    throw new MalformedFileError(`File not found: ${file}`);
  }
  return fs.readFileSync(file);
}

function isHeaderOrNoiseLine(line: string): boolean {
  if (!line) return true;
  if (HEADER_LINE_PATTERNS.some((re) => re.test(line))) return true;
  if (FOOTER_OR_NOISE_PATTERNS.some((re) => re.test(line))) return true;
  return false;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findManufacturerInText(
  text: string
): { manufacturer: string; index: number; length: number } | null {
  for (const mfg of KNOWN_MANUFACTURERS) {
    const re = new RegExp(`(?:^|\\s)(${escapeRegex(mfg)})(?:\\s|$|[,;])`, 'i');
    const match = re.exec(text);
    if (match && match[1]) {
      const mfgStart = match.index + match[0].indexOf(match[1]);
      return {
        manufacturer: mfg,
        index: mfgStart,
        length: match[1].length,
      };
    }
  }
  return null;
}

function splitDelimitedLine(line: string): string[] | null {
  if (line.includes('\t')) {
    const parts = line.split(/\t+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  if (line.includes('|')) {
    const parts = line.split('|').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  const multiSpace = line.split(/\s{2,}/).map((p) => p.trim()).filter(Boolean);
  if (multiSpace.length >= 2) return multiSpace;
  return null;
}

function parseSingleLineRecord(
  rawLine: string,
  pageNum: number,
  lineIdx: number
): CandidateRecord | null {
  const preservedLine = rawLine.replace(/\r/g, '').trim();
  const line = normalizeCellString(preservedLine);
  if (!line || isHeaderOrNoiseLine(line)) {
    return null;
  }

  const sourceRef = `page ${pageNum}, line ${lineIdx + 1}`;
  const rowWarnings: ParseWarning[] = [];

  // 1. Check delimited tabular lines (tab, pipe, or 2+ spaces) using preserved whitespace
  const delimited = splitDelimitedLine(preservedLine);
  if (delimited && delimited.length >= 2) {
    const [col0, col1, col2, col3] = delimited;
    const cleanedPart = col0.replace(/^\d{1,3}[.)]\s+/, '').trim();
    if (PART_NUMBER_TOKEN_RE.test(cleanedPart)) {
      if (delimited.length >= 4) {
        return {
          part_number: cleanedPart,
          product_name: col1,
          manufacturer: col2,
          size: delimited.slice(3).join(' '),
          source_row: sourceRef,
          raw_data: { raw_line: line },
        };
      }
      if (delimited.length === 3) {
        // Determine whether col2 is manufacturer or size
        const mfgMatch = findManufacturerInText(col2);
        if (mfgMatch) {
          return {
            part_number: cleanedPart,
            product_name: col1,
            manufacturer: mfgMatch.manufacturer,
            size: undefined,
            source_row: sourceRef,
            raw_data: { raw_line: line },
          };
        }
        return {
          part_number: cleanedPart,
          product_name: col1,
          manufacturer: undefined,
          size: col2,
          source_row: sourceRef,
          raw_data: { raw_line: line },
        };
      }
      // delimited.length === 2: try splitting col1 into name / manufacturer / size
      const mfgMatch = findManufacturerInText(col1);
      if (mfgMatch) {
        const namePart = col1.slice(0, mfgMatch.index).trim();
        const sizePart = col1.slice(mfgMatch.index + mfgMatch.length).trim();
        return {
          part_number: cleanedPart,
          product_name: namePart,
          manufacturer: mfgMatch.manufacturer,
          size: sizePart || undefined,
          source_row: sourceRef,
          raw_data: { raw_line: line },
        };
      }
      return {
        part_number: cleanedPart,
        product_name: col1,
        source_row: sourceRef,
        raw_data: { raw_line: line },
      };
    }
  }

  // 2. Single-space tabular extraction
  const stripped = line.replace(/^\d{1,3}[.)]\s+/, '').trim();
  const firstSpaceIdx = stripped.search(/\s/);
  if (firstSpaceIdx <= 0) {
    return null;
  }

  const firstToken = stripped.slice(0, firstSpaceIdx).trim();
  const rest = stripped.slice(firstSpaceIdx).trim();

  if (!PART_NUMBER_TOKEN_RE.test(firstToken)) {
    // Check if the line still contains a known manufacturer and size (likely missing part_number)
    const mfgInUnmatched = findManufacturerInText(stripped);
    if (mfgInUnmatched && SIZE_ANCHOR_RE.test(stripped)) {
      const productName = stripped.slice(0, mfgInUnmatched.index).trim();
      const size = stripped.slice(mfgInUnmatched.index + mfgInUnmatched.length).trim();
      rowWarnings.push({
        code: 'PDF_MISSING_PART_NUMBER',
        message: `Could not identify a valid part_number on ${sourceRef}; flagged for validation.`,
        source_row: sourceRef,
        raw_text: line,
      });
      return {
        part_number: '',
        product_name: productName,
        manufacturer: mfgInUnmatched.manufacturer,
        size: size || undefined,
        source_row: sourceRef,
        raw_data: { raw_line: line },
        row_warnings: rowWarnings,
      };
    }
    return null;
  }

  // Split `rest` using known manufacturer anchor
  const mfgMatch = findManufacturerInText(rest);
  if (mfgMatch) {
    const productName = rest.slice(0, mfgMatch.index).trim();
    const size = rest.slice(mfgMatch.index + mfgMatch.length).trim();

    if (!productName) {
      rowWarnings.push({
        code: 'PDF_MISSING_PRODUCT_NAME',
        message: `Extracted part "${firstToken}" on ${sourceRef}, but product_name could not be separated.`,
        source_row: sourceRef,
        raw_text: line,
      });
    }

    return {
      part_number: firstToken,
      product_name: productName,
      manufacturer: mfgMatch.manufacturer,
      size: size || undefined,
      source_row: sourceRef,
      raw_data: { raw_line: line },
      row_warnings: rowWarnings,
    };
  }

  // 3. Fallback heuristic when manufacturer is not in the known dictionary:
  // Extract size from the right if a clear measurement/spec anchor exists, never invent manufacturer
  const sizeMatch = SIZE_ANCHOR_RE.exec(rest);
  if (sizeMatch && sizeMatch.index > 0) {
    const productName = rest.slice(0, sizeMatch.index).trim();
    const size = rest.slice(sizeMatch.index).trim();
    rowWarnings.push({
      code: 'PDF_LOW_CONFIDENCE_MANUFACTURER',
      message: `No known manufacturer detected on ${sourceRef} for "${firstToken}"; manufacturer left blank rather than guessed.`,
      source_row: sourceRef,
      raw_text: line,
    });
    return {
      part_number: firstToken,
      product_name: productName,
      manufacturer: undefined,
      size: size || undefined,
      source_row: sourceRef,
      raw_data: { raw_line: line },
      row_warnings: rowWarnings,
    };
  }

  rowWarnings.push({
    code: 'PDF_UNCERTAIN_RECORD',
    message: `Uncertain PDF column split on ${sourceRef} for "${firstToken}"; review product name, manufacturer, and size.`,
    source_row: sourceRef,
    raw_text: line,
  });

  return {
    part_number: firstToken,
    product_name: rest,
    manufacturer: undefined,
    size: undefined,
    source_row: sourceRef,
    raw_data: { raw_line: line },
    row_warnings: rowWarnings,
  };
}

function tryParseKeyValueBlocks(
  lines: Array<{ text: string; pageNum: number; lineNum: number }>
): CandidateRecord[] {
  const records: CandidateRecord[] = [];
  let current: Partial<CandidateRecord> | null = null;
  let startRef = '';

  const flush = () => {
    if (current && (current.part_number || current.product_name)) {
      records.push({
        part_number: current.part_number ?? '',
        product_name: current.product_name ?? '',
        manufacturer: current.manufacturer,
        size: current.size,
        source_row: startRef,
        raw_data: { ...current },
      });
    }
    current = null;
  };

  for (const entry of lines) {
    const kvMatch =
      /^(part\s*(?:number|no\.?|#)|sku|item\s*code|product\s*name|description|manufacturer|brand|size|spec(?:ification)?)\s*[:\-]\s*(.+)$/i.exec(
        entry.text
      );
    if (!kvMatch) continue;

    const key = kvMatch[1].toLowerCase();
    const val = normalizeCellString(kvMatch[2]);

    if (/^(part|sku|item)/.test(key)) {
      flush();
      current = { part_number: val };
      startRef = `page ${entry.pageNum}, line ${entry.lineNum}`;
    } else if (!current) {
      current = {};
      startRef = `page ${entry.pageNum}, line ${entry.lineNum}`;
    }

    if (/^(product|description)/.test(key)) {
      current.product_name = val;
    } else if (/^(manufacturer|brand)/.test(key)) {
      current.manufacturer = val;
    } else if (/^(size|spec)/.test(key)) {
      current.size = val;
    }
  }
  flush();
  return records;
}

export async function parsePdf(file: ParserFileInput): Promise<ParseResult> {
  const buffer = readPdfBuffer(file);
  if (!buffer || buffer.length === 0) {
    throw new EmptyFileError('The PDF file is empty (0 bytes).');
  }

  const headerSnippet = buffer.subarray(0, 1024).toString('latin1');
  if (!headerSnippet.includes('%PDF-')) {
    throw new MalformedFileError('The uploaded file is not a valid PDF document (missing %PDF- header).');
  }

  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  let textResult;
  try {
    textResult = await parser.getText({
      cellSeparator: '\t',
      cellThreshold: 4,
      lineEnforce: true,
    });
  } catch (err) {
    throw new MalformedFileError(
      `Unable to parse PDF document: ${err instanceof Error ? err.message : 'corrupt PDF stream'}`
    );
  } finally {
    await parser.destroy().catch(() => undefined);
  }

  const pages = textResult.pages ?? [];
  const allTrimmedText = (textResult.text ?? '').trim();
  if (!allTrimmedText || pages.every((p) => !p.text || p.text.trim() === '')) {
    throw new EmptyFileError(
      'The PDF contains no extractable text (it may be empty or an OCR-needed scanned image).'
    );
  }

  const flatLines: Array<{ text: string; pageNum: number; lineNum: number }> = [];
  for (const page of pages) {
    const lines = page.text.split(/\r?\n/);
    lines.forEach((raw, idx) => {
      const preserved = raw.replace(/\r/g, '').trim();
      const cleaned = normalizeCellString(preserved);
      if (cleaned && !isHeaderOrNoiseLine(cleaned)) {
        flatLines.push({ text: preserved, pageNum: page.num, lineNum: idx + 1 });
      }
    });
  }

  // First check if document uses Key: Value block format
  const kvCandidates = tryParseKeyValueBlocks(flatLines);
  const candidates: CandidateRecord[] = [];
  const parserWarnings: ParseWarning[] = [];

  if (kvCandidates.length > 0) {
    candidates.push(...kvCandidates);
  } else {
    for (const entry of flatLines) {
      const parsed = parseSingleLineRecord(entry.text, entry.pageNum, entry.lineNum - 1);
      if (parsed) {
        candidates.push(parsed);
      } else if (candidates.length > 0) {
        // Heuristic: check if this line is a wrapped continuation of the previous record
        const prev = candidates[candidates.length - 1];
        const looksLikeContinuation =
          !PART_NUMBER_TOKEN_RE.test(entry.text.split(/\s+/)[0] ?? '') &&
          entry.text.length <= 80 &&
          (SIZE_ANCHOR_RE.test(entry.text) || /^[a-z0-9(]/i.test(entry.text));

        if (looksLikeContinuation && prev.manufacturer && !prev.size) {
          prev.size = entry.text;
          parserWarnings.push({
            code: 'PDF_CONTINUATION_MERGED',
            message: `Merged wrapped specification line "${entry.text}" into preceding record "${prev.part_number}".`,
            source_row: prev.source_row,
            raw_text: entry.text,
          });
        } else {
          parserWarnings.push({
            code: 'PDF_UNPARSED_LINE',
            message: `Skipped unparsed line at page ${entry.pageNum}, line ${entry.lineNum}: "${entry.text}"`,
            source_row: `page ${entry.pageNum}, line ${entry.lineNum}`,
            raw_text: entry.text,
          });
        }
      }
    }
  }

  if (candidates.length === 0) {
    throw new EmptyFileError(
      'The PDF contained text, but no structured product records could be identified.'
    );
  }

  const validated = validateParsedRecords(candidates);

  return {
    file_type: 'pdf',
    items: validated.items,
    preview_rows: validated.preview_rows,
    mapping_suggestions: {},
    available_columns: [],
    detected_header_row: null,
    warnings: [...parserWarnings, ...validated.warnings],
    validation_errors: validated.validation_errors,
    total_items: validated.preview_rows.length,
    valid_items: validated.items.length,
    invalid_items: validated.preview_rows.filter((r) => r.validation_status === 'INVALID')
      .length,
  };
}
