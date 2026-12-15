/**
 * types/research.ts — FROZEN research/review/sync/report contract (proposed).
 * Single source of truth for backend (Zod request/response validation) and
 * frontend (TypeScript types + optional runtime parsing of responses).
 *
 * Conventions copied from existing main:
 *  - success envelope:  { success: true, ...payload }
 *  - error envelope:    { success: false, error: { code, message, issues? } }
 *  - dates are ISO-8601 strings on the wire
 *  - all routes live under /api/v1 and require `Authorization: Bearer <jwt>`
 */
import { z } from 'zod';
import { ProductSpecsSchema } from './specs';

const uuid = z.string().uuid();
const isoDate = z.string().datetime();

/* ---------- enums ---------- */

// Run-level lifecycle (one value per ResearchRun).
export const ResearchRunStatusSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'COMPLETED', // every item reached a non-QUEUED/RUNNING state (failures allowed; see counts)
  'FAILED', // run-level fatal error (e.g. LLM misconfigured); items may be partially done
  'CANCELLED',
]);

// Item-level lifecycle (one value per ResearchItemResult). Independent of run status.
export const ResearchItemStatusSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'NEEDS_REVIEW', // extraction succeeded and validated; waiting for a human
  'NO_MATCH', // no acceptable candidate page / part number not found on page
  'FAILED', // technical failure (timeout, LLM error, schema failure after retry)
  'APPROVED',
  'REJECTED',
  'SYNCED', // written to ErpProduct
]);

// Fine-grained progress marker while status === 'RUNNING'.
export const ResearchStageSchema = z.enum(['SEARCH', 'FETCH', 'PARSE', 'EXTRACT', 'PERSIST']);

export const ResearchAssetKindSchema = z.enum(['IMAGE', 'DATASHEET', 'CAD', 'OTHER']);
export const ErpLinkModeSchema = z.enum(['UPDATE_MATCHED', 'CREATE_NEW']);
export const MatchClassificationSchema = z.enum(['EXACT', 'FUZZY', 'NONE']);

/* ---------- building blocks ---------- */

export const ResearchErrorSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().min(1).max(1000),
});

export const ResearchSourceSchema = z.object({
  id: uuid,
  url: z.string().url(),
  finalUrl: z.string().url().nullable(), // after redirects
  title: z.string().nullable(),
  domain: z.string().min(1),
  rank: z.number().int().min(1), // 1 = best candidate
  score: z.number().min(0).max(1), // ranker score
  used: z.boolean(), // true = this page produced the stored specs
  httpStatus: z.number().int().nullable(),
  fetchedAt: isoDate.nullable(),
  contentSha256: z.string().length(64).nullable(),
});

export const ResearchAssetSchema = z.object({
  id: uuid,
  kind: ResearchAssetKindSchema,
  url: z.string().url(),
  title: z.string().nullable(),
  mimeType: z.string().nullable(),
  sourceId: uuid.nullable(),
});

export const ResearchItemRefSchema = z.object({
  id: uuid, // BatchItem.id
  partNumber: z.string(),
  productName: z.string(),
  manufacturer: z.string().nullable(),
  matchClassification: MatchClassificationSchema,
  matchedErpId: uuid.nullable(),
});

export const ReviewMetaSchema = z.object({
  reviewedById: uuid.nullable(),
  reviewedAt: isoDate.nullable(),
  note: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  erpLinkMode: ErpLinkModeSchema.nullable(),
});

export const ErpSyncMetaSchema = z.object({
  erpProductId: uuid,
  syncedAt: isoDate,
});

/* ---------- ResearchRun ---------- */

export const ResearchRunCountsSchema = z.object({
  QUEUED: z.number().int().min(0),
  RUNNING: z.number().int().min(0),
  NEEDS_REVIEW: z.number().int().min(0),
  NO_MATCH: z.number().int().min(0),
  FAILED: z.number().int().min(0),
  APPROVED: z.number().int().min(0),
  REJECTED: z.number().int().min(0),
  SYNCED: z.number().int().min(0),
});

export const ResearchRunSchema = z.object({
  id: uuid,
  batchId: uuid,
  status: ResearchRunStatusSchema,
  totalItems: z.number().int().min(0),
  // completedItems = totalItems - QUEUED - RUNNING (derived at read time, never stored)
  completedItems: z.number().int().min(0),
  // failedItems = counts.FAILED (NO_MATCH is reported separately in counts)
  failedItems: z.number().int().min(0),
  counts: ResearchRunCountsSchema,
  error: ResearchErrorSchema.nullable(),
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
});

