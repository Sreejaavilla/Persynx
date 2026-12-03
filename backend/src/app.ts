import cors from 'cors';
import express, { Express } from 'express';
import { personAAdapter } from './adapters/personAAdapter';
import { config } from './config';
import { createAuthRouter } from './routes/authRoutes';
import { createUploadRouter, UploadRouterOptions } from './routes/uploadRoutes';

export interface CreateAppOptions extends UploadRouterOptions {
  corsOrigin?: string;
}

export function createApp(options?: CreateAppOptions): Express {
  const app = express();

  app.use(
    cors({
      origin: options?.corsOrigin ?? config.corsOrigin,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/health', async (_req, res) => {
    const integration = await personAAdapter.getHealthStatus();
    res.status(200).json({
      status: 'ok',
      service: 'persynx-backend-person-b',
      integration,
    });
  });

  app.use('/', createAuthRouter());
  app.use('/', createUploadRouter(options));

  return app;
}
