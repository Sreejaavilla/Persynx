import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ProductPreviewTable } from '../src/components/ProductPreviewTable';
import { ApiRequestError } from '../src/lib/api';
import type { BatchRecord, UploadResponse } from '../src/lib/types';
import { MAX_BATCH_ITEMS, createUploadWorkflowController } from '../src/lib/workflow';

function makeExcelUploadResponse(overrides?: Partial<UploadResponse>): UploadResponse {
  return {
    success: true,
    file_id: 'file-excel-1',
    filename: 'benchmark_products.xlsx',
    file_type: 'excel',
    total_items: 2,
    valid_items: 2,
    invalid_items: 0,
    items: [
      {
        part_number: '6205-2RSH',
        product_name: 'Deep Groove Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        source_row: 2,
      },
      {
        part_number: '3205 A',
        product_name: 'Angular Contact Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x20.6 mm',
        source_row: 3,
      },
    ],
    preview_rows: [
      {
        row_index: 1,
        source_row: 2,
        part_number: '6205-2RSH',
        product_name: 'Deep Groove Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        validation_status: 'VALID',
        validation_messages: [],
      },
      {
        row_index: 2,
        source_row: 3,
        part_number: '3205 A',
        product_name: 'Angular Contact Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x20.6 mm',
        validation_status: 'VALID',
        validation_messages: [],
      },
    ],
    mapping_suggestions: {
      part_number: { suggested_column: 'Part Number', confidence: 1, matched_alias: 'part number' },
      product_name: { suggested_column: 'Product Name', confidence: 1, matched_alias: 'product name' },
      manufacturer: { suggested_column: 'Manufacturer', confidence: 1, matched_alias: 'manufacturer' },
      size: { suggested_column: 'Size', confidence: 1, matched_alias: 'size' },
    },
    available_columns: ['Part Number', 'Product Name', 'Manufacturer', 'Size', 'Alt Spec'],
    detected_header_row: 1,
    warnings: [],
    validation_errors: [],
    ...overrides,
  };
}

function makePdfUploadResponse(): UploadResponse {
  return {
    success: true,
    file_id: 'file-pdf-1',
    filename: 'benchmark_products.pdf',
    file_type: 'pdf',
    total_items: 1,
    valid_items: 1,
    invalid_items: 0,
    items: [
      {
        part_number: 'PUN-H-8X1,25-SW',
        product_name: 'Plastic tubing',
        manufacturer: 'Festo',
        size: '8 mm OD',
        source_row: 1,
      },
    ],
    preview_rows: [
      {
        row_index: 1,
        source_row: 1,
        source_ref: 'Page 1, Line 4',
        part_number: 'PUN-H-8X1,25-SW',
        product_name: 'Plastic tubing',
        manufacturer: 'Festo',
        size: '8 mm OD',
        validation_status: 'VALID',
        validation_messages: [],
      },
    ],
    mapping_suggestions: {},
    available_columns: [],
    detected_header_row: null,
    warnings: [],
    validation_errors: [],
  };
}

function makeBatchRecord(overrides?: Partial<BatchRecord>): BatchRecord {
  return {
    id: 'batch-uuid-123',
    filename: 'benchmark_products.xlsx',
    status: 'PARSED',
    createdAt: '2026-12-06T00:00:00Z',
    itemCount: 2,
    items: [
      {
        id: 'bi-1',
        partNumber: '6205-2RSH',
        normalizedPartNumber: '62052RSH',
        productName: 'Deep Groove Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x15 mm',
        sourceRow: 2,
        status: 'PENDING',
        duplicateFlag: true,
        matchedErpId: 'erp-exact-1',
        matchScore: 1,
        matchClassification: 'EXACT',
      },
      {
        id: 'bi-2',
        partNumber: '3205 A',
        normalizedPartNumber: '3205A',
        productName: 'Angular Contact Ball Bearing',
        manufacturer: 'SKF',
        size: '25x52x20.6 mm',
        sourceRow: 3,
        status: 'PENDING',
        duplicateFlag: true,
        matchedErpId: 'erp-fuzzy-2',
        matchScore: 0.87,
        matchClassification: 'FUZZY',
      },
    ],
    ...overrides,
  };
}