/* ---------- ResearchItemResult ---------- */

export const ResearchItemResultSchema = z.object({
  id: uuid,
  runId: uuid,
  itemId: uuid, // BatchItem.id (kept as `itemId` to match the agreed conceptual contract)
  item: ResearchItemRefSchema,
  status: ResearchItemStatusSchema,
  stage: ResearchStageSchema.nullable(),
  productSpecs: ProductSpecsSchema.nullable(), // exactly what the extractor returned
  reviewedSpecs: ProductSpecsSchema.nullable(), // reviewer-corrected copy, if any
  confidence: z.number().min(0).max(1).nullable(), // system-computed, NOT the model's own number
  sources: z.array(ResearchSourceSchema),
  assets: z.array(ResearchAssetSchema),
  error: ResearchErrorSchema.nullable(),
  attempts: z.number().int().min(0),
  extractionRetried: z.boolean(),
  model: z.string().nullable(),
  promptVersion: z.string().nullable(),
  review: ReviewMetaSchema.nullable(),
  erpSync: ErpSyncMetaSchema.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
});

// Lightweight row for tables/queues (no sources/assets/full specs).
export const ResearchItemResultSummarySchema = ResearchItemResultSchema.omit({
  productSpecs: true,
  reviewedSpecs: true,
  sources: true,
  assets: true,
}).extend({
  productTitle: z.string().nullable(),
  sourceCount: z.number().int().min(0),
  primarySourceUrl: z.string().url().nullable(),
});

export const ResearchRunDetailsSchema = z.object({
  researchRun: ResearchRunSchema,
  items: z.array(ResearchItemResultSchema),
});

/* ---------- pagination ---------- */

export const PageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const PaginationSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

/* ---------- requests ---------- */

export const StartResearchRunRequestSchema = z.object({
  itemIds: z.array(uuid).min(1).max(250).optional(), // default: all eligible items in batch
  includeExactDuplicates: z.boolean().default(false), // false => EXACT ERP matches are skipped
});

