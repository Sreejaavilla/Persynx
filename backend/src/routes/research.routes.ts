import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

export const researchRouter = Router();

researchRouter.use(authenticate);

researchRouter.post('/batches/:batchId/research-runs', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.get('/batches/:batchId/research-runs', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.get('/research-runs/:runId', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.get('/research-runs/:runId/results', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.get('/research-runs/:runId/results/:resultId', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.post('/research-runs/:runId/results/:resultId/approve', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.post('/research-runs/:runId/results/:resultId/reject', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.post('/research-runs/:runId/results/:resultId/retry', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.post('/research-runs/:runId/results/bulk-review', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

researchRouter.post('/research-runs/:runId/erp-sync', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});
