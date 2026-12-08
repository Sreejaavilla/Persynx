import { createHash, randomUUID } from 'node:crypto';
import { BatchItemStatus, BatchStatus } from '../generated/prisma/client.js';
import { Router } from 'express';
import { z } from 'zod';
import { ParsedItemSchema } from '@persynx/types';
import { prisma } from '../config/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { authenticate } from '../middleware/auth.js';
import { classifyParsedItems } from '../services/duplicateClassification.js';

const MAX_BATCH_ITEMS = 250;
const MAX_PART_NUMBER_LENGTH = 128;
const MAX_OTHER_FIELD_LENGTH = 256;

const batchItemsSchema = z
  .array(ParsedItemSchema)
  .max(MAX_BATCH_ITEMS, `A batch can contain at most ${MAX_BATCH_ITEMS} items.`)
  .superRefine((items, context) => {
    items.forEach((item, index) => {
      const fieldLimits = [
        ['part_number', item.part_number, MAX_PART_NUMBER_LENGTH],
        ['product_name', item.product_name, MAX_OTHER_FIELD_LENGTH],
        ['manufacturer', item.manufacturer, MAX_OTHER_FIELD_LENGTH],
        ['size', item.size, MAX_OTHER_FIELD_LENGTH],
      ] as const;

      for (const [field, value, limit] of fieldLimits) {
        if (value !== undefined && value.length > limit) {
          context.addIssue({
            code: 'custom',
            path: [index, field],
            message: `${field} must be ${limit} characters or fewer.`,
          });
        }
      }
    });
  });

const createBatchRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  items: batchItemsSchema,
});

const batchIdSchema = z.string().uuid();
const idempotencyKeySchema = z.string().uuid();

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new AppError('A valid access token is required.', 401, 'UNAUTHORIZED');
  }
  return userId;
}

function matchClassificationFromScore(score: number | null): 'EXACT' | 'FUZZY' | 'NONE' {
  if (score === null) {
    return 'NONE';
  }
  return score === 1 ? 'EXACT' : 'FUZZY';
}

async function findIdempotentBatch(createdById: string, idempotencyKey: string) {
  return prisma.batch.findFirst({
    where: { createdById, idempotencyKey },
    select: {
      id: true,
      filename: true,
      status: true,
      createdAt: true,
      requestHash: true,
      items: {
        orderBy: [{ sourceRow: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          partNumber: true,
          normalizedPartNumber: true,
          productName: true,
          manufacturer: true,
          size: true,
          status: true,
          duplicateFlag: true,
          matchedErpId: true,
          matchScore: true,
          sourceRow: true,
          sourcePage: true,
          sourceUrl: true,
          fetchedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });
}

type IdempotentBatch = NonNullable<
  Awaited<ReturnType<typeof findIdempotentBatch>>
>;

function canonicalizeRequestPayload(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeRequestPayload);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nestedValue]) => [
          key,
          canonicalizeRequestPayload(nestedValue),
        ])
    );
  }
  return value;
}

function hashBatchRequest(payload: unknown): string {
  const canonicalPayload = JSON.stringify(canonicalizeRequestPayload(payload));
  if (canonicalPayload === undefined) {
    throw new Error('Unable to serialize the batch request payload.');
  }
  return createHash('sha256').update(canonicalPayload).digest('hex');
}

function serializeIdempotentBatch(batch: IdempotentBatch) {
  return {
    id: batch.id,
    filename: batch.filename,
    status: batch.status,
    createdAt: batch.createdAt,
    itemCount: batch.items.length,
    items: batch.items.map((item) => ({
      ...item,
      matchClassification: matchClassificationFromScore(item.matchScore),
    })),
  };
}

