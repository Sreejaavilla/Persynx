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
  preview_rows: PreviewItemRow[];
  mapping_suggestions: MappingSuggestions | Record<string, never>;
  available_columns: string[];
  detected_header_row?: number | null;
  warnings: ParseWarning[];
  validation_errors: ValidationErrorDetail[];
}
