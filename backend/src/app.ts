import cors from 'cors';
import express, { Express } from 'express';
import { config } from './config';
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

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'persynx-parser-api',
    });
  });

  app.use('/', createUploadRouter(options));

  return app;
}
