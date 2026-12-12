export interface TrimmablePage {
  url?: string;
  finalUrl?: string;
  title?: string | null;
  text: string;
  jsonLd?: unknown[];
  meta?: Record<string, string>;
}

export interface TrimForPromptOptions {
  maxChars?: number;
  partNumber?: string;
  contextLines?: number;
}

const DEFAULT_MAX_CHARS = 12_000;
const DEFAULT_CONTEXT_LINES = 2;

const BOILERPLATE_PATTERNS: readonly RegExp[] = [
  /\b(we use cookies|cookie policy|cookie settings|cookie preferences|accept all cookies|accept cookies|reject cookies|manage cookies|necessary cookies|analytics cookies|privacy preferences)\b/i,
  /\b(subscribe to our newsletter|sign up for our newsletter|newsletter signup|join our mailing list|enter your email address|subscribe for updates|get the latest updates)\b/i,
  /\b(add to cart|view cart|shopping cart|shopping bag|proceed to checkout|add to wishlist|wish list|compare products)\b/i,
  /^(my account|sign in|log in|create account|forgot password|skip to main content|skip to content)$/i,
  /^(?:©|\(c\)|copyright\b|all rights reserved\.?|privacy policy|terms of use|terms and conditions|cookie notice|sitemap|follow us\b)/i,
];

const LABEL_VALUE_RE = /^([A-Za-z0-9][A-Za-z0-9\s()/%.,_-]{1,60}):\s+(.+)$/;
const URL_PREFIX_RE = /^https?:\/\//i;
const NUMBER_UNIT_RE =
  /(?:\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m|um|µm|in|inch|inches|kg|g|lb|lbs|oz|kN|N|VDC|VAC|V|mV|kV|mA|A|kW|W|VA|MHz|kHz|Hz|MPa|kPa|Pa|bar|psi|rpm|r\/min|°C|°F|C|F|K|L\/min|ml)\b|\bIP\d{2}\b|\bAWG\s*\d+\b)/i;

const PRODUCT_JSONLD_KEYS: readonly string[] = [
  'name',
  'sku',
  'mpn',
  'gtin',
  'gtin13',
  'gtin14',
  'model',
  'category',
  'brand',
  'manufacturer',
  'material',
  'weight',
  'width',
  'height',
  'depth',
  'color',
  'description',
];

function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizePartToken(value: string): string {
  return value.toUpperCase().replace(/[\s-]+/g, '');
}

function containsRequestedPartNumber(line: string, partNumber?: string): boolean {
  const trimmedPart = partNumber?.trim();
  if (!trimmedPart) {
    return false;
  }

  const lowerLine = line.toLowerCase();
  if (lowerLine.includes(trimmedPart.toLowerCase())) {
    return true;
  }

  const normalizedPart = normalizePartToken(trimmedPart);
  if (normalizedPart.length < 2) {
    return false;
  }

  return normalizePartToken(line).includes(normalizedPart);
}

function isBoilerplateLine(line: string): boolean {
  return BOILERPLATE_PATTERNS.some((pattern) => pattern.test(line));
}

function isLabelValueLine(line: string): boolean {
  if (URL_PREFIX_RE.test(line)) {
    return false;
  }
  const match = LABEL_VALUE_RE.exec(line);
  if (!match) {
    return false;
  }
  const value = match[2].trim();
  return value.length > 0 && !value.startsWith('//');
}

function isHeadingLine(line: string): boolean {
  if (/^#{1,6}\s+\S/.test(line)) {
    return true;
  }
  if (line.length < 3 || line.length > 90) {
    return false;
  }
  if (isLabelValueLine(line)) {
    return false;
  }
  if (/[.!?]$/.test(line)) {
    return false;
  }
  return /^[A-Za-z0-9]/.test(line) && /[A-Za-z]/.test(line);
}

function formatJsonLdScalar(value: unknown): string | null {
  if (typeof value === 'string') {
    const cleaned = collapseSpaces(value);
    return cleaned.length > 0 ? cleaned : null;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => formatJsonLdScalar(item))
      .filter((item): item is string => item !== null);
    return parts.length > 0 ? parts.join(', ') : null;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.name === 'string') {
      return collapseSpaces(record.name);
    }
    if (record.value !== undefined) {
      const valStr = formatJsonLdScalar(record.value);
      const unitStr = formatJsonLdScalar(record.unitText ?? record.unitCode);
      if (valStr && unitStr) {
        return `${valStr} ${unitStr}`;
      }
      return valStr;
    }
  }
  return null;
}