function makeDummyFile(name: string): File {
  return new File(['dummy'], name);
}

describe('Upload workflow — AuthProvider integration, explicit confirmation & 250-item guard', () => {
  it('Scenario 1: clean Excel upload shows preview without creating a batch or auto-creating on init', async () => {
    const createBatch = vi.fn();
    const getBatchById = vi.fn();
    const uploadDocumentWithProgress = vi.fn().mockResolvedValue(makeExcelUploadResponse());

    const controller = createUploadWorkflowController(() => undefined, {
      getAccessToken: () => 'in-memory-token',
      uploadDocumentWithProgress,
      createBatch,
      getBatchById,
    });

    expect(controller.getState().batchData).toBeNull();
    expect(createBatch).not.toHaveBeenCalled();

    await controller.runUpload(makeDummyFile('benchmark_products.xlsx'));

    const state = controller.getState();
    expect(state.uploadResult?.total_items).toBe(2);
    expect(state.uploadResult?.preview_rows).toHaveLength(2);
    expect(state.batchId).toBeNull();
    expect(state.batchData).toBeNull();
    expect(createBatch).not.toHaveBeenCalled();
  });

  it('Scenarios 2, 3, 4 & 7: adjusting mapping once or multiple times creates zero batches until final confirmation', async () => {
    const remap1 = makeExcelUploadResponse({
      preview_rows: [
        {
          row_index: 1,
          source_row: 2,
          part_number: '6205-2RSH',
          product_name: 'Deep Groove Ball Bearing',
          manufacturer: 'SKF',
          size: 'Alt-Spec-1',
          validation_status: 'VALID',
          validation_messages: [],
        },
        makeExcelUploadResponse().preview_rows[1],
      ],
      items: [
        {
          part_number: '6205-2RSH',
          product_name: 'Deep Groove Ball Bearing',
          manufacturer: 'SKF',
          size: 'Alt-Spec-1',
          source_row: 2,
        },
        makeExcelUploadResponse().items[1],
      ],
    });
    const remap2 = makeExcelUploadResponse({
      preview_rows: [
        {
          row_index: 1,
          source_row: 2,
          part_number: '6205-2RSH',
          product_name: 'Deep Groove Ball Bearing',
          manufacturer: 'SKF',
          size: 'Final-Spec',
          validation_status: 'VALID',
          validation_messages: [],
        },
        makeExcelUploadResponse().preview_rows[1],
      ],
      items: [
        {
          part_number: '6205-2RSH',
          product_name: 'Deep Groove Ball Bearing',
          manufacturer: 'SKF',
          size: 'Final-Spec',
          source_row: 2,
        },
        makeExcelUploadResponse().items[1],
      ],
    });

    const uploadDocumentWithProgress = vi.fn().mockResolvedValue(makeExcelUploadResponse());
    const remapUploadedFile = vi
      .fn()
      .mockResolvedValueOnce(remap1)
      .mockResolvedValueOnce(remap2)
      .mockResolvedValueOnce(remap2);

    const finalBatch = makeBatchRecord({
      items: [
        makeBatchRecord().items[0],
        {
          ...makeBatchRecord().items[1],
          matchClassification: 'NONE',
          matchScore: null,
          matchedErpId: null,
          duplicateFlag: false,
        },
      ],
    });
    const createBatch = vi.fn().mockResolvedValue({ success: true, batch: finalBatch });
    const getBatchById = vi.fn().mockResolvedValue({ success: true, batch: finalBatch });

    const controller = createUploadWorkflowController(() => undefined, {
      getAccessToken: () => 'in-memory-token',
      uploadDocumentWithProgress,
      remapUploadedFile,
      createBatch,
      getBatchById,
      generateIdempotencyKey: () => 'fixed-idem-key',
    });

    await controller.runUpload(makeDummyFile('benchmark_products.xlsx'));
    expect(createBatch).not.toHaveBeenCalled();

    controller.setShowMappingPanel(true);
    controller.setManualMapping({
      part_number: 'Part Number',
      product_name: 'Product Name',
      manufacturer: 'Manufacturer',
      size: 'Alt Spec',
    });
    await controller.applyMapping();
    expect(controller.getState().uploadResult?.preview_rows[0].size).toBe('Alt-Spec-1');
    expect(createBatch).not.toHaveBeenCalled();

    controller.setShowMappingPanel(true);
    controller.setManualMapping({
      part_number: 'Part Number',
      product_name: 'Product Name',
      manufacturer: 'Manufacturer',
      size: 'Size',
    });
    await controller.applyMapping();
    await controller.applyMapping();
    expect(remapUploadedFile).toHaveBeenCalledTimes(3);
    expect(controller.getState().uploadResult?.preview_rows[0].size).toBe('Final-Spec');
    expect(createBatch).not.toHaveBeenCalled();

    await controller.confirmBatch();
    expect(createBatch).toHaveBeenCalledTimes(1);
    expect(createBatch).toHaveBeenCalledWith(
      {
        filename: 'benchmark_products.xlsx',
        items: remap2.items,
      },
      'in-memory-token',
      'fixed-idem-key'
    );
    expect(getBatchById).toHaveBeenCalledTimes(1);
    expect(getBatchById).toHaveBeenCalledWith('batch-uuid-123', 'in-memory-token');

    const finalState = controller.getState();
    expect(finalState.batchData?.id).toBe('batch-uuid-123');

    controller.setShowMappingPanel(true);
    expect(controller.getState().showMappingPanel).toBe(false);

    const html = renderToStaticMarkup(
      React.createElement(ProductPreviewTable, {
        rows: finalState.uploadResult!.preview_rows,
        filename: finalState.uploadResult!.filename,
        totalItems: finalState.uploadResult!.total_items,
        validItems: finalState.uploadResult!.valid_items,
        invalidItems: finalState.uploadResult!.invalid_items,
        batchData: finalState.batchData,
      })
    );
    expect(html).toContain('EXACT');
    expect(html).toContain('100%');
    expect(html).toContain('erp-exact-1');
    expect(html).toContain('NONE');
    expect(html).toContain('PENDING');
  });

  it('Scenario 5: double-clicking confirmation creates only one batch and tracks loading state', async () => {
    const uploadDocumentWithProgress = vi.fn().mockResolvedValue(makeExcelUploadResponse());
    let resolveCreate!: (val: { success: boolean; batch: BatchRecord }) => void;
    const createBatch = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        })
    );
    const getBatchById = vi.fn().mockResolvedValue({ success: true, batch: makeBatchRecord() });

    const observedLoadingStates: boolean[] = [];
    const controller = createUploadWorkflowController(
      (next) => observedLoadingStates.push(next.isSyncingBatch),
      {
        getAccessToken: () => 'in-memory-token',
        uploadDocumentWithProgress,
        createBatch,
        getBatchById,
      }
    );

    await controller.runUpload(makeDummyFile('benchmark_products.xlsx'));

    const firstClick = controller.confirmBatch();
    const secondClick = controller.confirmBatch();

    expect(createBatch).toHaveBeenCalledTimes(1);
    expect(controller.getState().isSyncingBatch).toBe(true);

    resolveCreate({ success: true, batch: makeBatchRecord() });
    await Promise.all([firstClick, secondClick]);

    await controller.confirmBatch();

    expect(createBatch).toHaveBeenCalledTimes(1);
    expect(getBatchById).toHaveBeenCalledTimes(1);
    expect(controller.getState().isSyncingBatch).toBe(false);
    expect(observedLoadingStates).toContain(true);
  });

  it('Scenario 6: preserves parsed preview on batch API failure and reuses Idempotency-Key on retry', async () => {
    const uploadDocumentWithProgress = vi.fn().mockResolvedValue(makeExcelUploadResponse());
    const createBatch = vi
      .fn()
      .mockRejectedValueOnce(new ApiRequestError('Database connection failed', 500))
      .mockResolvedValueOnce({ success: true, batch: makeBatchRecord() });
    const getBatchById = vi.fn().mockResolvedValue({ success: true, batch: makeBatchRecord() });

    let keyCounter = 0;
    const controller = createUploadWorkflowController(() => undefined, {
      getAccessToken: () => 'in-memory-token',
      uploadDocumentWithProgress,
      createBatch,
      getBatchById,
      generateIdempotencyKey: () => `idem-key-${++keyCounter}`,
    });

    await controller.runUpload(makeDummyFile('benchmark_products.xlsx'));
    await controller.confirmBatch();

    const failedState = controller.getState();
    expect(failedState.batchData).toBeNull();
    expect(failedState.batchError).toContain('Database connection failed');
    expect(failedState.uploadResult?.preview_rows).toHaveLength(2);

    await controller.confirmBatch();
    expect(createBatch).toHaveBeenCalledTimes(2);
    expect(createBatch.mock.calls[0][2]).toBe('idem-key-1');
    expect(createBatch.mock.calls[1][2]).toBe('idem-key-1');
    expect(controller.getState().batchData?.id).toBe('batch-uuid-123');
    expect(controller.getState().batchError).toBeNull();
  });

  it('Scenario 8: normal PDF upload previews first without auto-batching, then creates batch & shows duplicate info on confirm', async () => {
    const pdfResp = makePdfUploadResponse();
    const pdfBatch = makeBatchRecord({
      id: 'batch-pdf-1',
      filename: 'benchmark_products.pdf',
      itemCount: 1,
      items: [
        {
          id: 'bi-pdf-1',
          partNumber: 'PUN-H-8X1,25-SW',
          normalizedPartNumber: 'PUNH8X125SW',
          productName: 'Plastic tubing',
          manufacturer: 'Festo',
          size: '8 mm OD',
          sourceRow: 1,
          status: 'PENDING',
          duplicateFlag: true,
          matchedErpId: 'erp-festo-8',
          matchScore: 0.84,
          matchClassification: 'FUZZY',
        },
      ],
    });

    const uploadDocumentWithProgress = vi.fn().mockResolvedValue(pdfResp);
    const createBatch = vi.fn().mockResolvedValue({ success: true, batch: pdfBatch });
    const getBatchById = vi.fn().mockResolvedValue({ success: true, batch: pdfBatch });

    const controller = createUploadWorkflowController(() => undefined, {
      getAccessToken: () => 'in-memory-token',
      uploadDocumentWithProgress,
      createBatch,
      getBatchById,
    });

    await controller.runUpload(makeDummyFile('benchmark_products.pdf'));

    expect(controller.getState().uploadResult?.file_type).toBe('pdf');
    expect(controller.getState().availableColumns).toEqual([]);
    expect(createBatch).not.toHaveBeenCalled();

    await controller.confirmBatch();

    expect(createBatch).toHaveBeenCalledTimes(1);
    expect(createBatch).toHaveBeenCalledWith(
      {
        filename: 'benchmark_products.pdf',
        items: pdfResp.items,
      },
      'in-memory-token',
      expect.any(String)
    );

    const html = renderToStaticMarkup(
      React.createElement(ProductPreviewTable, {
        rows: controller.getState().uploadResult!.preview_rows,
        filename: 'benchmark_products.pdf',
        totalItems: 1,
        validItems: 1,
        invalidItems: 0,
        batchData: controller.getState().batchData,
      })
    );
    expect(html).toContain('FUZZY (84%)');
    expect(html).toContain('erp-festo-8');
    expect(html).toContain('PENDING');
  });

  it('blocks batch submission without truncating when parsed items exceed the 250-item batch limit', async () => {
    const oversizedItems = Array.from({ length: MAX_BATCH_ITEMS + 1 }, (_, i) => ({
      part_number: `PN-${i + 1}`,
      product_name: `Product ${i + 1}`,
      source_row: i + 2,
    }));

    const uploadDocumentWithProgress = vi.fn().mockResolvedValue(
      makeExcelUploadResponse({
        total_items: MAX_BATCH_ITEMS + 1,
        valid_items: MAX_BATCH_ITEMS + 1,
        items: oversizedItems,
      })
    );
    const createBatch = vi.fn();

    const controller = createUploadWorkflowController(() => undefined, {
      getAccessToken: () => 'in-memory-token',
      uploadDocumentWithProgress,
      createBatch,
    });

    await controller.runUpload(makeDummyFile('large.xlsx'));
    await controller.confirmBatch();

    expect(createBatch).not.toHaveBeenCalled();
    expect(controller.getState().batchError).toContain('250');
    expect(controller.getState().batchError).toContain('No items were truncated');
  });
});
