import fs from 'node:fs';
import { PDFParse } from 'pdf-parse';
import {
  EmptyFileError,
  MalformedFileError,
  ParseResult,
  ParserFileInput,
  ParseWarning,
} from './types.js';
import { CandidateRecord, normalizeCellString, validateParsedRecords } from './validation.js';

const KNOWN_MANUFACTURERS = [
  'Rockwell Automation',
  'Schneider Electric',
  'Mitsubishi Electric',
  'AutomationDirect',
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
  /^page\s+\d+(\s*(of|\/)\s*\d+)?$/i,
  /^\d+\s*(of|\/)\s*\d+$/i,
  /\|\s*page\s+\d+(\s+of\s+\d+)?$/i,
  /^[-=_*•·]{2,}$/,
  /^persynx industrial product catalog(\s*\(continued\))?$/i,
  /^benchmark procurement specification sheet/i,
  /^generated\s+(on|by)\b/i,
  /^confidential\b/i,
  /^for the latest prices/i,
  /^www\.[a-z0-9.-]+\.[a-z]{2,}/i,
  /^https?:\/\//i,
];

// Single-token part number (allows internal commas like PUN-H-8X1,25-SW, forbids trailing punctuation)
const SINGLE_TOKEN_PART_RE =
  /^(?=[A-Z0-9\-_/,.]*\d)[A-Z0-9][A-Z0-9\-_/,.]{0,30}[A-Z0-9]$/i;

// Multi-token space-separated part number inside a table cell (e.g. "3205 A", "NU 205 ECP", "6205 2RSH", "22210 E", "dsbc 50 100 ppva n3")
const MULTI_TOKEN_PART_RE =
  /^(?=[A-Z0-9\-_/,. \t]*\d)[A-Z0-9][A-Z0-9\-_/,.\s]{1,38}[A-Z0-9]$/i;

const UNIT_SUFFIX_RE =
  /^(?:\d+(?:[.,\-/]\d+)*)(?:mm2|mm|cm|m|ft|in|inch|hz|khz|mhz|ghz|v|vdc|vac|mv|a|ma|kw|w|bit|bits|pin|pins|channel|channels|pole|poles|wire|wires|port|ports|k|kbps|mbps|bps|baud|um|bar|mbar|psi|ohm|db|ms|us|ns|g|kg|lb|oz|pt|vac)$/i;

const STANDARD_OR_INTERFACE_RE =
  /^(?:IEC|EN|UL|CSA|ISO|IEEE|ANSI|NEMA|NFPA|DIN|ROHS)[-_]?\d|^RJ\d{2}$|^RS[-_]?\d{3}$|^CAT\d[A-Z]?$|^DB\d{1,2}$|^M\d{1,2}$|^8P8C$|^USB\d?(?:\.\d)?$/i;

const PHONE_OR_DATE_OR_VERSION_RE =
  /^(?:1-\d{3}-\d{3}-\d{4}|\d{4}-\d{2}-\d{2}|v\d+\.\d+(?:\.\d+)?|\d+(?:\.\d+)?\/\d+(?:\.\d+)?|\d+-\d+)$/i;

const PRICE_ONLY_RE = /^(?:USD|EUR|GBP|CAD|\$|€|£)\s*\d+(?:,\d{3})*(?:\.\d{2})?$/i;

const SIZE_ANCHOR_RE =
  /(?:\b\d+(?:[.,x×/-]\d+)*\s*(?:mm2|mm|cm|m|in|inch|ft|V|VDC|VAC|mV|A|mA|kW|W|Hz|kHz|GHz|bar|mbar|psi|MPa|kPa|NPT|BSP|PT|um|µm|kg|g|L|ml|rpm)\b|\b(?:DN|PN|IP|M|G|R|Size)\s*\d+(?:\/\d+)?\b|\d+V\s*(?:DC|AC))/i;

const PDF_PARSE_PARAMS = {
  cellSeparator: '\t',
  cellThreshold: 4,
  lineEnforce: true,
} as const;

interface ExtractedPdfPage {
  num: number;
  text: string;
}

