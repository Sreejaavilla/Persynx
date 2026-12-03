import { z } from 'zod';

/**
 * Helper to preprocess optional string fields:
 * trims whitespace and converts empty strings / null to undefined.
 */
const optionalTrimmedString = z.preprocess((val) => {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number' || typeof val === 'boolean') {
    const s = String(val).trim();
    return s.length > 0 ? s : undefined;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return val;
}, z.string().min(1).optional());

const requiredTrimmedString = (fieldName: string) =>
  z.preprocess(
    (val) => {
      if (val === null || val === undefined) return '';
      if (typeof val === 'number' || typeof val === 'boolean') {
        return String(val).trim();
      }
      return typeof val === 'string' ? val.trim() : val;
    },
    z.string().min(1, `${fieldName} is required`)
  );

export const ItemStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SYNCED']);
export type ItemStatus = z.infer<typeof ItemStatusSchema>;

export const DuplicateResultSchema = z.enum(['EXACT', 'FUZZY', 'NONE']);
export type DuplicateResult = z.infer<typeof DuplicateResultSchema>;

/**
 * Core ParsedItem schema shared between parser, upload API, frontend, and Person A integration.
 */
export const ParsedItemSchema = z.object({
  part_number: requiredTrimmedString('part_number'),
  product_name: requiredTrimmedString('product_name'),
  manufacturer: optionalTrimmedString,
  size: optionalTrimmedString,
  source_row: z.union([z.number().int().positive(), z.string().trim().min(1)]).optional(),
  // Future / Person A integration compatibility fields
  status: ItemStatusSchema.optional(),
  duplicate_result: DuplicateResultSchema.nullable().optional(),
  source_url: z.string().url().nullable().optional(),
  fetched_at: z.string().datetime().nullable().optional(),
});

export type ParsedItem = z.infer<typeof ParsedItemSchema>;

export const ColumnMappingTargetSchema = z.enum([
  'part_number',
  'product_name',
  'manufacturer',
  'size',
]);
export type ColumnMappingTarget = z.infer<typeof ColumnMappingTargetSchema>;

export const ManualColumnMappingSchema = z.object({
  part_number: z.string().trim().min(1).optional(),
  product_name: z.string().trim().min(1).optional(),
  manufacturer: z.string().trim().min(1).nullable().optional(),
  size: z.string().trim().min(1).nullable().optional(),
});
export type ManualColumnMapping = z.infer<typeof ManualColumnMappingSchema>;

export const MappingSuggestionEntrySchema = z.object({
  suggested_column: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  matched_alias: z.string().nullable().optional(),
});
export type MappingSuggestionEntry = z.infer<typeof MappingSuggestionEntrySchema>;

export const MappingSuggestionsSchema = z.object({
  part_number: MappingSuggestionEntrySchema,
  product_name: MappingSuggestionEntrySchema,
  manufacturer: MappingSuggestionEntrySchema,
  size: MappingSuggestionEntrySchema,
});
export type MappingSuggestions = z.infer<typeof MappingSuggestionsSchema>;

export const ValidationErrorDetailSchema = z.object({
  source_row: z.union([z.number().int().positive(), z.string()]).optional(),
  field: z.string(),
  message: z.string(),
  raw_data: z.record(z.unknown()).optional(),
});
export type ValidationErrorDetail = z.infer<typeof ValidationErrorDetailSchema>;

export const ParseWarningSchema = z.object({
  code: z.string(),
  message: z.string(),
  source_row: z.union([z.number().int().positive(), z.string()]).optional(),
  raw_text: z.string().optional(),
});
export type ParseWarning = z.infer<typeof ParseWarningSchema>;

export const PreviewRowStatusSchema = z.enum(['VALID', 'WARNING', 'INVALID']);
export type PreviewRowStatus = z.infer<typeof PreviewRowStatusSchema>;

export const PreviewItemRowSchema = z.object({
  row_index: z.number().int().positive(),
  source_row: z.union([z.number().int().positive(), z.string()]).optional(),
  part_number: z.string(),
  product_name: z.string(),
  manufacturer: z.string().optional(),
  size: z.string().optional(),
  validation_status: PreviewRowStatusSchema,
  validation_messages: z.array(z.string()),
  status: ItemStatusSchema.default('PENDING'),
  duplicate_result: DuplicateResultSchema.nullable().default(null),
  source_url: z.string().url().nullable().optional(),
  fetched_at: z.string().datetime().nullable().optional(),
});
export type PreviewItemRow = z.infer<typeof PreviewItemRowSchema>;

export const BatchIntegrationSummarySchema = z.object({
  status: z.enum(['NOT_CONFIGURED', 'SYNCED', 'UNAVAILABLE', 'ERROR']),
  batch_id: z.string().nullable(),
  duplicate_check_status: z.enum(['PENDING_INTEGRATION', 'COMPLETED', 'FAILED']),
  message: z.string(),
});
export type BatchIntegrationSummary = z.infer<typeof BatchIntegrationSummarySchema>;

export const UploadResponseSchema = z.object({
  success: z.boolean(),
  file_id: z.string().optional(),
  filename: z.string(),
  file_type: z.enum(['excel', 'pdf']),
  total_items: z.number().int().nonnegative(),
  valid_items: z.number().int().nonnegative(),
  invalid_items: z.number().int().nonnegative(),
  items: z.array(ParsedItemSchema),
  preview_rows: z.array(PreviewItemRowSchema),
  mapping_suggestions: z.union([MappingSuggestionsSchema, z.record(z.unknown())]),
  available_columns: z.array(z.string()).default([]),
  detected_header_row: z.number().int().positive().nullable().optional(),
  warnings: z.array(ParseWarningSchema),
  validation_errors: z.array(ValidationErrorDetailSchema),
  batch_integration: BatchIntegrationSummarySchema.optional(),
});
export type UploadResponse = z.infer<typeof UploadResponseSchema>;
