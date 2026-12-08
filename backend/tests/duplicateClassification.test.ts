import type { ParsedItem } from '@persynx/types';
import { BatchStatus } from '../src/generated/prisma/client.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMocks = vi.hoisted(() => ({
  erpProductFindMany: vi.fn(),
  batchItemFindMany: vi.fn(),
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    erpProduct: {
      findMany: prismaMocks.erpProductFindMany,
    },
    batchItem: {
      findMany: prismaMocks.batchItemFindMany,
    },
  },
}));

import {
  classifyDuplicates,
  classifyParsedItems,
} from '../src/services/duplicateClassification.js';

const options = {
  userId: 'user-a',
  currentBatchId: 'batch-current',
};

function item(
  part_number: string,
  manufacturer?: string,
  product_name = `Product ${part_number}`,
): ParsedItem {
  return {
    part_number,
    product_name,
    manufacturer,
  };
}

function historicalItem(
  normalizedPartNumber: string,
  id: string,
  createdById: string,
  status: BatchStatus,
) {
  return {
    normalizedPartNumber,
    batch: {
      id,
      createdById,
      status,
    },
  };
}

describe('duplicate classification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('marks repeated normalized part numbers but retains every row', () => {
    const parsedItems = [
      item('ab-1'),
      item(' AB-1 '),
      item('Ab-1'),
      item('other-2'),
    ];

    const result = classifyDuplicates(parsedItems, [], [], options);

    expect(result).toHaveLength(parsedItems.length);
    expect(result.map(({ duplicateFlag }) => duplicateFlag)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(result.map(({ normalizedPartNumber }) => normalizedPartNumber)).toEqual([
      'AB-1',
      'AB-1',
      'AB-1',
      'OTHER-2',
    ]);
  });

  it('flags an ERP match and returns its id when the candidate is unique', () => {
    const result = classifyDuplicates(
      [item('AB-1')],
      [{
        id: 'erp-1',
        normalizedPartNumber: 'AB-1',
        productName: 'Product AB-1',
        manufacturer: 'Acme',
      }],
      [],
      options,
    );

    expect(result[0]).toMatchObject({
      duplicateFlag: true,
      matchClassification: 'EXACT',
      matchScore: 1,
      matchedErpId: 'erp-1',
    });
  });

  it('uses normalized manufacturer to select one ERP candidate', () => {
    const result = classifyDuplicates(
      [item('AB-1', '  Acme   Industrial ')],
      [
        {
          id: 'erp-other',
          normalizedPartNumber: 'AB-1',
          productName: 'Product AB-1',
          manufacturer: 'Other Co',
        },
        {
          id: 'erp-match',
          normalizedPartNumber: ' AB-1 ',
          productName: 'Product AB-1',
          manufacturer: 'ACME Industrial',
        },
      ],
      [],
      options,
    );

    expect(result[0].duplicateFlag).toBe(true);
    expect(result[0].matchClassification).toBe('EXACT');
    expect(result[0].matchedErpId).toBe('erp-match');
    expect(result[0].normalizedManufacturer).toBe('ACME INDUSTRIAL');
  });

  it('flags ambiguous ERP candidates without selecting an arbitrary id', () => {
    const result = classifyDuplicates(
      [item('AB-1', 'Acme')],
      [
        {
          id: 'erp-1',
          normalizedPartNumber: 'AB-1',
          productName: 'Product AB-1',
          manufacturer: 'Acme',
        },
        {
          id: 'erp-2',
          normalizedPartNumber: 'AB-1',
          productName: 'Product AB-1',
          manufacturer: ' ACME ',
        },
      ],
      [],
      options,
    );

    expect(result[0].duplicateFlag).toBe(true);
    expect(result[0].matchClassification).toBe('EXACT');
    expect(result[0].matchScore).toBe(1);
    expect(result[0].matchedErpId).toBeNull();
  });

  it('classifies a near ERP match using part number, product name, and manufacturer', () => {
    const result = classifyDuplicates(
      [item('AB-12B', 'Acme Industrial', 'Hydraulic Pump 120')],
      [{
        id: 'erp-near',
        normalizedPartNumber: 'AB-123',
        productName: 'Hydraulic Pump 120',
        manufacturer: 'ACME  INDUSTRIAL',
      }],
      [],
      options,
    );

    expect(result[0].matchClassification).toBe('FUZZY');
    expect(result[0].duplicateFlag).toBe(true);
    expect(result[0].matchedErpId).toBe('erp-near');
    expect(result[0].matchScore).toBeGreaterThanOrEqual(0.78);
    expect(result[0].matchScore).toBeLessThan(1);
    expect(result[0].matchScore).toBeCloseTo(0.9167, 3);
  });

  it('returns NONE for unrelated ERP products', () => {
    const result = classifyDuplicates(
      [item('ZX-999', 'Different Industries')],
      [{
        id: 'erp-unrelated',
        normalizedPartNumber: 'AB-123',
        productName: 'Hydraulic Pump',
        manufacturer: 'Acme',
      }],
      [],
      options,
    );

    expect(result[0].matchClassification).toBe('NONE');
    expect(result[0].matchScore).toBeNull();
    expect(result[0].matchedErpId).toBeNull();
    expect(result[0].duplicateFlag).toBe(false);
  });

  it('prefers an exact part-number match over a higher-scoring fuzzy candidate', () => {
    const result = classifyDuplicates(
      [item('AB-123', 'Acme')],
      [
        {
          id: 'erp-exact',
          normalizedPartNumber: ' ab-123 ',
          productName: 'Unrelated Product',
          manufacturer: 'Acme',
        },
        {
          id: 'erp-fuzzy',
          normalizedPartNumber: 'AB-12X',
          productName: 'Product AB-123',
          manufacturer: 'Acme',
        },
      ],
      [],
      options,
    );

    expect(result[0].matchClassification).toBe('EXACT');
    expect(result[0].matchScore).toBe(1);
    expect(result[0].matchedErpId).toBe('erp-exact');
  });

  it('does not select an arbitrary ERP record when fuzzy candidates are ambiguous', () => {
    const result = classifyDuplicates(
      [item('AB-12X', 'Acme', 'Hydraulic Pump')],
      [
        {
          id: 'erp-1',
          normalizedPartNumber: 'AB-123',
          productName: 'Hydraulic Pump',
          manufacturer: 'Acme',
        },
        {
          id: 'erp-2',
          normalizedPartNumber: 'AB-124',
          productName: 'Hydraulic Pump',
          manufacturer: 'Acme',
        },
      ],
      [],
      options,
    );

    expect(result[0].matchClassification).toBe('FUZZY');
    expect(result[0].matchScore).not.toBeNull();
    expect(result[0].matchedErpId).toBeNull();
  });

  it('uses manufacturer differences to reduce fuzzy similarity', () => {
    const result = classifyDuplicates(
      [item('AB-12B', 'Acme', 'Hydraulic Pump')],
      [{
        id: 'erp-other-manufacturer',
        normalizedPartNumber: 'AB-123',
        productName: 'Hydraulic Pump',
        manufacturer: 'Globex',
      }],
      [],
      options,
    );

    expect(result[0].matchClassification).toBe('NONE');
    expect(result[0].matchScore).toBeNull();
    expect(result[0].matchedErpId).toBeNull();
  });

  it('flags a matching item from an eligible previous batch owned by this user', () => {
    const result = classifyDuplicates(
      [item('AB-1')],
      [],
      [historicalItem('AB-1', 'batch-prior', 'user-a', BatchStatus.PARSED)],
      options,
    );

    expect(result[0].duplicateFlag).toBe(true);
    expect(result[0].matchClassification).toBe('NONE');
    expect(result[0].matchedErpId).toBeNull();
  });

  it('does not use another user’s batch for duplicate detection', () => {
    const result = classifyDuplicates(
      [item('AB-1')],
      [],
      [historicalItem('AB-1', 'batch-other', 'user-b', BatchStatus.COMPLETED)],
      options,
    );

    expect(result[0].duplicateFlag).toBe(false);
  });

  it('excludes the current batch and batches with failed or ineligible statuses', () => {
    const result = classifyDuplicates(
      [item('AB-1'), item('CD-2'), item('EF-3')],
      [],
      [
        historicalItem('AB-1', options.currentBatchId, options.userId, BatchStatus.PARSED),
        historicalItem('CD-2', 'batch-failed', options.userId, BatchStatus.FAILED),
        historicalItem('EF-3', 'batch-uploaded', options.userId, BatchStatus.UPLOADED),
      ],
      options,
    );

    expect(result.map(({ duplicateFlag }) => duplicateFlag)).toEqual([false, false, false]);
  });

  it('retains items with unusable part numbers without matching them', () => {
    const parsedItems = [item('  '), item('AB-1')];

    const result = classifyDuplicates(
      parsedItems,
      [{
        id: 'erp-1',
        normalizedPartNumber: 'AB-1',
        productName: 'Product AB-1',
        manufacturer: null,
      }],
      [],
      options,
    );

    expect(result).toHaveLength(parsedItems.length);
    expect(result[0]).toMatchObject({
      normalizedPartNumber: null,
      duplicateFlag: false,
      matchClassification: 'NONE',
      matchedErpId: null,
    });
    expect(result[1].matchClassification).toBe('EXACT');
    expect(result[1].matchedErpId).toBe('erp-1');
  });

  it('queries ERP and only eligible historical items for the requested user and batch', async () => {
    prismaMocks.erpProductFindMany.mockResolvedValue([
      {
        id: 'erp-1',
        normalizedPartNumber: 'AB-1',
        productName: 'Product AB-1',
        manufacturer: 'Acme',
      },
    ]);
    prismaMocks.batchItemFindMany.mockResolvedValue([
      historicalItem('AB-1', 'batch-prior', options.userId, BatchStatus.COMPLETED),
      historicalItem('AB-1', 'batch-other', 'user-b', BatchStatus.PARSED),
      historicalItem('AB-1', 'batch-failed', options.userId, BatchStatus.FAILED),
    ]);

    const result = await classifyParsedItems([item(' ab-1 ')], options);

    expect(result[0]).toMatchObject({
      normalizedPartNumber: 'AB-1',
      duplicateFlag: true,
      matchClassification: 'EXACT',
      matchedErpId: 'erp-1',
    });
    expect(prismaMocks.erpProductFindMany).toHaveBeenCalledWith({
      select: {
        id: true,
        normalizedPartNumber: true,
        productName: true,
        manufacturer: true,
      },
    });
    expect(prismaMocks.batchItemFindMany).toHaveBeenCalledWith({
      where: {
        normalizedPartNumber: {
          in: ['AB-1'],
        },
        batch: {
          is: {
            id: { not: options.currentBatchId },
            createdById: options.userId,
            status: {
              in: [
                BatchStatus.PARSED,
                BatchStatus.PROCESSING,
                BatchStatus.COMPLETED,
              ],
            },
          },
        },
      },
      select: {
        normalizedPartNumber: true,
        batch: {
          select: {
            id: true,
            createdById: true,
            status: true,
          },
        },
      },
    });
  });

  it('avoids database lookups when all part numbers are unusable', async () => {
    const result = await classifyParsedItems([item(' \t ')], options);

    expect(result[0].normalizedPartNumber).toBeNull();
    expect(prismaMocks.erpProductFindMany).not.toHaveBeenCalled();
    expect(prismaMocks.batchItemFindMany).not.toHaveBeenCalled();
  });
});