interface FlatLine {
  text: string;
  normalized: string;
  pageNum: number;
  lineNum: number;
}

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

function isLikelyPartNumber(rawToken: string, fromDelimitedColumn = false): boolean {
  const token = rawToken.replace(/\s+/g, ' ').trim();
  if (!token) return false;
  if (UNIT_SUFFIX_RE.test(token)) return false;
  if (STANDARD_OR_INTERFACE_RE.test(token)) return false;
  if (PHONE_OR_DATE_OR_VERSION_RE.test(token)) return false;
  if (PRICE_ONLY_RE.test(token)) return false;

  if (token.includes(' ')) {
    if (!fromDelimitedColumn) return false;
    const subTokens = token.split(' ');
    if (subTokens.length < 2 || subTokens.length > 5) return false;
    if (!MULTI_TOKEN_PART_RE.test(token)) return false;
    if (!/\d/.test(token)) return false;
    // Every sub-token in a space-separated SKU must be a compact code segment (<= 6 chars or digit/hyphenated)
    if (
      subTokens.some(
        (seg) =>
          seg.length > 6 && !/^(?=[A-Z0-9\-_/,]*\d)[A-Z0-9\-_/,]+$/i.test(seg)
      )
    ) {
      return false;
    }
    return true;
  }

  if (!SINGLE_TOKEN_PART_RE.test(token)) return false;
  // Reject English/marketing prose words with >= 3 consecutive lowercase letters (e.g., Productivity2000, 4-channel, 11-pin)
  if (/[a-z]{3,}/.test(token)) return false;
  // Must contain at least one letter (avoid bare pure numbers unless >= 5 digits like Phoenix Contact 2904600)
  const hasLetter = /[A-Z]/i.test(token);
  if (!hasLetter && !/^\d{5,12}$/.test(token)) return false;
  return true;
}

