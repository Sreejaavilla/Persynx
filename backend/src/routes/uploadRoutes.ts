import crypto from 'node:crypto';
import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth.js';
import {
  cleanupExpiredUploads,
  createUploadMiddleware,
  deleteRegisteredUpload,
  getRegisteredUpload,
  markUploadPathInFlight,
  registerUpload,
  removeFileQuietly,
  sanitizeOriginalFilename,
  SupportedFileExtension,
  UploadValidationError,
  verifyMagicBytes,
} from '../middleware/upload.js';
import { parseExcel } from '../parsers/excelParser.js';
import { parsePdf } from '../parsers/pdfParser.js';
import {
  ManualColumnMapping,
  ManualColumnMappingSchema,
  MissingColumnsError,
  ParserError,
  ParseResult,
  UploadResponse,
} from '../parsers/types.js';

export interface UploadRouterOptions {
  uploadDir?: string;
  maxFileSizeBytes?: number;
}

const PREVIEW_LIMIT = 10;

function computeMissingRequiredFields(err: MissingColumnsError): string[] {
  const missing: string[] = [];
  if (!err.mapping_suggestions.part_number?.suggested_column) {
    missing.push('part_number');
  }
  if (!err.mapping_suggestions.product_name?.suggested_column) {
    missing.push('product_name');
  }
  return missing.length > 0 ? missing : ['part_number', 'product_name'];
}

function buildUploadResponse(params: {
  fileId: string;
  originalFileName: string;
  parseResult: ParseResult;
}): UploadResponse {
  const { fileId, originalFileName, parseResult } = params;
  return {
    success: true,
    file_id: fileId,
    filename: originalFileName,
    file_type: parseResult.file_type,
    total_items: parseResult.total_items,
    valid_items: parseResult.valid_items,
    invalid_items: parseResult.invalid_items,
    items: parseResult.items,
    preview: parseResult.items.slice(0, PREVIEW_LIMIT),
    preview_rows: parseResult.preview_rows,
    mapping_suggestions: parseResult.mapping_suggestions,
    available_columns: parseResult.available_columns,
    detected_header_row: parseResult.detected_header_row,
    warnings: parseResult.warnings,
    validation_errors: parseResult.validation_errors,
  };
}

function buildMissingColumnsPayload(params: {
  err: MissingColumnsError;
  fileId: string;
  originalFileName: string;
  fileType: 'excel' | 'pdf';
}) {
  const { err, fileId, originalFileName, fileType } = params;
  return {
    success: false,
    code: err.code,
    message: err.message,
    file_id: fileId,
    filename: originalFileName,
    file_type: fileType,
    available_columns: err.available_columns,
    mapping_suggestions: err.mapping_suggestions,
    missing_fields: computeMissingRequiredFields(err),
    detected_header_row: err.detected_header_row,
  };
}

function parseManualMappingInput(raw: unknown): ManualColumnMapping | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;

  let parsedObj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsedObj = JSON.parse(raw);
    } catch {
      throw new UploadValidationError(
        'INVALID_COLUMN_MAPPING',
        'column_mapping must be valid JSON.',
        400
      );
    }
  }

  const result = ManualColumnMappingSchema.safeParse(parsedObj);
  if (!result.success) {
    throw new UploadValidationError(
      'INVALID_COLUMN_MAPPING',
      result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      400
    );
  }
  return result.data;
}

function requireUserId(req: Request, res: Response): string | undefined {
  if (req.userId) {
    return req.userId;
  }

  res.status(401).json({
    success: false,
    code: 'UNAUTHORIZED',
    message: 'A valid access token is required.',
  });
  return undefined;
}

