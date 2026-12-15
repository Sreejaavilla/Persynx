import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

export const erpRouter = Router();

erpRouter.use(authenticate);

erpRouter.get('/erp-products', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});

erpRouter.get('/erp-products/:id', () => {
  throw new AppError('Not implemented', 501, 'NOT_IMPLEMENTED');
});
