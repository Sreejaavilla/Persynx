import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';

export type SupportedFileExtension = '.xlsx' | '.xls' | '.pdf';

export interface StoredUploadRecord {
  fileId: string;
  ownerId: string;
  storedPath: string;
  storedFilename: string;
  originalFilename: string;
  extension: SupportedFileExtension;
  fileType: 'excel' | 'pdf';
  sizeBytes: number;
  createdAt: number;
}

export const UPLOAD_RETENTION_MS = 60 * 60 * 1000; // 1 hour

const uploadRegistry = new Map<string, StoredUploadRecord>();
const inFlightUploadPaths = new Set<string>();

const ALLOWED_EXTENSIONS = new Set<string>(['.xlsx', '.xls', '.pdf']);

const ALLOWED_MIME_BY_EXT: Record<SupportedFileExtension, Set<string>> = {
  '.xlsx': new Set([
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/octet-stream',
  ]),
  '.xls': new Set([
    'application/vnd.ms-excel',
    'application/msexcel',
    'application/x-msexcel',
    'application/octet-stream',
  ]),
  '.pdf': new Set([
    'application/pdf',
    'application/x-pdf',
    'application/octet-stream',
  ]),
};

export class UploadValidationError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'UploadValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function ensureUploadDir(dir = env.UPLOAD_DIR): string {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function sanitizeOriginalFilename(rawName: string): {
  baseName: string;
  extension: string;
  cleanFilename: string;
  originalFilename: string;
} {
  // Strip any directory traversal components and null bytes
  const withoutNulls = rawName.replace(/\0/g, '');
  const baseOnly = path.basename(withoutNulls.replace(/\\/g, '/')).trim();
  const ext = path.extname(baseOnly).toLowerCase();
  const rawBase = path.basename(baseOnly, ext);
  const safeBase =
    rawBase
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 80) || 'upload';

  return {
    baseName: safeBase,
    extension: ext,
    cleanFilename: `${safeBase}${ext}`,
    originalFilename: baseOnly || `${safeBase}${ext}`,
  };
}

export function verifyMagicBytes(filePath: string, ext: SupportedFileExtension): boolean {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024);
    const bytesRead = fs.readSync(fd, buf, 0, 1024, 0);
    if (bytesRead === 0) return false;

    if (ext === '.pdf') {
      return buf.subarray(0, bytesRead).toString('latin1').includes('%PDF-');
    }

    if (ext === '.xlsx') {
      // ZIP local file header PK\x03\x04 or empty archive PK\x05\x06
      return (
        bytesRead >= 4 &&
        buf[0] === 0x50 &&
        buf[1] === 0x4b &&
        ((buf[2] === 0x03 && buf[3] === 0x04) || (buf[2] === 0x05 && buf[3] === 0x06))
      );
    }

    if (ext === '.xls') {
      // OLE2 Compound Document header or XML spreadsheet
      const isOle2 =
        bytesRead >= 8 &&
        buf[0] === 0xd0 &&
        buf[1] === 0xcf &&
        buf[2] === 0x11 &&
        buf[3] === 0xe0;
      const headText = buf.subarray(0, Math.min(bytesRead, 256)).toString('utf8').trimStart();
      const isXmlSpreadsheet = headText.startsWith('<?xml') || headText.startsWith('<Workbook');
      return isOle2 || isXmlSpreadsheet;
    }

    return false;
  } finally {
    fs.closeSync(fd);
  }
}

export function removeFileQuietly(filePath: string | undefined): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function registerUpload(record: StoredUploadRecord): void {
  uploadRegistry.set(record.fileId, record);
}

export function getRegisteredUpload(fileId: string, ownerId: string): StoredUploadRecord | undefined {
  const record = uploadRegistry.get(fileId);
  return record?.ownerId === ownerId ? record : undefined;
}

export function deleteRegisteredUpload(fileId: string, ownerId: string): boolean {
  const record = uploadRegistry.get(fileId);
  if (!record || record.ownerId !== ownerId) return false;
  removeFileQuietly(record.storedPath);
  uploadRegistry.delete(fileId);
  return true;
}

/**
 * Mark a file path on disk as actively being processed so concurrent cleanup passes skip it.
 */
export function markUploadPathInFlight(filePath: string): () => void {
  const resolved = path.resolve(filePath);
  inFlightUploadPaths.add(resolved);
  return () => {
    inFlightUploadPaths.delete(resolved);
  };
}

/**
 * Safely delete stale uploaded files older than maxAgeMs (1 hour by default),
 * skipping .gitkeep, directories, recent files, and any active/in-flight uploads.
 */
export function cleanupExpiredUploads(
  uploadDir = env.UPLOAD_DIR,
  maxAgeMs = UPLOAD_RETENTION_MS,
  now = Date.now()
): number {
  if (!fs.existsSync(uploadDir)) return 0;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(uploadDir, { withFileTypes: true });
  } catch {
    return 0;
  }

  let deletedCount = 0;

  for (const entry of entries) {
    if (!entry.isFile() || entry.name === '.gitkeep') {
      continue;
    }

    const fullPath = path.resolve(uploadDir, entry.name);
    if (inFlightUploadPaths.has(fullPath)) {
      continue;
    }

    let stats: fs.Stats;
    try {
      stats = fs.statSync(fullPath);
    } catch {
      continue;
    }

    if (now - stats.mtimeMs <= maxAgeMs) {
      continue;
    }

    let matchingRecord: StoredUploadRecord | undefined;
    for (const record of uploadRegistry.values()) {
      if (path.resolve(record.storedPath) === fullPath) {
        matchingRecord = record;
        break;
      }
    }

    if (matchingRecord && now - matchingRecord.createdAt <= maxAgeMs) {
      continue;
    }

    removeFileQuietly(fullPath);
    if (matchingRecord) {
      uploadRegistry.delete(matchingRecord.fileId);
    }
    if (!fs.existsSync(fullPath)) {
      deletedCount += 1;
    }
  }

  return deletedCount;
}

export function createUploadMiddleware(options?: {
  uploadDir?: string;
  maxFileSizeBytes?: number;
}) {
  const uploadDir = ensureUploadDir(options?.uploadDir ?? env.UPLOAD_DIR);
  const maxFileSizeBytes = options?.maxFileSizeBytes ?? env.MAX_UPLOAD_SIZE_BYTES;

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureUploadDir(uploadDir);
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const { baseName, extension } = sanitizeOriginalFilename(file.originalname || 'file');
      const uniqueName = `${Date.now()}-${crypto.randomUUID()}-${baseName}${extension}`;
      cb(null, uniqueName);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: maxFileSizeBytes,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const { extension } = sanitizeOriginalFilename(file.originalname || '');
      if (!ALLOWED_EXTENSIONS.has(extension)) {
        cb(
          new UploadValidationError(
            'UNSUPPORTED_FILE_TYPE',
            `Unsupported file extension "${extension || 'none'}". Only .xlsx, .xls, and .pdf files are supported.`,
            415
          )
        );
        return;
      }

      const typedExt = extension as SupportedFileExtension;
      const mime = (file.mimetype || '').toLowerCase();
      if (!ALLOWED_MIME_BY_EXT[typedExt].has(mime)) {
        cb(
          new UploadValidationError(
            'INVALID_MIME_TYPE',
            `MIME type "${file.mimetype}" is not valid for ${typedExt} files.`,
            415
          )
        );
        return;
      }

      cb(null, true);
    },
  });
}
