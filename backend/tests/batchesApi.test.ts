import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../src/auth/auth.js';

const prismaMocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  batchCreate: vi.fn(),
  batchFindFirst: vi.fn(),
  batchItemCreateMany: vi.fn(),
  erpProductFindMany: vi.fn(),
  historicalBatchItemFindMany: vi.fn(),
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    $transaction: prismaMocks.transaction,
    batch: {
      create: prismaMocks.batchCreate,
      findFirst: prismaMocks.batchFindFirst,
    },
    batchItem: {
      createMany: prismaMocks.batchItemCreateMany,
      findMany: prismaMocks.historicalBatchItemFindMany,
    },
    erpProduct: {
      findMany: prismaMocks.erpProductFindMany,
    },
  },
}));

import { createApp } from '../src/app.js';

const userId = 'c0a80123-0000-4000-8000-000000000001';
const otherUserId = 'c0a80123-0000-4000-8000-000000000002';
const batchId = 'c0a80123-0000-4000-8000-000000000010';
const exactErpId = 'c0a80123-0000-4000-8000-000000000020';
const fuzzyErpId = 'c0a80123-0000-4000-8000-000000000021';
const createdAt = new Date('2026-02-03T04:05:06.000Z');
const authorization = `Bearer ${signAccessToken(userId)}`;
const idempotencyKey = 'c0a80123-0000-4000-8000-000000000030';

const parsedItems = [
  {
    part_number: 'MTR-EXACT-1',
    product_name: 'Industrial Motor 1 kW',
    manufacturer: 'Acme Motors',
    source_row: 2,
  },
  {
    part_number: 'PUMP-401',
    product_name: 'Centrifugal Pump 25 mm',
    manufacturer: 'Acme Pumps',
    source_row: 3,
  },
  {
    part_number: 'MISC-999',
    product_name: 'Unrelated office chair',
    manufacturer: 'Office Co',
    source_row: 4,
  },
  {
    part_number: 'REPEAT-001',
    product_name: 'Workshop fastener',
    source_row: 5,
  },
  {
    part_number: 'REPEAT-001',
    product_name: 'Workshop fastener',
    source_row: 6,
  },
];

const erpProducts = [
  {
    id: exactErpId,
    normalizedPartNumber: 'MTR-EXACT-1',
    productName: 'Industrial Motor 1 kW',
    manufacturer: 'Acme Motors',
  },
  {
    id: fuzzyErpId,
    normalizedPartNumber: 'PUMP-402',
    productName: 'Centrifugal Pump 25 mm',
    manufacturer: 'Acme Pumps',
  },
];

function makePersistedBatch(requestHash: string, id = batchId) {
  return {
    id,
    filename: 'catalog.xlsx',
    status: 'PARSED',
    createdAt,
    requestHash,
    items: parsedItems.map((item, index) => ({
      id: `c0a80123-0000-4000-8000-${String(index + 31).padStart(12, '0')}`,
      partNumber: item.part_number,
      normalizedPartNumber: item.part_number,
      productName: item.product_name,
      manufacturer: item.manufacturer ?? null,
      size: null,
      status: 'PENDING',
      duplicateFlag: [true, true, false, false, true][index],
      matchedErpId: index === 0 ? exactErpId : index === 1 ? fuzzyErpId : null,
      matchScore: index === 0 ? 1 : index === 1 ? 0.82 : null,
      sourceRow: item.source_row ?? null,
      sourcePage: null,
      sourceUrl: null,
      fetchedAt: null,
      createdAt,
      updatedAt: createdAt,
    })),
  };
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'persynx-batch-test-'));
}

