import {
  ManualColumnMapping,
  MappingSuggestions,
  ParsedItem,
  ParseWarning,
  PreviewItemRow,
  ValidationErrorDetail,
} from '@persynix/shared';

export type ParserFileInput = string | Buffer;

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
