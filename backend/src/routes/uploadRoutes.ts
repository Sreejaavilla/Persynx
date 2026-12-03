import crypto from 'node:crypto';
import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import {
  ManualColumnMapping,
  ManualColumnMappingSchema,
  UploadResponse,
} from '@persynix/shared';
import {
  applyIntegrationUpdatesToPreview,
  personAAdapter,
} from '../adapters/personAAdapter';
import {
  createUploadMiddleware,
  deleteRegisteredUpload,
  getRegisteredUpload,
  registerUpload,
  removeFileQuietly,
  sanitizeOriginalFilename,
  SupportedFileExtension,
  UploadValidationError,
  verifyMagicBytes,
} from '../middleware/upload';
import { parseExcel } from '../parsers/excelParser';
import { parsePdf } from '../parsers/pdfParser';
import { MissingColumnsError, ParserError, ParseResult } from '../parsers/types';

export interface UploadRouterOptions {
  uploadDir?: string;
  maxFileSizeBytes?: number;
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

export function createUploadRouter(options?: UploadRouterOptions): Router {
  const router = Router();
  const upload = createUploadMiddleware(options);
  const singleUpload = upload.single('file');

  const handleMulter = (req: Request, res: Response, next: NextFunction) => {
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
    const uploadedFile = req.file;
    if (!uploadedFile) {
      res.status(400).json({
        success: false,
        code: 'NO_FILE',
        message: 'No file uploaded. Provide an Excel (.xlsx, .xls) or PDF (.pdf) file in field "file".',
      });
      return;
    }

    const { cleanFilename, extension } = sanitizeOriginalFilename(
      uploadedFile.originalname || uploadedFile.filename
    );
    const typedExt = extension as SupportedFileExtension;
    const fileType: 'excel' | 'pdf' = typedExt === '.pdf' ? 'pdf' : 'excel';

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
          // Retain file in registry so user can submit manual column mapping immediately
          registerUpload({
            fileId,
            storedPath: uploadedFile.path,
            storedFilename: uploadedFile.filename,
            originalFilename: cleanFilename,
            extension: typedExt,
            fileType,
            sizeBytes: uploadedFile.size,
            createdAt: Date.now(),
          });

          res.status(err.statusCode).json({
            success: false,
            code: err.code,
            message: err.message,
            file_id: fileId,
            filename: cleanFilename,
            file_type: fileType,
            available_columns: err.available_columns,
            mapping_suggestions: err.mapping_suggestions,
            detected_header_row: err.detected_header_row,
          });
          return;
        }
        throw err;
      }

      registerUpload({
        fileId,
        storedPath: uploadedFile.path,
        storedFilename: uploadedFile.filename,
        originalFilename: cleanFilename,
        extension: typedExt,
        fileType,
        sizeBytes: uploadedFile.size,
        createdAt: Date.now(),
      });

      const integration = await personAAdapter.createBatchAndCheckDuplicates({
        filename: cleanFilename,
        fileType,
        items: parseResult.items,
        authorizationHeader: req.headers.authorization,
      });

      const previewRows = applyIntegrationUpdatesToPreview(
        parseResult.preview_rows,
        integration.itemUpdates
      );

      const responseBody: UploadResponse = {
        success: true,
        file_id: fileId,
        filename: cleanFilename,
        file_type: parseResult.file_type,
        total_items: parseResult.total_items,
        valid_items: parseResult.valid_items,
        invalid_items: parseResult.invalid_items,
        items: parseResult.items,
        preview_rows: previewRows,
        mapping_suggestions: parseResult.mapping_suggestions,
        available_columns: parseResult.available_columns,
        detected_header_row: parseResult.detected_header_row,
        warnings: parseResult.warnings,
        validation_errors: parseResult.validation_errors,
        batch_integration: integration.summary,
      };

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
    }
  });

  router.post('/upload/:fileId/remap', async (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '');
    const record = getRegisteredUpload(fileId);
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

      const integration = await personAAdapter.createBatchAndCheckDuplicates({
        filename: record.originalFilename,
        fileType: 'excel',
        items: parseResult.items,
        authorizationHeader: req.headers.authorization,
      });

      const previewRows = applyIntegrationUpdatesToPreview(
        parseResult.preview_rows,
        integration.itemUpdates
      );

      const responseBody: UploadResponse = {
        success: true,
        file_id: record.fileId,
        filename: record.originalFilename,
        file_type: parseResult.file_type,
        total_items: parseResult.total_items,
        valid_items: parseResult.valid_items,
        invalid_items: parseResult.invalid_items,
        items: parseResult.items,
        preview_rows: previewRows,
        mapping_suggestions: parseResult.mapping_suggestions,
        available_columns: parseResult.available_columns,
        detected_header_row: parseResult.detected_header_row,
        warnings: parseResult.warnings,
        validation_errors: parseResult.validation_errors,
        batch_integration: integration.summary,
      };

      res.status(200).json(responseBody);
    } catch (err) {
      if (err instanceof MissingColumnsError) {
        res.status(err.statusCode).json({
          success: false,
          code: err.code,
          message: err.message,
          file_id: record.fileId,
          filename: record.originalFilename,
          file_type: 'excel',
          available_columns: err.available_columns,
          mapping_suggestions: err.mapping_suggestions,
          detected_header_row: err.detected_header_row,
        });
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
    }
  });

  router.delete('/upload/:fileId', (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '');
    const deleted = deleteRegisteredUpload(fileId);
    res.status(200).json({
      success: true,
      cleared: deleted,
    });
  });

  return router;
}