function isProductJsonLdNode(node: Record<string, unknown>): boolean {
  const rawType = node['@type'];
  if (typeof rawType === 'string') {
    return rawType.toLowerCase() === 'product' || rawType.toLowerCase().endsWith(':product');
  }
  if (Array.isArray(rawType)) {
    return rawType.some(
      (entry) =>
        typeof entry === 'string' &&
        (entry.toLowerCase() === 'product' || entry.toLowerCase().endsWith(':product'))
    );
  }
  return false;
}

function collectProductJsonLdNodes(input: unknown, out: Array<Record<string, unknown>>): void {
  if (Array.isArray(input)) {
    for (const item of input) {
      collectProductJsonLdNodes(item, out);
    }
    return;
  }
  if (typeof input !== 'object' || input === null) {
    return;
  }
  const record = input as Record<string, unknown>;
  if (isProductJsonLdNode(record)) {
    out.push(record);
  }
  if (Array.isArray(record['@graph'])) {
    collectProductJsonLdNodes(record['@graph'], out);
  }
}

function extractProductJsonLdLines(jsonLd?: unknown[]): string[] {
  if (!Array.isArray(jsonLd) || jsonLd.length === 0) {
    return [];
  }

  const productNodes: Array<Record<string, unknown>> = [];
  for (const block of jsonLd) {
    collectProductJsonLdNodes(block, productNodes);
  }

  const lines: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (line: string) => {
    const cleaned = collapseSpaces(line);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      lines.push(cleaned);
    }
  };

  for (const node of productNodes) {
    for (const key of PRODUCT_JSONLD_KEYS) {
      if (node[key] !== undefined && node[key] !== null) {
        const formatted = formatJsonLdScalar(node[key]);
        if (formatted) {
          pushUnique(`${key}: ${formatted}`);
        }
      }
    }

    if (Array.isArray(node.additionalProperty)) {
      for (const prop of node.additionalProperty) {
        if (typeof prop === 'object' && prop !== null) {
          const propRecord = prop as Record<string, unknown>;
          const name = formatJsonLdScalar(propRecord.name);
          const val = formatJsonLdScalar(propRecord.value);
          const unit = formatJsonLdScalar(propRecord.unitText ?? propRecord.unitCode);
          if (name && val) {
            pushUnique(unit ? `${name}: ${val} ${unit}` : `${name}: ${val}`);
          }
        }
      }
    }
  }

  return lines;
}

function pickMetaDescription(meta?: Record<string, string>): string | null {
  if (!meta) {
    return null;
  }
  const entries = Object.entries(meta).sort(([a], [b]) => a.localeCompare(b));
  for (const preferredKey of ['description', 'og:description', 'twitter:description']) {
    for (const [key, value] of entries) {
      if (key.toLowerCase() === preferredKey) {
        const cleaned = collapseSpaces(value);
        if (cleaned) {
          return cleaned;
        }
      }
    }
  }
  return null;
}

interface SectionBlock {
  header: string;
  lines: string[];
}

function renderSection(header: string, lines: string[]): string {
  return lines.length > 0 ? `${header}\n${lines.join('\n')}` : '';
}

function fitSectionLinesToBudget(
  header: string,
  candidateLines: string[],
  budget: number,
  allowSingleLineTruncate: boolean
): string[] {
  if (budget <= 0 || candidateLines.length === 0) {
    return [];
  }

  const headerPrefixLen = header.length + 1; // "<header>\n"
  if (headerPrefixLen >= budget) {
    return [];
  }

  const chosen: string[] = [];
  let usedChars = headerPrefixLen;

  for (const line of candidateLines) {
    const separatorLen = chosen.length > 0 ? 1 : 0;
    if (usedChars + separatorLen + line.length <= budget) {
      chosen.push(line);
      usedChars += separatorLen + line.length;
      continue;
    }

    if (allowSingleLineTruncate && chosen.length === 0) {
      const available = budget - headerPrefixLen;
      if (available > 0) {
        chosen.push(line.slice(0, available));
      }
    }
    break;
  }

  return chosen;
}

/**
 * Reduces a scraped product page into a deterministic, token-budgeted prompt string.
 * Prioritizes product title, meta description, Product JSON-LD, label:value specs,
 * numeric measurement lines, headings, and lines surrounding the requested part number
 * while filtering cookie/newsletter/cart boilerplate and enforcing `maxChars`.
 */
