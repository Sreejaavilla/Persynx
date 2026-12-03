import {
  ParsedItem,
  ParsedItemSchema,
  ParseWarning,
  PreviewItemRow,
  ValidationErrorDetail,
} from '@persynix/shared';

export interface CandidateRecord {
  part_number: unknown;
  product_name: unknown;
  manufacturer?: unknown;
  size?: unknown;
  source_row?: number | string;
  raw_data?: Record<string, unknown>;
  row_warnings?: ParseWarning[];
}

export function normalizeCellString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateParsedRecords(candidates: CandidateRecord[]): {
  items: ParsedItem[];
  preview_rows: PreviewItemRow[];
  validation_errors: ValidationErrorDetail[];
  warnings: ParseWarning[];
} {
  const items: ParsedItem[] = [];
  const preview_rows: PreviewItemRow[] = [];
  const validation_errors: ValidationErrorDetail[] = [];
  const warnings: ParseWarning[] = [];

  const seenPartNumbers = new Map<string, Array<number | string>>();

  candidates.forEach((candidate, idx) => {
    const rowWarnings = candidate.row_warnings ? [...candidate.row_warnings] : [];
    warnings.push(...rowWarnings);

    const parsed = ParsedItemSchema.safeParse({
      part_number: normalizeCellString(candidate.part_number),
      product_name: normalizeCellString(candidate.product_name),
      manufacturer: normalizeCellString(candidate.manufacturer),
      size: normalizeCellString(candidate.size),
      source_row: candidate.source_row,
    });

    const rowIndex = idx + 1;

    if (parsed.success) {
      const item = parsed.data;
      items.push(item);

      const normalizedKey = item.part_number.toUpperCase();
      const existingRefs = seenPartNumbers.get(normalizedKey) ?? [];
      if (existingRefs.length > 0) {
        const dupMsg = `Duplicate part_number "${item.part_number}" also seen at ${existingRefs
          .map((r) => `row/ref ${r}`)
          .join(', ')}.`;
        warnings.push({
          code: 'DUPLICATE_IN_FILE',
          message: dupMsg,
          source_row: item.source_row,
        });
        rowWarnings.push({
          code: 'DUPLICATE_IN_FILE',
          message: dupMsg,
          source_row: item.source_row,
        });
      }
      if (item.source_row !== undefined) {
        existingRefs.push(item.source_row);
      } else {
        existingRefs.push(rowIndex);
      }
      seenPartNumbers.set(normalizedKey, existingRefs);

      if (!item.manufacturer) {
        const msg = `Optional field "manufacturer" is missing at ${
          item.source_row !== undefined ? `source ${item.source_row}` : `row ${rowIndex}`
        }.`;
        rowWarnings.push({
          code: 'MISSING_OPTIONAL_FIELD',
          message: msg,
          source_row: item.source_row,
        });
      }
      if (!item.size) {
        const msg = `Optional field "size" is missing at ${
          item.source_row !== undefined ? `source ${item.source_row}` : `row ${rowIndex}`
        }.`;
        rowWarnings.push({
          code: 'MISSING_OPTIONAL_FIELD',
          message: msg,
          source_row: item.source_row,
        });
      }

      preview_rows.push({
        row_index: rowIndex,
        source_row: item.source_row,
        part_number: item.part_number,
        product_name: item.product_name,
        manufacturer: item.manufacturer,
        size: item.size,
        validation_status: rowWarnings.length > 0 ? 'WARNING' : 'VALID',
        validation_messages: rowWarnings.map((w) => w.message),
        status: 'PENDING',
        duplicate_result: null,
        source_url: null,
        fetched_at: null,
      });
    } else {
      const messages: string[] = [];
      for (const issue of parsed.error.issues) {
        const field = issue.path.join('.') || 'record';
        validation_errors.push({
          source_row: candidate.source_row,
          field,
          message: issue.message,
          raw_data: candidate.raw_data,
        });
        messages.push(`${field}: ${issue.message}`);
      }

      preview_rows.push({
        row_index: rowIndex,
        source_row: candidate.source_row,
        part_number: normalizeCellString(candidate.part_number),
        product_name: normalizeCellString(candidate.product_name),
        manufacturer: normalizeCellString(candidate.manufacturer) || undefined,
        size: normalizeCellString(candidate.size) || undefined,
        validation_status: 'INVALID',
        validation_messages: messages,
        status: 'PENDING',
        duplicate_result: null,
        source_url: null,
        fetched_at: null,
      });
    }
  });

  return { items, preview_rows, validation_errors, warnings };
}
