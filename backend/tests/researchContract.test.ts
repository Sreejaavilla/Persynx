import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  BulkReviewRequestSchema,
  ListResultsQuerySchema,
  ResearchItemResultSchema,
  ResearchItemResultSummarySchema,
  ResearchRunDetailsSchema,
  ResearchRunSchema,
  ResearchRunStatusSchema,
} from '@persynx/types';
import { signAccessToken } from '../src/auth/auth.js';
import { createApp } from '../src/app.js';

const runId = 'c0a80123-0000-4000-8000-000000000001';
const batchId = 'c0a80123-0000-4000-8000-000000000002';
const itemId = 'c0a80123-0000-4000-8000-000000000003';
const resultId = 'c0a80123-0000-4000-8000-000000000004';
const sourceId = 'c0a80123-0000-4000-8000-000000000005';
const assetId = 'c0a80123-0000-4000-8000-000000000006';
const createdAt = '2026-02-03T04:05:06.000Z';

const counts = {
  QUEUED: 0,
  RUNNING: 1,
  NEEDS_REVIEW: 1,
  NO_MATCH: 0,
  FAILED: 0,
  APPROVED: 0,
  REJECTED: 0,
  SYNCED: 0,
};

const validRun = {
  id: runId,
  batchId,
  status: 'RUNNING',
  totalItems: 2,
  completedItems: 1,
  failedItems: 0,
  counts,
  error: null,
  startedAt: createdAt,
  finishedAt: null,
  createdAt,
  updatedAt: createdAt,
};

const validSpecs = {
  productTitle: 'Deep Groove Ball Bearing 6205-2RS1',
  description: 'Single row deep groove ball bearing.',
  partNumberOnPage: '6205-2RS1',
  partNumberFound: true,
  dimensions: '25 x 52 x 15 mm',
  weight: '0.13 kg',
  material: 'Bearing steel',
  operatingTemperature: '-30 to +100 °C',
  ratings: [{ name: 'Basic dynamic load rating', value: '14.8', unit: 'kN' }],
  otherSpecs: [],
  evidence: {
    description: 'Single row deep groove ball bearing.',
    dimensions: 'd 25 mm D 52 mm B 15 mm',
    weight: 'Mass bearing 0.13 kg',
    material: 'Bearing steel',
    operatingTemperature: 'Operating temperature -30 to +100 °C',
  },
  modelConfidence: 0.92,
};

const validResult = {
  id: resultId,
  runId,
  itemId,
  item: {
    id: itemId,
    partNumber: '6205-2RS1',
    productName: 'Deep Groove Ball Bearing',
    manufacturer: 'SKF',
    matchClassification: 'EXACT',
    matchedErpId: null,
  },
  status: 'NEEDS_REVIEW',
  stage: null,
  productSpecs: validSpecs,
  reviewedSpecs: null,
  confidence: 0.91,
  sources: [
    {
      id: sourceId,
      url: 'https://example.com/products/6205',
      finalUrl: 'https://example.com/products/6205',
      title: '6205-2RS1',
      domain: 'example.com',
      rank: 1,
      score: 0.95,
      used: true,
      httpStatus: 200,
      fetchedAt: createdAt,
      contentSha256: 'a'.repeat(64),
    },
  ],
  assets: [
    {
      id: assetId,
      kind: 'DATASHEET',
      url: 'https://example.com/6205.pdf',
      title: 'Datasheet',
      mimeType: 'application/pdf',
      sourceId,
    },
  ],
  error: null,
  attempts: 1,
  extractionRetried: false,
  model: 'test-model',
  promptVersion: 'v1',
  review: null,
  erpSync: null,
  createdAt,
  updatedAt: createdAt,
};

describe('Research contract', () => {
  it('parses a valid research run', () => {
    expect(ResearchRunSchema.safeParse(validRun).success).toBe(true);
  });

  it('parses a valid research item result', () => {
    expect(ResearchItemResultSchema.safeParse(validResult).success).toBe(true);
  });

  it('parses valid research run details', () => {
    expect(
      ResearchRunDetailsSchema.safeParse({
        researchRun: validRun,
        items: [validResult],
      }).success,
    ).toBe(true);
  });

  it('parses a valid lightweight result summary', () => {
    const summary = {
      ...validResult,
      productSpecs: undefined,
      reviewedSpecs: undefined,
      sources: undefined,
      assets: undefined,
      productTitle: 'Deep Groove Ball Bearing',
      sourceCount: 1,
      primarySourceUrl: 'https://example.com/products/6205',
    };
    delete (summary as { productSpecs?: unknown }).productSpecs;
    delete (summary as { reviewedSpecs?: unknown }).reviewedSpecs;
    delete (summary as { sources?: unknown }).sources;
    delete (summary as { assets?: unknown }).assets;

    expect(ResearchItemResultSummarySchema.safeParse(summary).success).toBe(true);
  });

  it('rejects an invalid research run status', () => {
    expect(ResearchRunStatusSchema.safeParse('PAUSED').success).toBe(false);
  });

  it('rejects an invalid research item status', () => {
    expect(ResearchItemResultSchema.safeParse({ ...validResult, status: 'PAUSED' }).success).toBe(false);
  });

  it('requires a reason for a bulk reject', () => {
    expect(
      BulkReviewRequestSchema.safeParse({
        resultIds: [resultId],
        action: 'reject',
      }).success,
    ).toBe(false);
  });

  it('accepts a bulk reject with a reason', () => {
    expect(
      BulkReviewRequestSchema.safeParse({
        resultIds: [resultId],
        action: 'reject',
        reason: 'Incorrect manufacturer match',
      }).success,
    ).toBe(true);
  });

  it('parses a CSV status filter', () => {
    const parsed = ListResultsQuerySchema.safeParse({
      status: 'NEEDS_REVIEW,FAILED',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toEqual(['NEEDS_REVIEW', 'FAILED']);
    }
  });

  it('validates a success-shaped error envelope as invalid', () => {
    expect(
      ApiErrorSchema.safeParse({
        success: true,
        error: { code: 'NOT_IMPLEMENTED', message: 'Not implemented' },
      }).success,
    ).toBe(false);
  });

  it('validates an error envelope', () => {
    expect(
      ApiErrorSchema.safeParse({
        success: false,
        error: {
          code: 'NOT_IMPLEMENTED',
          message: 'Not implemented',
          issues: [{ path: 'status', message: 'Invalid status' }],
        },
      }).success,
    ).toBe(true);
  });
});

describe('Research route stubs', () => {
  it('returns 401 for a research run request without a token', async () => {
    const app = createApp();
    const response = await request(app).get('/api/v1/research-runs/x');

    expect(response.status).toBe(401);
  });

  it('returns 501 for a research run request with a valid token', async () => {
    const app = createApp();
    const response = await request(app)
      .get('/api/v1/research-runs/x')
      .set('Authorization', `Bearer ${signAccessToken('contract-test-user')}`);

    expect(response.status).toBe(501);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'NOT_IMPLEMENTED',
        message: 'Not implemented',
      },
    });
  });
});
