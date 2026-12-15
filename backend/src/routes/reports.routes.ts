import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

export const reportsRouter = Router();

reportsRouter.use(authenticate);

reportsRouter.get('/batches/:batchId/report', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});