function isMeaningfulProductName(text: string): boolean {
  const cleaned = normalizeCellString(text);
  if (!cleaned || cleaned.length < 3) return false;
  if (PRICE_ONLY_RE.test(cleaned)) return false;
  if (/^[\d\s.,+\-*/()%$€£]+$/.test(cleaned)) return false;
  if (/^(?:n\/a|na|none|null|-+|node\s*\d+|ch\d+)$/i.test(cleaned)) return false;
  if (/^\d+(?:\s+\d+)*\s+[A-Z0-9]{1,4}-[A-Z0-9-]+/i.test(cleaned)) return false;

  const descriptiveWords = cleaned
    .split(/[\s,;()]+/)
    .filter((w) => /^[a-zA-Z-]{3,}$/.test(w) && !isLikelyPartNumber(w));
  if (descriptiveWords.length === 0) return false;

  const tokens = cleaned.split(/\s+/);
  if (tokens.length <= 2 && tokens.every((t) => isLikelyPartNumber(t))) {
    return false;
  }
  return true;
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

/**
 * Extracts text page-by-page using the public `PDFParse.getText()` API.
 */
async function extractPdfPages(parser: PDFParse): Promise<ExtractedPdfPage[]> {
  const textResult = await parser.getText(PDF_PARSE_PARAMS);
  const rawPages = textResult.pages ?? [];
  return rawPages.map((p) => ({
    num: p.num,
    text: p.text ?? '',
  }));
}

/**
 * Cleans extracted PDF lines page-by-page: removes repeated headers/footers across
 * pages 2+, page numbers, URLs, and blank lines while preserving exact
 * 1-based page and line numbers.
 */
function cleanPdfLines(pages: ExtractedPdfPage[]): FlatLine[] {
  // Detect edge header/footer lines repeated identically across multiple pages
  const pageLineCounts = new Map<string, Set<number>>();
  if (pages.length >= 2) {
    for (const page of pages) {
      const rawLines = page.text.split(/\r?\n/);
      rawLines.forEach((raw, idx) => {
        const norm = normalizeCellString(raw);
        if (!norm) return;
        const isEdge = idx <= 3 || idx >= rawLines.length - 3;
        if (isEdge) {
          const seenPages = pageLineCounts.get(norm) ?? new Set<number>();
          seenPages.add(page.num);
          pageLineCounts.set(norm, seenPages);
        }
      });
    }
  }

  const repeatedEdgeLines = new Set<string>();
  for (const [lineText, pageSet] of pageLineCounts.entries()) {
    if (pageSet.size >= 2) {
      repeatedEdgeLines.add(lineText);
    }
  }

  const flatLines: FlatLine[] = [];
  for (const page of pages) {
    const lines = page.text.split(/\r?\n/);
    lines.forEach((raw, idx) => {
      const preserved = raw.replace(/\r/g, '').trim();
      const normalized = normalizeCellString(preserved);
      if (!normalized) return;
      if (isHeaderOrNoiseLine(normalized)) return;
      // Preserve first-page title lines (e.g., datasheet title on page 1) while stripping repeated running headers on pages 2+
      if (page.num > 1 && repeatedEdgeLines.has(normalized)) return;

      flatLines.push({
        text: preserved,
        normalized,
        pageNum: page.num,
        lineNum: idx + 1,
      });
    });
  }

  return flatLines;
}

function extractSizeFromCardLines(lines: string[]): string | undefined {
  for (const line of lines) {
    if (/www\.[a-z0-9.-]+|https?:\/\//i.test(line)) continue;
    const match = SIZE_ANCHOR_RE.exec(line);
    if (match) {
      const clause =
        line.length <= 120
          ? line
          : line.slice(Math.max(0, match.index - 20), match.index + 80).trim();
      return normalizeCellString(clause);
    }
  }
  return undefined;
}

function parseCatalogCardAt(
  flatLines: FlatLine[],
  startIdx: number
): { record: CandidateRecord; consumedLines: number } | null {
  const entry = flatLines[startIdx];
  const delimited = splitDelimitedLine(entry.text);
  const firstTokenRaw = delimited
    ? delimited[0].replace(/^\d{1,3}[.)]\s+/, '').trim()
    : entry.normalized.split(/\s+/)[0] ?? '';

  if (!isLikelyPartNumber(firstTokenRaw, Boolean(delimited))) {
    return null;
  }

  const remainderAfterPart = delimited
    ? delimited.slice(1).join(' ').trim()
    : entry.normalized.slice(firstTokenRaw.length).trim();

  const isHeaderOnlyOrPriced =
    remainderAfterPart === '' || PRICE_ONLY_RE.test(remainderAfterPart);

  if (!isHeaderOnlyOrPriced) {
    return null;
  }

  const lookahead: FlatLine[] = [];
  for (let i = startIdx + 1; i < Math.min(flatLines.length, startIdx + 6); i++) {
    const next = flatLines[i];
    if (next.pageNum !== entry.pageNum) break;
    const nextFirst = next.normalized.split(/\s+/)[0] ?? '';
    if (isLikelyPartNumber(nextFirst)) break;
    if (/^(accessories|general specifications|wiring|status indicators)$/i.test(next.normalized)) {
      break;
    }
    lookahead.push(next);
  }

  if (lookahead.length === 0) {
    return null;
  }

  let titleCandidate = lookahead[0].normalized;
  let descriptionStartIdx = 1;

  if (
    startIdx > 0 &&
    flatLines[startIdx - 1].pageNum === entry.pageNum &&
    new RegExp(`^the\\s+${escapeRegex(firstTokenRaw)}\\b`, 'i').test(titleCandidate)
  ) {
    const prevTitle = flatLines[startIdx - 1].normalized;
    const prevFirst = prevTitle.split(/\s+/)[0] ?? '';
    if (
      !isLikelyPartNumber(prevFirst) &&
      prevTitle.split(/\s+/).length <= 6 &&
      isMeaningfulProductName(prevTitle)
    ) {
      titleCandidate = prevTitle;
      descriptionStartIdx = 0;
    }
  } else if (
    lookahead.length > 1 &&
    lookahead[1].normalized.split(/\s+/).length <= 4 &&
    /^[A-Z0-9]/.test(lookahead[1].normalized) &&
    !/[.;:]$/.test(titleCandidate) &&
    !SIZE_ANCHOR_RE.test(lookahead[1].normalized)
  ) {
    titleCandidate = `${titleCandidate} ${lookahead[1].normalized}`;
    descriptionStartIdx = 2;
  }

  if (!isMeaningfulProductName(titleCandidate)) {
    return null;
  }

  if (/^[a-z]/.test(titleCandidate) && titleCandidate.split(/\s+/).length > 10) {
    return null;
  }

  const descriptionLines = lookahead.slice(descriptionStartIdx, 4).map((l) => l.normalized);
  const combinedCardText = [titleCandidate, ...descriptionLines].join(' ');
  const mfgMatch = findManufacturerInText(combinedCardText);
  const size = extractSizeFromCardLines(descriptionLines);
  const sourceRef = `page ${entry.pageNum}, line ${entry.lineNum}`;

  return {
    record: {
      part_number: firstTokenRaw,
      product_name: titleCandidate,
      manufacturer: mfgMatch?.manufacturer,
      size,
      source_row: entry.pageNum,
      source_ref: sourceRef,
      raw_data: {
        raw_line: entry.normalized,
        card_lines: lookahead.map((l) => l.normalized),
      },
      row_warnings: [
        {
          code: 'PDF_CATALOG_CARD_EXTRACTED',
          message: `Extracted multi-line catalog card for "${firstTokenRaw}" at ${sourceRef}; verify title and specifications.`,
          source_row: entry.pageNum,
          source_ref: sourceRef,
        },
      ],
    },
    consumedLines: 1 + lookahead.length,
  };
}

/**
 * Fallback prefix matcher for single-space lines where a space-separated SKU precedes
 * a capitalized product name (e.g. "3205 A Double...", "NU 205 ECP Single...",
 * "6205 2RSH Deep...", "22210 E Spherical...", "dsbc 50 100 ppva n3 ISO...").
 */
function extractSingleSpaceLeadingPart(stripped: string): {
  partNumber: string;
  rest: string;
} | null {
  // Pattern 1: Lowercase hyphenless variant followed by uppercase-starting product name
  const lowerMatch =
    /^([a-z]{2,6}(?:\s+[a-z0-9]{1,6}){1,4})\s+([A-Z][A-Za-z0-9-]*\s+.+)$/.exec(stripped);
  if (lowerMatch && /\d/.test(lowerMatch[1])) {
    return { partNumber: lowerMatch[1], rest: lowerMatch[2] };
  }

  // Pattern 2: Compact uppercase/numeric code segments (e.g. "NU 205 ECP", "3205 A", "6205 2RSH", "22210 E")
  const tokens = stripped.split(/\s+/);
  if (tokens.length >= 3) {
    for (const candidateCount of [3, 2]) {
      if (tokens.length <= candidateCount) continue;
      const prefixTokens = tokens.slice(0, candidateCount);
      const isCompactCodeSeg = (t: string) =>
        /^(?:[A-Z]{1,4}|\d{3,6}|\d{1,3}[A-Z]{1,4}|[A-Z]{1,3}\d{1,4})$/.test(t);
      if (
        prefixTokens.every(isCompactCodeSeg) &&
        prefixTokens.some((t) => /\d/.test(t))
      ) {
        const candidate = prefixTokens.join(' ');
        const remainder = tokens.slice(candidateCount).join(' ');
        if (isLikelyPartNumber(candidate, true) && isMeaningfulProductName(remainder)) {
          return { partNumber: candidate, rest: remainder };
        }
      }
    }
  }

  return null;
}

function parseSingleLineRecord(
  rawLine: string,
  pageNum: number,
  lineNum: number
): CandidateRecord | null {
  const preservedLine = rawLine.replace(/\r/g, '').trim();
  const line = normalizeCellString(preservedLine);
  if (!line || isHeaderOrNoiseLine(line)) {
    return null;
  }

  const sourceRef = `page ${pageNum}, line ${lineNum}`;
  const rowWarnings: ParseWarning[] = [];

  // 1. Check delimited tabular lines (tab, pipe, or 2+ spaces)
  const delimited = splitDelimitedLine(preservedLine);
  if (delimited && delimited.length >= 2) {
    const [col0, col1, col2] = delimited;
    const cleanedPart = col0.replace(/^\d{1,3}[.)]\s+/, '').trim();
    if (isLikelyPartNumber(cleanedPart, true)) {
      const nonPriceCols = delimited.slice(1).filter((c) => !PRICE_ONLY_RE.test(c));
      if (nonPriceCols.length === 0) return null;

      if (delimited.length >= 4 && isMeaningfulProductName(col1)) {
        return {
          part_number: cleanedPart,
          product_name: normalizeCellString(col1),
          manufacturer: isMeaningfulProductName(col2) ? normalizeCellString(col2) : undefined,
          size: normalizeCellString(delimited.slice(3).join(' ')) || undefined,
          source_row: pageNum,
          source_ref: sourceRef,
          raw_data: { raw_line: line },
        };
      }
      if (delimited.length === 3 && isMeaningfulProductName(col1)) {
        const mfgMatch = findManufacturerInText(col2);
        if (mfgMatch && mfgMatch.index === 0 && mfgMatch.length === col2.trim().length) {
          return {
            part_number: cleanedPart,
            product_name: normalizeCellString(col1),
            manufacturer: mfgMatch.manufacturer,
            size: undefined,
            source_row: pageNum,
            source_ref: sourceRef,
            raw_data: { raw_line: line },
          };
        }
        if (mfgMatch) {
          const tailSize = normalizeCellString(
            col2.slice(mfgMatch.index + mfgMatch.length)
          );
          return {
            part_number: cleanedPart,
            product_name: normalizeCellString(col1),
            manufacturer: mfgMatch.manufacturer,
            size: tailSize || undefined,
            source_row: pageNum,
            source_ref: sourceRef,
            raw_data: { raw_line: line },
          };
        }
        return {
          part_number: cleanedPart,
          product_name: normalizeCellString(col1),
          manufacturer: undefined,
          size: normalizeCellString(col2) || undefined,
          source_row: pageNum,
          source_ref: sourceRef,
          raw_data: { raw_line: line },
        };
      }

      const combinedRest = nonPriceCols.join(' ');
      if (!isMeaningfulProductName(combinedRest)) {
        return null;
      }

      const mfgMatch = findManufacturerInText(combinedRest);
      if (mfgMatch) {
        const namePart = combinedRest.slice(0, mfgMatch.index).trim();
        const sizePart = combinedRest.slice(mfgMatch.index + mfgMatch.length).trim();
        if (!isMeaningfulProductName(namePart)) return null;
        return {
          part_number: cleanedPart,
          product_name: namePart,
          manufacturer: mfgMatch.manufacturer,
          size: sizePart || undefined,
          source_row: pageNum,
          source_ref: sourceRef,
          raw_data: { raw_line: line },
        };
      }

      return {
        part_number: cleanedPart,
        product_name: combinedRest,
        source_row: pageNum,
        source_ref: sourceRef,
        raw_data: { raw_line: line },
      };
    }

    // Delimited table row with missing/invalid part_number (flag with page & line warning)
    const nonPriceCols = delimited.slice(1).filter((c) => !PRICE_ONLY_RE.test(c));
    if (
      delimited.length >= 3 &&
      nonPriceCols.length >= 2 &&
      isMeaningfulProductName(col1) &&
      (findManufacturerInText(col2) || SIZE_ANCHOR_RE.test(delimited.slice(2).join(' ')))
    ) {
      const mfgMatch = findManufacturerInText(col2);
      const sizeCol = delimited.length >= 4 ? delimited.slice(3).join(' ') : '';
      rowWarnings.push({
        code: 'PDF_MISSING_PART_NUMBER',
        message: `Could not identify a valid part_number on ${sourceRef}; flagged for validation.`,
        source_row: pageNum,
        source_ref: sourceRef,
        raw_text: line,
      });
      return {
        part_number: '',
        product_name: normalizeCellString(col1),
        manufacturer: mfgMatch?.manufacturer,
        size: normalizeCellString(sizeCol) || undefined,
        source_row: pageNum,
        source_ref: sourceRef,
        raw_data: { raw_line: line },
        row_warnings: rowWarnings,
      };
    }
  }

  // 2. Single-space extraction (handles multi-token SKUs and single-token SKUs)
  const stripped = line.replace(/^\d{1,3}[.)]\s+/, '').trim();
  const multiTokenLead = extractSingleSpaceLeadingPart(stripped);

  let firstToken: string;
  let rest: string;
  if (multiTokenLead) {
    firstToken = multiTokenLead.partNumber;
    rest = multiTokenLead.rest;
  } else {
    const firstSpaceIdx = stripped.search(/\s/);
    if (firstSpaceIdx <= 0) {
      return null;
    }
    firstToken = stripped.slice(0, firstSpaceIdx).trim();
    rest = stripped.slice(firstSpaceIdx).trim();

    if (!isLikelyPartNumber(firstToken)) {
      const mfgInUnmatched = findManufacturerInText(stripped);
      if (mfgInUnmatched && SIZE_ANCHOR_RE.test(stripped)) {
        const productName = stripped.slice(0, mfgInUnmatched.index).trim();
        const size = stripped.slice(mfgInUnmatched.index + mfgInUnmatched.length).trim();
        if (isMeaningfulProductName(productName)) {
          rowWarnings.push({
            code: 'PDF_MISSING_PART_NUMBER',
            message: `Could not identify a valid part_number on ${sourceRef}; flagged for validation.`,
            source_row: pageNum,
            source_ref: sourceRef,
            raw_text: line,
          });
          return {
            part_number: '',
            product_name: productName,
            manufacturer: mfgInUnmatched.manufacturer,
            size: size || undefined,
            source_row: pageNum,
            source_ref: sourceRef,
            raw_data: { raw_line: line },
            row_warnings: rowWarnings,
          };
        }
      }
      return null;
    }
  }

  if (PRICE_ONLY_RE.test(rest) || !isMeaningfulProductName(rest)) {
    return null;
  }

  const mfgMatch = findManufacturerInText(rest);
  if (mfgMatch) {
    const productName = rest.slice(0, mfgMatch.index).trim();
    const size = rest.slice(mfgMatch.index + mfgMatch.length).trim();

    if (!isMeaningfulProductName(productName)) {
      return null;
    }

    return {
      part_number: firstToken,
      product_name: productName,
      manufacturer: mfgMatch.manufacturer,
      size: size || undefined,
      source_row: pageNum,
      source_ref: sourceRef,
      raw_data: { raw_line: line },
      row_warnings: rowWarnings,
    };
  }

  // 3. Fallback heuristic when manufacturer is not in the known dictionary
  const sizeMatch = SIZE_ANCHOR_RE.exec(rest);
  if (sizeMatch && sizeMatch.index > 0) {
    let productName = rest.slice(0, sizeMatch.index).trim();
    let size = rest.slice(sizeMatch.index).trim();

    if (productName.endsWith('(') && size.endsWith(')')) {
      productName = rest;
      size = '';
    }

    if (!isMeaningfulProductName(productName)) {
      return null;
    }

    rowWarnings.push({
      code: 'PDF_LOW_CONFIDENCE_MANUFACTURER',
      message: `No known manufacturer detected on ${sourceRef} for "${firstToken}"; manufacturer left blank rather than guessed.`,
      source_row: pageNum,
      source_ref: sourceRef,
      raw_text: line,
    });

    return {
      part_number: firstToken,
      product_name: productName,
      manufacturer: undefined,
      size: size || undefined,
      source_row: pageNum,
      source_ref: sourceRef,
      raw_data: { raw_line: line },
      row_warnings: rowWarnings,
    };
  }

  rowWarnings.push({
    code: 'PDF_UNCERTAIN_RECORD',
    message: `Uncertain PDF column split on ${sourceRef} for "${firstToken}"; review product name, manufacturer, and size.`,
    source_row: pageNum,
    source_ref: sourceRef,
    raw_text: line,
  });

  return {
    part_number: firstToken,
    product_name: rest,
    manufacturer: undefined,
    size: undefined,
    source_row: pageNum,
    source_ref: sourceRef,
    raw_data: { raw_line: line },
    row_warnings: rowWarnings,
  };
}

