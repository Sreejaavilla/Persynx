import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiRequestError,
  clearUploadedFile,
  createBatch,
  formatUploadErrorMessage,
  getBatchById,
  remapUploadedFile,
  setUnauthorizedHandler,
} from '../src/lib/api';
import {
  associateBatchItemsWithPreviewRows,
  summarizeBatchMatches,
} from '../src/lib/batch';
import type { BatchItemRecord, PreviewItemRow } from '../src/lib/types';

describe('Frontend API client (AuthProvider in-memory token model) and batch matching', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let originalFetch: typeof globalThis.fetch;
  let unregisterUnauthorized: (() => void) | undefined;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    fetchMock = vi.fn();

    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
  });

  afterEach(() => {
    unregisterUnauthorized?.();
    unregisterUnauthorized = undefined;
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: originalFetch,
    });
    vi.restoreAllMocks();
  });

  it('attaches Bearer token from AuthProvider and triggers registered unauthorized handler on 401', async () => {
    const token = 'in-memory-jwt-token';
    const unauthorizedSpy = vi.fn();
    unregisterUnauthorized = setUnauthorizedHandler(unauthorizedSpy);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          batch: {
            id: 'batch-1',
            filename: 'catalog.xlsx',
            status: 'PARSED',
            createdAt: '2026-12-06T00:00:00Z',
            itemCount: 1,
            items: [],
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const created = await createBatch(
      {
        filename: 'catalog.xlsx',
        items: [{ part_number: '6205-2RSH', product_name: 'Ball Bearing', source_row: 2 }],
      },
      token,
      'idem-uuid-1'
    );
    expect(created.batch.id).toBe('batch-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:5000/api/v1/batches',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-uuid-1',
        }),
      })
    );

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'A valid access token is required.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(getBatchById('batch-1', token)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(unauthorizedSpy).toHaveBeenCalledTimes(1);
  });

  it('throws visible errors on DELETE /upload/:fileId and remap failures and formats all Day 5 codes', async () => {
    const token = 'in-memory-jwt-token';

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(clearUploadedFile('file-123', token)).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          code: 'UPLOAD_NOT_FOUND',
          message: 'Uploaded file session not found or has already been cleared.',
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      remapUploadedFile({
        fileId: 'missing-id',
        columnMapping: { part_number: 'A', product_name: 'B' },
        accessToken: token,
      })
    ).rejects.toMatchObject({
      status: 404,
      code: 'UPLOAD_NOT_FOUND',
    });

    const codes = [
      ['NO_FILE', 400],
      ['EMPTY_FILE', 400],
      ['UNSUPPORTED_FILE_TYPE', 415],
      ['INVALID_FILE_CONTENT', 400],
      ['FILE_TOO_LARGE', 413],
      ['MISSING_REQUIRED_COLUMNS', 422],
      ['UPLOAD_NOT_FOUND', 404],
    ] as const;

    for (const [code, status] of codes) {
      const msg = formatUploadErrorMessage(
        new ApiRequestError('Backend message', status, {
          success: false,
          code,
          message: 'Backend message',
        })
      );
      expect(msg.length).toBeGreaterThan(10);
    }
  });

  it('associates reordered batch duplicate results by composite key rather than array index', () => {
    const previewRows: PreviewItemRow[] = [
      {
        row_index: 1,
        source_row: 5,
        part_number: '',
        product_name: 'Broken row',
        validation_status: 'INVALID',
        validation_messages: ['Missing part_number'],
      },
      {
        row_index: 2,
        source_row: 6,
        part_number: '6205 2RSH',
        product_name: 'Deep Groove Ball Bearing',
        validation_status: 'VALID',
        validation_messages: [],
      },
      {
        row_index: 3,
        source_row: 2,
        part_number: '3205 A',
        product_name: 'Angular Contact Ball Bearing',
        validation_status: 'VALID',
        validation_messages: [],
      },
    ];

    const batchItems: BatchItemRecord[] = [
      {
        id: 'bi-1',
        partNumber: '3205 A',
        normalizedPartNumber: '3205A',
        productName: 'Angular Contact Ball Bearing',
        manufacturer: null,
        size: null,
        status: 'PENDING',
        duplicateFlag: true,
        matchedErpId: 'erp-exact-1',
        matchScore: 1,
        matchClassification: 'EXACT',
        sourceRow: 2,
      },
      {
        id: 'bi-2',
        partNumber: '6205 2RSH',
        normalizedPartNumber: '62052RSH',
        productName: 'Deep Groove Ball Bearing',
        manufacturer: null,
        size: null,
        status: 'PENDING',
        duplicateFlag: true,
        matchedErpId: 'erp-fuzzy-1',
        matchScore: 0.86,
        matchClassification: 'FUZZY',
        sourceRow: 6,
      },
    ];

    const matched = associateBatchItemsWithPreviewRows(previewRows, batchItems);
    expect(matched.get(1)).toBeUndefined();
    expect(matched.get(2)?.matchClassification).toBe('FUZZY');
    expect(matched.get(2)?.matchScore).toBe(0.86);
    expect(matched.get(3)?.matchClassification).toBe('EXACT');
    expect(matched.get(3)?.matchedErpId).toBe('erp-exact-1');

    expect(summarizeBatchMatches(batchItems)).toEqual({
      EXACT: 1,
      FUZZY: 1,
      NONE: 0,
    });
  });
});