describe('Batch API', () => {
  let app: ReturnType<typeof createApp>;
  let tempUploadDir: string;

  beforeEach(() => {
    vi.resetAllMocks();
    tempUploadDir = makeTempDir();
    app = createApp({ uploadDir: tempUploadDir });

    const transactionClient = {
      batch: { create: prismaMocks.batchCreate },
      batchItem: { createMany: prismaMocks.batchItemCreateMany },
    };
    prismaMocks.transaction.mockImplementation(async (callback) => callback(transactionClient));
    prismaMocks.batchCreate.mockResolvedValue({
      id: batchId,
      filename: 'catalog.xlsx',
      status: 'PARSED',
      createdAt,
    });
    prismaMocks.batchItemCreateMany.mockResolvedValue({ count: parsedItems.length });
    prismaMocks.erpProductFindMany.mockResolvedValue(erpProducts);
    prismaMocks.historicalBatchItemFindMany.mockResolvedValue([]);
  });

  afterEach(() => {
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  it('requires authentication and validates the batch request before database writes', async () => {
    const unauthenticated = await request(app)
      .post('/api/v1/batches')
      .send({ filename: 'catalog.xlsx', items: [] });
    const malformed = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .send({
        filename: ' ',
        items: [{ part_number: '', product_name: 'Motor', source_row: 0 }],
      });

    expect(unauthenticated.status).toBe(401);
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
    expect(prismaMocks.transaction).not.toHaveBeenCalled();
  });

  it('rejects batches exceeding item or field limits before database writes', async () => {
    const tooManyItems = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .send({
        filename: 'catalog.xlsx',
        items: Array.from({ length: 251 }, () => ({
          part_number: 'PART-1',
          product_name: 'Product',
        })),
      });
    const tooLongFields = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .send({
        filename: 'catalog.xlsx',
        items: [
          {
            part_number: 'P'.repeat(129),
            product_name: 'N'.repeat(257),
          },
        ],
      });

    expect(tooManyItems.status).toBe(400);
    expect(tooManyItems.body.error.code).toBe('VALIDATION_ERROR');
    expect(tooLongFields.status).toBe(400);
    expect(tooLongFields.body.error.code).toBe('VALIDATION_ERROR');
    expect(prismaMocks.transaction).not.toHaveBeenCalled();
  });

  it('persists all rows transactionally and returns exact, fuzzy, none, and repeated-row results', async () => {
    const response = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .send({ filename: ' catalog.xlsx ', items: parsedItems });

    expect(response.status).toBe(201);
    expect(response.body.batch).toMatchObject({
      id: batchId,
      filename: 'catalog.xlsx',
      status: 'PARSED',
      itemCount: 5,
    });
    expect(response.body.batch.items.map((item: { matchClassification: string }) => item.matchClassification)).toEqual([
      'EXACT',
      'FUZZY',
      'NONE',
      'NONE',
      'NONE',
    ]);
    expect(response.body.batch.items.map((item: { duplicateFlag: boolean }) => item.duplicateFlag)).toEqual([
      true,
      true,
      false,
      false,
      true,
    ]);
    expect(response.body.batch.items[0]).toMatchObject({
      matchedErpId: exactErpId,
      matchScore: 1,
      status: 'PENDING',
    });
    expect(response.body.batch.items[1]).toMatchObject({
      matchedErpId: fuzzyErpId,
      status: 'PENDING',
    });
    expect(prismaMocks.historicalBatchItemFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          batch: expect.objectContaining({
            is: expect.objectContaining({ createdById: userId }),
          }),
        }),
      }),
    );
    expect(prismaMocks.transaction).toHaveBeenCalledTimes(1);
    expect(prismaMocks.batchCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        filename: 'catalog.xlsx',
        status: 'PARSED',
        createdById: userId,
      }),
      select: { id: true, filename: true, status: true, createdAt: true },
    });

    const persistedRows = prismaMocks.batchItemCreateMany.mock.calls[0][0].data;
    expect(persistedRows).toHaveLength(5);
    expect(persistedRows.map((item: { sourceRow: number }) => item.sourceRow)).toEqual([
      2,
      3,
      4,
      5,
      6,
    ]);
    expect(persistedRows[0]).toMatchObject({
      normalizedPartNumber: 'MTR-EXACT-1',
      status: 'PENDING',
      duplicateFlag: true,
      matchedErpId: exactErpId,
      matchScore: 1,
    });
    expect(persistedRows[4]).toMatchObject({
      partNumber: 'REPEAT-001',
      duplicateFlag: true,
      matchedErpId: null,
    });
    expect(prismaMocks.batchCreate.mock.calls[0][0].data).not.toHaveProperty(
      'idempotencyKey'
    );
    expect(prismaMocks.batchCreate.mock.calls[0][0].data).not.toHaveProperty(
      'requestHash'
    );
  });

  it('returns the original batch and classifications for a repeated key and payload', async () => {
    const first = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .set('Idempotency-Key', idempotencyKey)
      .send({ filename: 'catalog.xlsx', items: parsedItems });
    const requestHash =
      prismaMocks.batchCreate.mock.calls[0][0].data.requestHash as string;
    prismaMocks.batchFindFirst.mockResolvedValueOnce(
      makePersistedBatch(requestHash, first.body.batch.id)
    );

    const retry = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .set('Idempotency-Key', idempotencyKey)
      .send({ filename: 'catalog.xlsx', items: parsedItems });

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.batch.id).toBe(first.body.batch.id);
    expect(
      retry.body.batch.items.map(
        (item: { matchClassification: string }) => item.matchClassification
      )
    ).toEqual(['EXACT', 'FUZZY', 'NONE', 'NONE', 'NONE']);
    expect(prismaMocks.batchCreate).toHaveBeenCalledTimes(1);
    expect(prismaMocks.batchItemCreateMany).toHaveBeenCalledTimes(1);
  });

  it('returns a conflict when a key is reused with a different payload', async () => {
    await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .set('Idempotency-Key', idempotencyKey)
      .send({ filename: 'catalog.xlsx', items: parsedItems });
    const requestHash =
      prismaMocks.batchCreate.mock.calls[0][0].data.requestHash as string;
    prismaMocks.batchFindFirst.mockResolvedValueOnce(
      makePersistedBatch(requestHash)
    );

    const conflict = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .set('Idempotency-Key', idempotencyKey)
      .send({ filename: 'renamed-catalog.xlsx', items: parsedItems });

    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(conflict.body.error.message).toMatch(/different batch payload/);
    expect(prismaMocks.batchCreate).toHaveBeenCalledTimes(1);
    expect(prismaMocks.batchItemCreateMany).toHaveBeenCalledTimes(1);
  });

  it('handles concurrent requests with the same key without duplicating batch items', async () => {
    let preflightLookups = 0;
    let releasePreflight!: () => void;
    const preflightsComplete = new Promise<void>((resolve) => {
      releasePreflight = resolve;
    });
    let releaseWinnerCommit!: () => void;
    const winnerCommitted = new Promise<void>((resolve) => {
      releaseWinnerCommit = resolve;
    });
    let winningBatch: ReturnType<typeof makePersistedBatch> | null = null;
    const insertedKeys = new Set<string>();

    const transactionClient = {
      batch: { create: prismaMocks.batchCreate },
      batchItem: { createMany: prismaMocks.batchItemCreateMany },
    };
    prismaMocks.transaction.mockImplementation(async (callback) => {
      const result = await callback(transactionClient);
      releaseWinnerCommit();
      return result;
    });
    prismaMocks.batchFindFirst.mockImplementation(async () => {
      if (preflightLookups < 2) {
        preflightLookups += 1;
        if (preflightLookups === 2) releasePreflight();
        await preflightsComplete;
        return null;
      }
      return winningBatch;
    });
    prismaMocks.batchCreate.mockImplementation(async (args) => {
      const uniqueKey = `${args.data.createdById}:${args.data.idempotencyKey}`;
      if (insertedKeys.has(uniqueKey)) {
        await winnerCommitted;
        throw Object.assign(new Error('unique constraint'), { code: 'P2002' });
      }
      insertedKeys.add(uniqueKey);
      winningBatch = makePersistedBatch(args.data.requestHash, args.data.id);
      return {
        id: args.data.id,
        filename: args.data.filename,
        status: 'PARSED',
        createdAt,
      };
    });

    const send = () =>
      request(app)
        .post('/api/v1/batches')
        .set('Authorization', authorization)
        .set('Idempotency-Key', idempotencyKey)
        .send({ filename: 'catalog.xlsx', items: parsedItems });
    const [first, second] = await Promise.all([send(), send()]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(first.body.batch.id).toBe(second.body.batch.id);
    expect(prismaMocks.batchCreate).toHaveBeenCalledTimes(2);
    expect(prismaMocks.batchItemCreateMany).toHaveBeenCalledTimes(1);
  });

  it('scopes an idempotency key to its authenticated user', async () => {
    const otherAuthorization = `Bearer ${signAccessToken(otherUserId)}`;
    prismaMocks.batchCreate.mockImplementation(async (args) => ({
      id: args.data.id,
      filename: args.data.filename,
      status: 'PARSED',
      createdAt,
    }));
    const first = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .set('Idempotency-Key', idempotencyKey)
      .send({ filename: 'catalog.xlsx', items: parsedItems });
    const second = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', otherAuthorization)
      .set('Idempotency-Key', idempotencyKey)
      .send({ filename: 'catalog.xlsx', items: parsedItems });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.batch.id).not.toBe(second.body.batch.id);
    expect(prismaMocks.batchCreate).toHaveBeenCalledTimes(2);
    expect(
      prismaMocks.batchCreate.mock.calls.map(
        (call: [{ data: { createdById: string; idempotencyKey: string } }]) =>
          call[0].data.createdById
      )
    ).toEqual([userId, otherUserId]);
    expect(
      prismaMocks.batchCreate.mock.calls.map(
        (call: [{ data: { idempotencyKey: string } }]) =>
          call[0].data.idempotencyKey
      )
    ).toEqual([idempotencyKey, idempotencyKey]);
  });

  it('creates an empty parsed batch without attempting an empty item insertion', async () => {
    const response = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .send({ filename: 'empty.xlsx', items: [] });

    expect(response.status).toBe(201);
    expect(response.body.batch.itemCount).toBe(0);
    expect(response.body.batch.items).toEqual([]);
    expect(prismaMocks.batchItemCreateMany).not.toHaveBeenCalled();
    expect(prismaMocks.erpProductFindMany).not.toHaveBeenCalled();
  });

  it('rolls back batch creation when item persistence fails', async () => {
    prismaMocks.batchItemCreateMany.mockRejectedValue(new Error('item insert failed'));

    const response = await request(app)
      .post('/api/v1/batches')
      .set('Authorization', authorization)
      .send({ filename: 'catalog.xlsx', items: parsedItems });

    expect(response.status).toBe(500);
    expect(prismaMocks.transaction).toHaveBeenCalledTimes(1);
    expect(prismaMocks.batchCreate).toHaveBeenCalledTimes(1);
    expect(prismaMocks.batchItemCreateMany).toHaveBeenCalledTimes(1);
  });

  it('retrieves only the authenticated user’s batch and includes ordered persisted items', async () => {
    prismaMocks.batchFindFirst.mockResolvedValue({
      id: batchId,
      filename: 'catalog.xlsx',
      status: 'PARSED',
      createdAt,
      items: [
        {
          id: exactErpId,
          partNumber: 'MTR-EXACT-1',
          normalizedPartNumber: 'MTR-EXACT-1',
          productName: 'Industrial Motor 1 kW',
          manufacturer: 'Acme Motors',
          size: null,
          status: 'PENDING',
          duplicateFlag: true,
          matchedErpId: exactErpId,
          matchScore: 1,
          sourceRow: 2,
          sourcePage: null,
          sourceUrl: null,
          fetchedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
      ],
    });

    const response = await request(app)
      .get(`/api/v1/batches/${batchId}`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);
    expect(prismaMocks.batchFindFirst).toHaveBeenCalledWith({
      where: { id: batchId, createdById: userId },
      select: expect.objectContaining({
        items: expect.objectContaining({
          orderBy: [{ sourceRow: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
      }),
    });
    expect(response.body.batch.itemCount).toBe(1);
    expect(response.body.batch.items[0]).toMatchObject({
      duplicateFlag: true,
      matchedErpId: exactErpId,
      matchScore: 1,
      matchClassification: 'EXACT',
      status: 'PENDING',
    });
  });

  it('returns 404 for missing or another user’s batch and rejects missing authentication', async () => {
    prismaMocks.batchFindFirst.mockResolvedValue(null);

    const unauthenticated = await request(app).get(`/api/v1/batches/${batchId}`);
    const otherOwner = await request(app)
      .get(`/api/v1/batches/${batchId}`)
      .set('Authorization', `Bearer ${signAccessToken(otherUserId)}`);

    expect(unauthenticated.status).toBe(401);
    expect(otherOwner.status).toBe(404);
    expect(prismaMocks.batchFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: batchId, createdById: otherUserId },
      }),
    );
  });
});