/**
 * Attempts to merge a wrapped continuation line into the preceding parsed row
 * instead of discarding it or treating it as a new product.
 */
function tryMergeContinuationLine(
  prev: CandidateRecord,
  entry: FlatLine,
  parserWarnings: ParseWarning[]
): boolean {
  if (prev.source_row !== entry.pageNum) return false;
  if (/www\.[a-z0-9.-]+|https?:\/\//i.test(entry.normalized)) return false;

  const firstWord = entry.normalized.split(/\s+/)[0] ?? '';
  if (isLikelyPartNumber(firstWord)) return false;
  if (findManufacturerInText(entry.normalized)) return false;

  const isDelimited = splitDelimitedLine(entry.text);
  if (isDelimited && isDelimited.length >= 3) return false;

  // Case 1: Wrapped specification / size line (fills empty size or appends wrapped size segment)
  if (entry.normalized.length <= 80 && SIZE_ANCHOR_RE.test(entry.normalized)) {
    if (prev.manufacturer && !prev.size) {
      prev.size = entry.normalized;
      parserWarnings.push({
        code: 'PDF_CONTINUATION_MERGED',
        message: `Merged wrapped specification line "${entry.normalized}" into preceding record "${prev.part_number}".`,
        source_row: prev.source_row,
        source_ref: prev.source_ref,
        raw_text: entry.normalized,
      });
      return true;
    }
    if (prev.size && typeof prev.size === 'string' && prev.size.length + entry.normalized.length <= 120) {
      prev.size = `${prev.size} ${entry.normalized}`;
      parserWarnings.push({
        code: 'PDF_CONTINUATION_MERGED',
        message: `Appended wrapped specification line "${entry.normalized}" to preceding record "${prev.part_number}".`,
        source_row: prev.source_row,
        source_ref: prev.source_ref,
        raw_text: entry.normalized,
      });
      return true;
    }
  }

  // Case 2: Wrapped product-name continuation line (only for single-line tabular rows, not catalog cards or prose)
  const prevName = String(prev.product_name ?? '');
  const isCatalogCard = prev.row_warnings?.some((w) => w.code === 'PDF_CATALOG_CARD_EXTRACTED');
  const wordCount = entry.normalized.split(/\s+/).length;
  if (
    !isCatalogCard &&
    prevName &&
    wordCount >= 1 &&
    wordCount <= 6 &&
    entry.normalized.length <= 60 &&
    !prev.size &&
    !prev.manufacturer &&
    isMeaningfulProductName(entry.normalized) &&
    !/[.;:!?]$/.test(prevName)
  ) {
    prev.product_name = `${prevName} ${entry.normalized}`;
    parserWarnings.push({
      code: 'PDF_CONTINUATION_MERGED',
      message: `Merged wrapped product-name line "${entry.normalized}" into preceding record "${prev.part_number}".`,
      source_row: prev.source_row,
      source_ref: prev.source_ref,
      raw_text: entry.normalized,
    });
    return true;
  }

  return false;
}

function tryParseKeyValueBlocks(lines: FlatLine[]): CandidateRecord[] {
  const records: CandidateRecord[] = [];
  let current: Partial<CandidateRecord> | null = null;
  let startPage = 1;
  let startRef = '';

  const flush = () => {
    if (current && (current.part_number || current.product_name)) {
      records.push({
        part_number: current.part_number ?? '',
        product_name: current.product_name ?? '',
        manufacturer: current.manufacturer,
        size: current.size,
        source_row: startPage,
        source_ref: startRef,
        raw_data: { ...current },
      });
    }
    current = null;
  };

  for (const entry of lines) {
    const kvMatch =
      /^(part\s*(?:number|no\.?|#)|sku|item\s*code|product\s*name|description|manufacturer|brand|size|spec(?:ification)?)\s*[:\-]\s*(.+)$/i.exec(
        entry.normalized
      );
    if (!kvMatch) continue;

    const key = kvMatch[1].toLowerCase();
    const val = normalizeCellString(kvMatch[2]);

    if (/^(part|sku|item)/.test(key)) {
      flush();
      current = { part_number: val };
      startPage = entry.pageNum;
      startRef = `page ${entry.pageNum}, line ${entry.lineNum}`;
    } else if (!current) {
      current = {};
      startPage = entry.pageNum;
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
    throw new MalformedFileError(
      'The uploaded file is not a valid PDF document (missing %PDF- header).'
    );
  }

  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  let pages: ExtractedPdfPage[];
  try {
    pages = await extractPdfPages(parser);
  } catch (err) {
    throw new MalformedFileError(
      `Unable to parse PDF document: ${err instanceof Error ? err.message : 'corrupt PDF stream'}`
    );
  } finally {
    await parser.destroy().catch(() => undefined);
  }

  if (pages.length === 0 || pages.every((p) => !p.text || p.text.trim() === '')) {
    throw new EmptyFileError(
      'The PDF contains no extractable text (it may be empty or an OCR-needed scanned image).'
    );
  }

  const flatLines = cleanPdfLines(pages);
  if (flatLines.length === 0) {
    throw new EmptyFileError(
      'The PDF contains no extractable product text after removing headers, footers, and blank lines.'
    );
  }

  const kvCandidates = tryParseKeyValueBlocks(flatLines);
  const candidates: CandidateRecord[] = [];
  const parserWarnings: ParseWarning[] = [];

  if (kvCandidates.length > 0) {
    candidates.push(...kvCandidates);
  } else {
    let i = 0;
    while (i < flatLines.length) {
      const cardMatch = parseCatalogCardAt(flatLines, i);
      if (cardMatch) {
        candidates.push(cardMatch.record);
        i += cardMatch.consumedLines;
        continue;
      }

      const entry = flatLines[i];
      const parsed = parseSingleLineRecord(entry.text, entry.pageNum, entry.lineNum);
      if (parsed) {
        candidates.push(parsed);
      } else if (candidates.length > 0) {
        tryMergeContinuationLine(candidates[candidates.length - 1], entry, parserWarnings);
      }
      i += 1;
    }
  }

  if (candidates.length === 0) {
    throw new EmptyFileError(
      'The PDF contained text, but no structured product records could be identified.'
    );
  }

  const validated = validateParsedRecords(candidates);

  // Ensure every invalid row emits a clear warning referencing its PDF page and line number
  const invalidRowWarnings: ParseWarning[] = [];
  for (const previewRow of validated.preview_rows) {
    if (previewRow.validation_status !== 'INVALID') continue;
    const loc = previewRow.source_ref ?? `page ${previewRow.source_row ?? '?'}, line ${previewRow.row_index}`;
    const alreadyWarned = validated.warnings.some(
      (w) => w.code === 'PDF_MISSING_PART_NUMBER' && w.source_ref === previewRow.source_ref
    );
    if (!alreadyWarned) {
      invalidRowWarnings.push({
        code: 'PDF_INVALID_RECORD',
        message: `Skipped invalid PDF row at ${loc}: ${previewRow.validation_messages.join('; ')}.`,
        source_row: previewRow.source_row,
        source_ref: previewRow.source_ref,
      });
    }
  }

  return {
    file_type: 'pdf',
    items: validated.items,
    preview_rows: validated.preview_rows,
    mapping_suggestions: {},
    available_columns: [],
    detected_header_row: null,
    warnings: [...parserWarnings, ...invalidRowWarnings, ...validated.warnings],
    validation_errors: validated.validation_errors,
    total_items: validated.preview_rows.length,
    valid_items: validated.items.length,
    invalid_items: validated.preview_rows.filter((r) => r.validation_status === 'INVALID')
      .length,
  };
}
