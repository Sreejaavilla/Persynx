import { Router } from 'express';

const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'persynx-backend',
    timestamp: new Date().toISOString(),
  });
});

export { healthRouter };