export const ListResultsQuerySchema = PageQuerySchema.extend({
  status: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(ResearchItemStatusSchema).min(1))
    .optional(), // e.g. ?status=NEEDS_REVIEW,FAILED
  sort: z.enum(['createdAt', 'confidence', 'partNumber']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export const ApproveResultRequestSchema = z.object({
  reviewedSpecs: ProductSpecsSchema.optional(), // only if the reviewer corrected something
  note: z.string().trim().max(500).optional(),
  // REQUIRED when item.matchClassification === 'FUZZY' (server enforces -> 400 ERP_LINK_MODE_REQUIRED)
  erpLinkMode: ErpLinkModeSchema.optional(),
});

export const RejectResultRequestSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const BulkReviewRequestSchema = z
  .object({
    resultIds: z.array(uuid).min(1).max(100),
    action: z.enum(['approve', 'reject']),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((v) => v.action !== 'reject' || !!v.reason, {
    path: ['reason'],
    message: 'reason is required when action is "reject"',
  });

export const ErpSyncRequestSchema = z.object({
  resultIds: z.array(uuid).min(1).max(250).optional(), // default: all APPROVED, not yet synced
});

export const ListErpProductsQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(), // part number or name substring
  manufacturer: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(['updatedAt', 'partNumber', 'productName']).default('updatedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const ListBatchesQuerySchema = PageQuerySchema;

/* ---------- responses ---------- */

export const ApiErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export const StartResearchRunResponseSchema = z.object({
  success: z.literal(true),
  run: ResearchRunSchema,
  skippedItemIds: z.array(uuid), // EXACT duplicates skipped by default
});
export const ResearchRunResponseSchema = z.object({ success: z.literal(true), run: ResearchRunSchema });
export const ListResearchRunsResponseSchema = z.object({
  success: z.literal(true),
  runs: z.array(ResearchRunSchema),
});
export const ListResultsResponseSchema = z.object({
  success: z.literal(true),
  results: z.array(ResearchItemResultSummarySchema),
  pagination: PaginationSchema,
});
export const ResultDetailResponseSchema = z.object({
  success: z.literal(true),
  result: ResearchItemResultSchema,
});

export const BulkReviewResponseSchema = z.object({
  success: z.literal(true),
  updated: z.array(uuid),
  failed: z.array(z.object({ resultId: uuid, error: ResearchErrorSchema })),
});

export const ErpSyncResponseSchema = z.object({
  success: z.literal(true),
  synced: z.array(
    z.object({ resultId: uuid, erpProductId: uuid, action: z.enum(['CREATED', 'UPDATED']) }),
  ),
  skipped: z.array(z.object({ resultId: uuid, reason: z.string() })),
  failed: z.array(z.object({ resultId: uuid, error: ResearchErrorSchema })),
});

export const ErpProductSchema = z.object({
  id: uuid,
  partNumber: z.string(),
  normalizedPartNumber: z.string(),
  productName: z.string(),
  manufacturer: z.string().nullable(),
  size: z.string().nullable(),
  specs: z.unknown().nullable(),
  imagePath: z.string().nullable(), // v1: holds a source URL, not a local file path
  datasheetPath: z.string().nullable(), // v1: holds a source URL, not a local file path
  createdAt: isoDate,
  updatedAt: isoDate,
});
export const ListErpProductsResponseSchema = z.object({
  success: z.literal(true),
  products: z.array(ErpProductSchema),
  pagination: PaginationSchema,
});
export const ErpProductResponseSchema = z.object({
  success: z.literal(true),
  product: ErpProductSchema,
});

export const BatchSummarySchema = z.object({
  id: uuid,
  filename: z.string(),
  status: z.enum(['UPLOADED', 'PARSING', 'PARSED', 'PROCESSING', 'COMPLETED', 'FAILED']),
  itemCount: z.number().int().min(0),
  latestRunId: uuid.nullable(),
  latestRunStatus: ResearchRunStatusSchema.nullable(),
  createdAt: isoDate,
});
export const ListBatchesResponseSchema = z.object({
  success: z.literal(true),
  batches: z.array(BatchSummarySchema),
  pagination: PaginationSchema,
});

export const BatchReportSchema = z.object({
  batchId: uuid,
  filename: z.string(),
  generatedAt: isoDate,
  items: z.object({
    total: z.number().int().min(0),
    exactDuplicates: z.number().int().min(0),
    fuzzyDuplicates: z.number().int().min(0),
    noMatch: z.number().int().min(0), // ERP classification NONE
  }),
  research: z.object({
    runId: uuid.nullable(),
    runStatus: ResearchRunStatusSchema.nullable(),
    counts: ResearchRunCountsSchema,
    averageConfidence: z.number().min(0).max(1).nullable(),
    retriedExtractions: z.number().int().min(0),
  }),
  fieldCoverage: z.array(
    z.object({
      field: z.enum(['dimensions', 'material', 'operatingTemperature', 'weight', 'description']),
      populated: z.number().int().min(0),
      total: z.number().int().min(0),
    }),
  ),
  failuresByCode: z.array(z.object({ code: z.string(), count: z.number().int().min(0) })),
});
export const BatchReportResponseSchema = z.object({
  success: z.literal(true),
  report: BatchReportSchema,
});

/* ---------- inferred TypeScript types ---------- */

export type ResearchRunStatus = z.infer<typeof ResearchRunStatusSchema>;
export type ResearchItemStatus = z.infer<typeof ResearchItemStatusSchema>;
export type ResearchStage = z.infer<typeof ResearchStageSchema>;
export type ResearchAssetKind = z.infer<typeof ResearchAssetKindSchema>;
export type ErpLinkMode = z.infer<typeof ErpLinkModeSchema>;
export type ResearchError = z.infer<typeof ResearchErrorSchema>;
export type ResearchSource = z.infer<typeof ResearchSourceSchema>;
export type ResearchAsset = z.infer<typeof ResearchAssetSchema>;
export type ResearchRun = z.infer<typeof ResearchRunSchema>;
export type ResearchRunCounts = z.infer<typeof ResearchRunCountsSchema>;
export type ResearchItemResult = z.infer<typeof ResearchItemResultSchema>;
export type ResearchItemResultSummary = z.infer<typeof ResearchItemResultSummarySchema>;
export type ResearchRunDetails = z.infer<typeof ResearchRunDetailsSchema>;
export type StartResearchRunRequest = z.infer<typeof StartResearchRunRequestSchema>;
export type ApproveResultRequest = z.infer<typeof ApproveResultRequestSchema>;
export type RejectResultRequest = z.infer<typeof RejectResultRequestSchema>;
export type BulkReviewRequest = z.infer<typeof BulkReviewRequestSchema>;
export type ErpSyncRequest = z.infer<typeof ErpSyncRequestSchema>;
export type ErpSyncResponse = z.infer<typeof ErpSyncResponseSchema>;
export type ErpProduct = z.infer<typeof ErpProductSchema>;
export type BatchSummary = z.infer<typeof BatchSummarySchema>;
export type BatchReport = z.infer<typeof BatchReportSchema>;
export type Pagination = z.infer<typeof PaginationSchema>;
