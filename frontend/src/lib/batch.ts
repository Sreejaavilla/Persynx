import type {
  BatchItemRecord,
  MatchClassification,
  PreviewItemRow,
} from './types';

function normalizeKeyPart(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

function takeFirstAvailable(
  candidates: number[] | undefined,
  usedIndices: Set<number>
): number | undefined {
  if (!candidates) return undefined;
  for (const idx of candidates) {
    if (!usedIndices.has(idx)) {
      usedIndices.add(idx);
      return idx;
    }
  }
  return undefined;
}

/**
 * Associate persisted BatchItem records returned by Person A's batch endpoints
 * back to preview rows without relying on identical array ordering
 * (since GET /batches/:id sorts by sourceRow/createdAt/id and skips INVALID rows).
 */
export function associateBatchItemsWithPreviewRows(
  previewRows: PreviewItemRow[],
  batchItems: BatchItemRecord[]
): Map<number, BatchItemRecord> {
  const result = new Map<number, BatchItemRecord>();
  if (previewRows.length === 0 || batchItems.length === 0) {
    return result;
  }

  const byExactTriple = new Map<string, number[]>();
  const byPartAndRow = new Map<string, number[]>();
  const byPartAndName = new Map<string, number[]>();
  const byPartOnly = new Map<string, number[]>();

  const pushIndex = (map: Map<string, number[]>, key: string, idx: number) => {
    const existing = map.get(key);
    if (existing) {
      existing.push(idx);
    } else {
      map.set(key, [idx]);
    }
  };

  batchItems.forEach((item, idx) => {
    const part = normalizeKeyPart(item.partNumber);
    const name = normalizeKeyPart(item.productName);
    const rowKey = item.sourceRow === null || item.sourceRow === undefined ? 'NULL' : String(item.sourceRow);

    pushIndex(byExactTriple, `${part}::${rowKey}::${name}`, idx);
    pushIndex(byPartAndRow, `${part}::${rowKey}`, idx);
    pushIndex(byPartAndName, `${part}::${name}`, idx);
    pushIndex(byPartOnly, part, idx);
  });

  const usedIndices = new Set<number>();

  // Pass 1: exact (part_number, source_row, product_name)
  for (const row of previewRows) {
    if (row.validation_status === 'INVALID') continue;
    const part = normalizeKeyPart(row.part_number);
    const name = normalizeKeyPart(row.product_name);
    const rowKey = row.source_row === undefined || row.source_row === null ? 'NULL' : String(row.source_row);

    const matchIdx = takeFirstAvailable(
      byExactTriple.get(`${part}::${rowKey}::${name}`),
      usedIndices
    );
    if (matchIdx !== undefined) {
      result.set(row.row_index, batchItems[matchIdx]);
    }
  }

  // Pass 2: (part_number, source_row)
  for (const row of previewRows) {
    if (row.validation_status === 'INVALID' || result.has(row.row_index)) continue;
    const part = normalizeKeyPart(row.part_number);
    const rowKey = row.source_row === undefined || row.source_row === null ? 'NULL' : String(row.source_row);

    const matchIdx = takeFirstAvailable(byPartAndRow.get(`${part}::${rowKey}`), usedIndices);
    if (matchIdx !== undefined) {
      result.set(row.row_index, batchItems[matchIdx]);
    }
  }

  // Pass 3: (part_number, product_name)
  for (const row of previewRows) {
    if (row.validation_status === 'INVALID' || result.has(row.row_index)) continue;
    const part = normalizeKeyPart(row.part_number);
    const name = normalizeKeyPart(row.product_name);

    const matchIdx = takeFirstAvailable(byPartAndName.get(`${part}::${name}`), usedIndices);
    if (matchIdx !== undefined) {
      result.set(row.row_index, batchItems[matchIdx]);
    }
  }

  // Pass 4: part_number only (last resort for remaining valid rows)
  for (const row of previewRows) {
    if (row.validation_status === 'INVALID' || result.has(row.row_index)) continue;
    const part = normalizeKeyPart(row.part_number);

    const matchIdx = takeFirstAvailable(byPartOnly.get(part), usedIndices);
    if (matchIdx !== undefined) {
      result.set(row.row_index, batchItems[matchIdx]);
    }
  }

  return result;
}

export function summarizeBatchMatches(batchItems: BatchItemRecord[]): Record<MatchClassification, number> {
  const counts: Record<MatchClassification, number> = {
    EXACT: 0,
    FUZZY: 0,
    NONE: 0,
  };

  for (const item of batchItems) {
    counts[item.matchClassification] += 1;
  }

  return counts;
}
