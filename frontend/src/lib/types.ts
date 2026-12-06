import type { ParsedItem } from '@persynx/types';

export type { ParsedItem };

export type ColumnMappingTarget = 'part_number' | 'product_name' | 'manufacturer' | 'size';

export interface ManualColumnMapping {
  part_number?: string;
  product_name?: string;
  manufacturer?: string | null;
  size?: string | null;
}

export interface MappingSuggestionEntry {
  suggested_column: string | null;
  confidence: number;
  matched_alias?: string | null;
}

export interface MappingSuggestions {
  part_number: MappingSuggestionEntry;
  product_name: MappingSuggestionEntry;
  manufacturer: MappingSuggestionEntry;
  size: MappingSuggestionEntry;
}

export interface ValidationErrorDetail {
  source_row?: number;
  source_ref?: string;
  field: string;
  message: string;
  raw_data?: Record<string, unknown>;
}

export interface ParseWarning {
  code: string;
  message: string;
  source_row?: number;
  source_ref?: string;
  raw_text?: string;
}

export type PreviewRowStatus = 'VALID' | 'WARNING' | 'INVALID';

export interface PreviewItemRow {
  row_index: number;
  source_row?: number;
  source_ref?: string;
  part_number: string;
  product_name: string;
  manufacturer?: string;
  size?: string;
  validation_status: PreviewRowStatus;
  validation_messages: string[];
  // Reserved optional fields on the frozen Day 5 upload contract
  duplicate_flag?: boolean;
  matched_erp_id?: string | null;
  match_score?: number | null;
}

export interface UploadResponse {
  success: boolean;
  file_id?: string;
  filename: string;
  file_type: 'excel' | 'pdf';
  total_items: number;
  valid_items: number;
  invalid_items: number;
  items: ParsedItem[];
  preview?: ParsedItem[];
  preview_rows: PreviewItemRow[];
  mapping_suggestions: MappingSuggestions | Record<string, never>;
  available_columns: string[];
  detected_header_row?: number | null;
  warnings: ParseWarning[];
  validation_errors: ValidationErrorDetail[];
}

export interface DeleteUploadResponse {
  success: boolean;
  cleared: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  success: boolean;
  accessToken: string;
  user: AuthUser;
}

export interface MeResponse {
  success: boolean;
  user: AuthUser;
}

export type BatchStatus =
  | 'UPLOADED'
  | 'PARSING'
  | 'PARSED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED';

export type BatchItemStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'MATCHED'
  | 'RESEARCHED'
  | 'SYNCED'
  | 'FAILED';

export type MatchClassification = 'EXACT' | 'FUZZY' | 'NONE';

export interface MatchedErpSummary {
  id?: string;
  partNumber?: string;
  productName?: string;
  manufacturer?: string | null;
}

export interface BatchItemRecord {
  id?: string;
  partNumber: string;
  normalizedPartNumber: string;
  productName: string;
  manufacturer: string | null;
  size: string | null;
  status: BatchItemStatus;
  duplicateFlag: boolean;
  matchedErpId: string | null;
  matchScore: number | null;
  matchClassification: MatchClassification;
  sourceRow: number | null;
  sourcePage?: number | null;
  sourceUrl?: string | null;
  fetchedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  matchedErp?: MatchedErpSummary | null;
}

export interface BatchRecord {
  id: string;
  filename: string;
  status: BatchStatus;
  createdAt: string;
  itemCount: number;
  items: BatchItemRecord[];
}

export interface CreateBatchRequest {
  filename: string;
  items: ParsedItem[];
}

export interface BatchResponse {
  success: boolean;
  batch: BatchRecord;
}
