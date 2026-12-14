import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_UPLOAD_DIR = path.resolve(__dirname, '../../../uploads');

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, 'DATABASE_URL is required')
  .refine((value) => {
    try {
      const parsedUrl = new URL(value);
      return (
        (parsedUrl.protocol === 'postgresql:' || parsedUrl.protocol === 'postgres:') &&
        Boolean(parsedUrl.hostname)
      );
    } catch {
      return false;
    }
  }, 'DATABASE_URL must be a valid PostgreSQL connection URL');

const optionalTrimmedString = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
    return value;
  }, schema.optional());

const httpUrlSchema = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const parsedUrl = new URL(value);
      return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'must be a valid http:// or https:// URL');

const llmJsonModeSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim().toLowerCase();
      return trimmed.length > 0 ? trimmed : undefined;
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }
    return value;
  },
  z
    .enum(['true', 'false', '1', '0', 'yes', 'no'])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return true;
      }
      return value === 'true' || value === '1' || value === 'yes';
    })
);

const jwtExpiresInSchema = z
  .string()
  .regex(/^[1-9]\d*[smhd]$/, 'JWT_EXPIRES_IN must be a positive duration such as 15m')
  .default('15m')
  .transform((duration) => {
    const value = Number.parseInt(duration, 10);
    const unit = duration.at(-1);
    const secondsPerUnit = unit === 'd' ? 86400 : unit === 'h' ? 3600 : unit === 'm' ? 60 : 1;
    return value * secondsPerUnit;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:3000'),
  UPLOAD_DIR: z.string().trim().optional(),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().default(10),
  DATABASE_URL: postgresUrlSchema,
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: jwtExpiresInSchema,
  LLM_MODEL: optionalTrimmedString(z.string().trim().min(1)),
  LLM_API_KEY: optionalTrimmedString(z.string().trim().min(1)),
  LLM_BASE_URL: optionalTrimmedString(httpUrlSchema),
  LLM_JSON_MODE: llmJsonModeSchema,
});

export function parseEnv(source: Record<string, string | undefined> = process.env) {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const resolvedUploadDir = parsed.data.UPLOAD_DIR
    ? path.resolve(process.cwd(), parsed.data.UPLOAD_DIR)
    : DEFAULT_UPLOAD_DIR;

  return {
    ...parsed.data,
    UPLOAD_DIR: resolvedUploadDir,
    MAX_UPLOAD_SIZE_BYTES: Math.round(parsed.data.MAX_UPLOAD_SIZE_MB * 1024 * 1024),
  };
}

export const env = parseEnv(process.env);

export type Env = typeof env;
