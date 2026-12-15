import cors from 'cors';
import express, { type Express } from 'express';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.routes.js';
import { batchesRouter } from './routes/batches.routes.js';
import { erpRouter } from './routes/erp.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { researchRouter } from './routes/research.routes.js';
import { createUploadRouter, type UploadRouterOptions } from './routes/uploadRoutes.js';

export interface CreateAppOptions extends UploadRouterOptions {
  corsOrigin?: string;
}

function resolveCorsOrigins(originSetting: string): string | string[] {
  const origins = originSetting
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length <= 1) {
    return origins[0] ?? 'http://localhost:3000';
  }
  return origins;
}

/**
 * Builds and configures the Express application instance.
 */
export function createApp(options?: CreateAppOptions): Express {
  const app = express();
  const corsOrigin = resolveCorsOrigins(options?.corsOrigin ?? env.CORS_ORIGIN);

  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/v1/health', healthRouter);
  app.use('/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/batches', batchesRouter);
  app.use('/api/v1', researchRouter);
  app.use('/api/v1', erpRouter);
  app.use('/api/v1', reportsRouter);

  const uploadRouter = createUploadRouter(options);
  app.use('/api/v1', uploadRouter);
  app.use('/', uploadRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
