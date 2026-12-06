import { z } from 'zod';
import { ParsedItem } from '@persynx/types';

export type ParserFileInput = string | Buffer;

export type ColumnMappingTarget = 'part_number' | 'product_name' | 'manufacturer' | 'size';

export const ManualColumnMappingSchema = z.object({
  part_number: z.string().trim().min(1).optional(),
  product_name: z.string().trim().min(1).optional(),
  manufacturer: z.string().trim().min(1).nullable().optional(),
  size: z.string().trim().min(1).nullable().optional(),
});
export type ManualColumnMapping = z.infer<typeof ManualColumnMappingSchema>;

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
  // Reserved optional fields for Person A's future ERP duplicate checker (left unset during Day 5)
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
  preview: ParsedItem[];
  preview_rows: PreviewItemRow[];
  mapping_suggestions: MappingSuggestions | Record<string, never>;
  available_columns: string[];
  detected_header_row?: number | null;
  warnings: ParseWarning[];
  validation_errors: ValidationErrorDetail[];
}

export class ParserError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'ParserError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class EmptyFileError extends ParserError {
  constructor(message = 'The uploaded file is empty or contains no extractable data.') {
    super('EMPTY_FILE', message, 400);
    this.name = 'EmptyFileError';
  }
}

export class MalformedFileError extends ParserError {
  constructor(message = 'The uploaded file is malformed or unreadable.') {
    super('MALFORMED_FILE', message, 400);
    this.name = 'MalformedFileError';
  }
}

export class MissingColumnsError extends ParserError {
  public readonly available_columns: string[];
  public readonly mapping_suggestions: MappingSuggestions;
  public readonly detected_header_row: number | null;

  constructor(
    message: string,
    details: {
      available_columns: string[];
      mapping_suggestions: MappingSuggestions;
      detected_header_row: number | null;
    }
  ) {
    super('MISSING_REQUIRED_COLUMNS', message, 422);
    this.name = 'MissingColumnsError';
    this.available_columns = details.available_columns;
    this.mapping_suggestions = details.mapping_suggestions;
    this.detected_header_row = details.detected_header_row;
  }
}

export interface ExcelParseOptions {
  manualMapping?: ManualColumnMapping;
  sheetName?: string;
}

export interface ParseResult {
  file_type: 'excel' | 'pdf';
  items: ParsedItem[];
  preview_rows: PreviewItemRow[];
  mapping_suggestions: MappingSuggestions | Record<string, never>;
  available_columns: string[];
  detected_header_row: number | null;
  warnings: ParseWarning[];
  validation_errors: ValidationErrorDetail[];
  total_items: number;
  valid_items: number;
  invalid_items: number;
}
