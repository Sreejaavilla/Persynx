import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_UPLOAD_DIR = path.resolve(__dirname, '../../../uploads');

export interface AppConfig {
  port: number;
  uploadDir: string;
  maxUploadSizeBytes: number;
  maxUploadSizeMb: number;
  corsOrigin: string;
  personAApiUrl: string | null;
  personATimeoutMs: number;
}

export function loadConfig(): AppConfig {
  const port = Number(process.env.PORT ?? 4000);
  const maxUploadSizeMb = Number(process.env.MAX_UPLOAD_SIZE_MB ?? 10);
  const uploadDirEnv = process.env.UPLOAD_DIR?.trim();
  const uploadDir = uploadDirEnv
    ? path.resolve(process.cwd(), uploadDirEnv)
    : DEFAULT_UPLOAD_DIR;

  const personAApiUrlRaw = process.env.PERSON_A_API_URL?.trim();
  const personAApiUrl = personAApiUrlRaw ? personAApiUrlRaw.replace(/\/+$/, '') : null;

  return {
    port: Number.isFinite(port) && port > 0 ? port : 4000,
    uploadDir,
    maxUploadSizeMb: Number.isFinite(maxUploadSizeMb) && maxUploadSizeMb > 0 ? maxUploadSizeMb : 10,
    maxUploadSizeBytes:
      (Number.isFinite(maxUploadSizeMb) && maxUploadSizeMb > 0 ? maxUploadSizeMb : 10) *
      1024 *
      1024,
    corsOrigin: process.env.CORS_ORIGIN?.trim() || 'http://localhost:3000',
    personAApiUrl,
    personATimeoutMs: Number(process.env.PERSON_A_TIMEOUT_MS ?? 5000),
  };
}

export const config = loadConfig();