export function trimForPrompt(
  page: TrimmablePage,
  options: TrimForPromptOptions = {}
): string {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  if (!Number.isFinite(maxChars) || maxChars <= 0) {
    return '';
  }

  const contextLinesCount = Math.max(0, Math.floor(options.contextLines ?? DEFAULT_CONTEXT_LINES));
  const requestedPartNumber = options.partNumber?.trim();

  const rawLines = (page.text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(collapseSpaces)
    .filter((line) => line.length > 0);

  const partContextLines: string[] = [];
  const partContextSet = new Set<string>();

  if (requestedPartNumber) {
    const includedIndices = new Set<number>();
    for (let i = 0; i < rawLines.length; i++) {
      if (containsRequestedPartNumber(rawLines[i], requestedPartNumber)) {
        const start = Math.max(0, i - contextLinesCount);
        const end = Math.min(rawLines.length - 1, i + contextLinesCount);
        for (let j = start; j <= end; j++) {
          const neighbor = rawLines[j];
          if (
            containsRequestedPartNumber(neighbor, requestedPartNumber) ||
            !isBoilerplateLine(neighbor)
          ) {
            includedIndices.add(j);
          }
        }
      }
    }

    const sortedIndices = Array.from(includedIndices).sort((a, b) => a - b);
    for (const idx of sortedIndices) {
      const line = rawLines[idx];
      if (!partContextSet.has(line)) {
        partContextSet.add(line);
        partContextLines.push(line);
      }
    }
  }

  const labelValueLines: string[] = [];
  const numberUnitLines: string[] = [];
  const headingLines: string[] = [];
  const seenBodyLines = new Set<string>();

  for (const line of rawLines) {
    if (seenBodyLines.has(line)) {
      continue;
    }
    seenBodyLines.add(line);

    if (partContextSet.has(line)) {
      continue;
    }
    if (isBoilerplateLine(line)) {
      continue;
    }

    if (isLabelValueLine(line)) {
      labelValueLines.push(line);
    } else if (NUMBER_UNIT_RE.test(line)) {
      numberUnitLines.push(line);
    } else if (isHeadingLine(line)) {
      headingLines.push(line);
    }
  }

  const title = page.title ? collapseSpaces(page.title) : '';
  const metaDescription = pickMetaDescription(page.meta);
  const jsonLdLines = extractProductJsonLdLines(page.jsonLd);

  const maxPartContextChars = Math.floor(maxChars * 0.5);
  const selectedByKey = new Map<string, SectionBlock>();
  let remainingBudget = maxChars;

  const tryAllocateSection = (
    key: string,
    header: string,
    lines: string[],
    budgetCap: number,
    allowSingleLineTruncate: boolean
  ): void => {
    if (lines.length === 0 || remainingBudget <= 0 || budgetCap <= 0) {
      return;
    }

    const overhead = selectedByKey.size > 0 ? 2 : 0;
    const availableForSection = Math.min(remainingBudget - overhead, budgetCap);
    if (availableForSection <= 0) {
      return;
    }

    const picked = fitSectionLinesToBudget(
      header,
      lines,
      availableForSection,
      allowSingleLineTruncate
    );
    if (picked.length > 0) {
      const rendered = renderSection(header, picked);
      remainingBudget -= rendered.length + overhead;
      selectedByKey.set(key, { header, lines: picked });
    }
  };

  // Prioritize title, meta description, and Product JSON-LD before distributing remaining budget.
  tryAllocateSection('title', 'Product Title:', title ? [title] : [], remainingBudget, true);
  tryAllocateSection(
    'meta',
    'Meta Description:',
    metaDescription ? [metaDescription] : [],
    remainingBudget,
    true
  );
  tryAllocateSection('jsonLd', 'Product JSON-LD:', jsonLdLines, remainingBudget, false);

  // Cap part-number context to at most 50% of maxChars so it cannot starve other sections.
  tryAllocateSection(
    'partContext',
    'Part Number Context:',
    partContextLines,
    maxPartContextChars,
    true
  );

  tryAllocateSection('labelValue', 'Specifications:', labelValueLines, remainingBudget, false);
  tryAllocateSection('numberUnit', 'Measurements:', numberUnitLines, remainingBudget, false);
  tryAllocateSection('headings', 'Headings:', headingLines, remainingBudget, false);

  const orderedOutputKeys = [
    'title',
    'meta',
    'jsonLd',
    'partContext',
    'labelValue',
    'numberUnit',
    'headings',
  ];

  const finalBlocks: string[] = [];
  for (const key of orderedOutputKeys) {
    const block = selectedByKey.get(key);
    if (block) {
      const rendered = renderSection(block.header, block.lines);
      if (rendered) {
        finalBlocks.push(rendered);
      }
    }
  }

  let output = finalBlocks.join('\n\n');
  if (output.length > maxChars) {
    output = output.slice(0, maxChars);
  }
  return output;
}