export function createUploadRouter(options?: UploadRouterOptions): Router {
  const router = Router();
  router.use(authenticate);
  const uploadDir = options?.uploadDir;
  cleanupExpiredUploads(uploadDir);
  const upload = createUploadMiddleware(options);
  const singleUpload = upload.single('file');

  const handleMulter = (req: Request, res: Response, next: NextFunction) => {
    cleanupExpiredUploads(uploadDir);
    singleUpload(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            success: false,
            code: 'FILE_TOO_LARGE',
            message: 'Uploaded file exceeds the maximum allowed size limit.',
          });
          return;
        }
        res.status(400).json({
          success: false,
          code: err.code,
          message: err.message,
        });
        return;
      }

      if (err instanceof UploadValidationError) {
        res.status(err.statusCode).json({
          success: false,
          code: err.code,
          message: err.message,
        });
        return;
      }

      res.status(400).json({
        success: false,
        code: 'UPLOAD_ERROR',
        message: err instanceof Error ? err.message : 'File upload failed.',
      });
    });
  };

  router.post('/upload', handleMulter, async (req: Request, res: Response) => {
    const ownerId = requireUserId(req, res);
    if (!ownerId) return;

    const uploadedFile = req.file;
    if (!uploadedFile) {
      res.status(400).json({
        success: false,
        code: 'NO_FILE',
        message: 'No file uploaded. Provide an Excel (.xlsx, .xls) or PDF (.pdf) file in field "file".',
      });
      return;
    }

    const { originalFilename: originalMetaName, extension } = sanitizeOriginalFilename(
      uploadedFile.originalname || uploadedFile.filename
    );
    const typedExt = extension as SupportedFileExtension;
    const fileType: 'excel' | 'pdf' = typedExt === '.pdf' ? 'pdf' : 'excel';
    const releaseInFlight = markUploadPathInFlight(uploadedFile.path);

    try {
      if (uploadedFile.size === 0) {
        removeFileQuietly(uploadedFile.path);
        res.status(400).json({
          success: false,
          code: 'EMPTY_FILE',
          message: 'The uploaded file is empty (0 bytes).',
        });
        return;
      }

      if (!verifyMagicBytes(uploadedFile.path, typedExt)) {
        removeFileQuietly(uploadedFile.path);
        res.status(400).json({
          success: false,
          code: 'INVALID_FILE_CONTENT',
          message: `File content does not match the declared ${typedExt} format.`,
        });
        return;
      }

      const manualMapping = parseManualMappingInput(req.body?.column_mapping);
      const sheetName =
        typeof req.body?.sheet_name === 'string' && req.body.sheet_name.trim()
          ? req.body.sheet_name.trim()
          : undefined;

      const fileId = crypto.randomUUID();

      let parseResult: ParseResult;
      try {
        parseResult =
          fileType === 'pdf'
            ? await parsePdf(uploadedFile.path)
            : await parseExcel(uploadedFile.path, { manualMapping, sheetName });
      } catch (err) {
        if (err instanceof MissingColumnsError) {
          registerUpload({
            fileId,
            ownerId,
            storedPath: uploadedFile.path,
            storedFilename: uploadedFile.filename,
            originalFilename: originalMetaName,
            extension: typedExt,
            fileType,
            sizeBytes: uploadedFile.size,
            createdAt: Date.now(),
          });

          res.status(err.statusCode).json(
            buildMissingColumnsPayload({
              err,
              fileId,
              originalFileName: originalMetaName,
              fileType,
            })
          );
          return;
        }
        throw err;
      }

      registerUpload({
        fileId,
        ownerId,
        storedPath: uploadedFile.path,
        storedFilename: uploadedFile.filename,
        originalFilename: originalMetaName,
        extension: typedExt,
        fileType,
        sizeBytes: uploadedFile.size,
        createdAt: Date.now(),
      });

      const responseBody = buildUploadResponse({
        fileId,
        originalFileName: originalMetaName,
        parseResult,
      });

      res.status(200).json(responseBody);
    } catch (err) {
      removeFileQuietly(uploadedFile.path);

      if (err instanceof UploadValidationError || err instanceof ParserError) {
        res.status(err.statusCode).json({
          success: false,
          code: err.code,
          message: err.message,
        });
        return;
      }

      res.status(500).json({
        success: false,
        code: 'INTERNAL_PARSE_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected parsing error.',
      });
    } finally {
      releaseInFlight();
    }
  });

  router.post('/upload/:fileId/remap', async (req: Request, res: Response) => {
    const ownerId = requireUserId(req, res);
    if (!ownerId) return;

    const fileId = String(req.params.fileId || '');
    const record = getRegisteredUpload(fileId, ownerId);
    if (!record) {
      res.status(404).json({
        success: false,
        code: 'UPLOAD_NOT_FOUND',
        message: 'Uploaded file session not found or has already been cleared.',
      });
      return;
    }

    if (record.fileType !== 'excel') {
      res.status(400).json({
        success: false,
        code: 'REMAP_NOT_SUPPORTED',
        message: 'Manual column remapping is only supported for Excel files.',
      });
      return;
    }

    const releaseInFlight = markUploadPathInFlight(record.storedPath);
    try {
      const manualMapping = parseManualMappingInput(req.body?.column_mapping ?? req.body);
      const sheetName =
        typeof req.body?.sheet_name === 'string' && req.body.sheet_name.trim()
          ? req.body.sheet_name.trim()
          : undefined;

      const parseResult = await parseExcel(record.storedPath, {
        manualMapping,
        sheetName,
      });

      const responseBody = buildUploadResponse({
        fileId: record.fileId,
        originalFileName: record.originalFilename,
        parseResult,
      });

      res.status(200).json(responseBody);
    } catch (err) {
      if (err instanceof MissingColumnsError) {
        res.status(err.statusCode).json(
          buildMissingColumnsPayload({
            err,
            fileId: record.fileId,
            originalFileName: record.originalFilename,
            fileType: 'excel',
          })
        );
        return;
      }

      if (err instanceof UploadValidationError || err instanceof ParserError) {
        res.status(err.statusCode).json({
          success: false,
          code: err.code,
          message: err.message,
        });
        return;
      }

      res.status(500).json({
        success: false,
        code: 'INTERNAL_REMAP_ERROR',
        message: err instanceof Error ? err.message : 'Failed to remap uploaded file.',
      });
    } finally {
      releaseInFlight();
    }
  });

  router.delete('/upload/:fileId', (req: Request, res: Response) => {
    const ownerId = requireUserId(req, res);
    if (!ownerId) return;

    const fileId = String(req.params.fileId || '');
    const deleted = deleteRegisteredUpload(fileId, ownerId);
    res.status(200).json({
      success: true,
      cleared: deleted,
    });
  });

  return router;
}