function assertMatchingIdempotentPayload(
  batch: IdempotentBatch,
  requestHash: string
): void {
  if (batch.requestHash !== requestHash) {
    throw new AppError(
      'This Idempotency-Key has already been used with a different batch payload.',
      409,
      'IDEMPOTENCY_KEY_REUSED',
    );
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

export const batchesRouter = Router();

batchesRouter.post('/', authenticate, async (req, res) => {
  const { filename, items } = createBatchRequestSchema.parse(req.body);
  const userId = requireUserId(req.userId);
  const headerIdempotencyKey = req.get('Idempotency-Key');
  const idempotencyKey =
    headerIdempotencyKey === undefined
      ? undefined
      : idempotencyKeySchema.parse(headerIdempotencyKey);
  const requestHash = idempotencyKey
    ? hashBatchRequest(req.body)
    : undefined;

  if (idempotencyKey && requestHash) {
    const existingBatch = await findIdempotentBatch(userId, idempotencyKey);
    if (existingBatch) {
      assertMatchingIdempotentPayload(existingBatch, requestHash);
      res.status(200).json({
        success: true,
        batch: serializeIdempotentBatch(existingBatch),
      });
      return;
    }
  }

  const batchId = randomUUID();

  const classifiedItems = await classifyParsedItems(items, {
    userId,
    currentBatchId: batchId,
  });

  const persistedItems = classifiedItems.map((item) => {
    if (!item.normalizedPartNumber) {
      throw new AppError(
        'Each parsed item must have a valid part number.',
        400,
        'INVALID_PART_NUMBER',
      );
    }

    return {
      batchId,
      partNumber: item.part_number,
      normalizedPartNumber: item.normalizedPartNumber,
      productName: item.product_name,
      manufacturer: item.manufacturer ?? null,
      size: item.size ?? null,
      status: BatchItemStatus.PENDING,
      duplicateFlag: item.duplicateFlag,
      matchedErpId: item.matchedErpId,
      matchScore: item.matchScore,
      sourceRow: item.source_row ?? null,
    };
  });

  let batch: {
    id: string;
    filename: string;
    status: BatchStatus;
    createdAt: Date;
  };
  try {
    batch = await prisma.$transaction(async (transaction) => {
      const createdBatch = await transaction.batch.create({
        data: {
          id: batchId,
          filename,
          status: BatchStatus.PARSED,
          createdById: userId,
          ...(idempotencyKey && requestHash
            ? { idempotencyKey, requestHash }
            : {}),
        },
        select: {
          id: true,
          filename: true,
          status: true,
          createdAt: true,
        },
      });

      if (persistedItems.length > 0) {
        await transaction.batchItem.createMany({
          data: persistedItems,
        });
      }

      return createdBatch;
    });
  } catch (error) {
    if (idempotencyKey && requestHash && isUniqueConstraintError(error)) {
      const existingBatch = await findIdempotentBatch(userId, idempotencyKey);
      if (existingBatch) {
        assertMatchingIdempotentPayload(existingBatch, requestHash);
        res.status(200).json({
          success: true,
          batch: serializeIdempotentBatch(existingBatch),
        });
        return;
      }
    }
    throw error;
  }

  res.status(201).json({
    success: true,
    batch: {
      ...batch,
      itemCount: classifiedItems.length,
      items: classifiedItems.map((item) => ({
        partNumber: item.part_number,
        normalizedPartNumber: item.normalizedPartNumber,
        productName: item.product_name,
        manufacturer: item.manufacturer ?? null,
        size: item.size ?? null,
        sourceRow: item.source_row ?? null,
        status: BatchItemStatus.PENDING,
        duplicateFlag: item.duplicateFlag,
        matchedErpId: item.matchedErpId,
        matchScore: item.matchScore,
        matchClassification: item.matchClassification,
      })),
    },
  });
});

batchesRouter.get('/:id', authenticate, async (req, res) => {
  const userId = requireUserId(req.userId);
  const batchId = batchIdSchema.parse(req.params.id);
  const batch = await prisma.batch.findFirst({
    where: {
      id: batchId,
      createdById: userId,
    },
    select: {
      id: true,
      filename: true,
      status: true,
      createdAt: true,
      items: {
        orderBy: [{ sourceRow: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          partNumber: true,
          normalizedPartNumber: true,
          productName: true,
          manufacturer: true,
          size: true,
          status: true,
          duplicateFlag: true,
          matchedErpId: true,
          matchScore: true,
          sourceRow: true,
          sourcePage: true,
          sourceUrl: true,
          fetchedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });

  if (!batch) {
    throw new AppError('Batch not found.', 404, 'BATCH_NOT_FOUND');
  }

  res.status(200).json({
    success: true,
    batch: {
      ...batch,
      itemCount: batch.items.length,
      items: batch.items.map((item) => ({
        ...item,
        matchClassification: matchClassificationFromScore(item.matchScore),
      })),
    },
  });
});
