import { describe, expect, it, vi } from 'vitest';
import { normalizePartNumber } from '../src/services/partNumberNormalization.js';
import { createMockErpProducts, mockErpProducts } from '../src/seeds/mockErpProducts.js';
import {
  seedMockErpProducts,
  type ErpProductSeedClient,
} from '../src/seeds/seedMockErpProducts.js';

describe('mock ERP seed dataset', () => {
  it('contains 40 products with unique deterministic ids and canonical part numbers', () => {
    const ids = mockErpProducts.map(({ id }) => id);

    expect(mockErpProducts).toHaveLength(40);
    expect(new Set(ids).size).toBe(40);
    expect(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))).toBe(true);
    expect(
      mockErpProducts.every(
        ({ partNumber, normalizedPartNumber }) =>
          normalizePartNumber(partNumber) === normalizedPartNumber,
      ),
    ).toBe(true);
    expect(createMockErpProducts()).toEqual(mockErpProducts);
  });

  it('includes exact, near, manufacturer-ambiguous, optional-field, and unrelated examples', () => {
    const exactPartNumberRecords = mockErpProducts.filter(
      ({ partNumber }) => partNumber === 'VFD-2K2-400',
    );
    const motorProducts = mockErpProducts.filter(({ productName }) =>
      productName.includes('AC induction motor 0.75 kW'),
    );

    expect(exactPartNumberRecords).toHaveLength(2);
    expect(new Set(exactPartNumberRecords.map(({ manufacturer }) => manufacturer)).size).toBe(2);
    expect(motorProducts.length).toBeGreaterThanOrEqual(2);
    expect(new Set(motorProducts.map(({ manufacturer }) => manufacturer)).size).toBeGreaterThan(1);
    expect(mockErpProducts.some(({ partNumber }) => partNumber === 'NS-MTR-075-460')).toBe(true);
    expect(mockErpProducts.some(({ partNumber }) => partNumber === 'NS-MTR-075-461')).toBe(true);
    expect(mockErpProducts.some(({ manufacturer, size }) => manufacturer === null || size === null)).toBe(true);
    expect(mockErpProducts.some(({ productName }) => productName.includes('Desktop thermal label printer'))).toBe(true);
  });

  it('uses deterministic ids and skipDuplicates for safe repeated seed runs', async () => {
    const createMany = vi.fn<ErpProductSeedClient['erpProduct']['createMany']>();
    createMany
      .mockResolvedValueOnce({ count: 40 })
      .mockResolvedValueOnce({ count: 0 });

    const client: ErpProductSeedClient = {
      erpProduct: { createMany },
    };

    expect(await seedMockErpProducts(client)).toBe(40);
    expect(await seedMockErpProducts(client)).toBe(0);
    expect(createMany).toHaveBeenCalledTimes(2);
    expect(createMany).toHaveBeenNthCalledWith(1, {
      data: mockErpProducts,
      skipDuplicates: true,
    });
    expect(createMany).toHaveBeenNthCalledWith(2, {
      data: mockErpProducts,
      skipDuplicates: true,
    });
  });
});
