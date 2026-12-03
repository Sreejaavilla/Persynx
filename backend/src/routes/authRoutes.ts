import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { personAAdapter } from '../adapters/personAAdapter';

const LoginRequestSchema = z
  .object({
    email: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
    password: z.string().min(1, 'Password is required'),
  })
  .refine((data) => Boolean(data.email || data.username), {
    message: 'Either email or username is required',
  });

export function createAuthRouter(): Router {
  const router = Router();

  router.post('/auth/login', async (req: Request, res: Response) => {
    const parsed = LoginRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: 'INVALID_LOGIN_PAYLOAD',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
      return;
    }

    const result = await personAAdapter.login(parsed.data);
    if (!result.connected) {
      res.status(result.status).json({
        success: false,
        code: result.error,
        message: result.message,
      });
      return;
    }

    res.status(result.status).json(result.data);
  });

  router.get('/integration/status', async (_req: Request, res: Response) => {
    const status = await personAAdapter.getHealthStatus();
    res.status(200).json(status);
  });

  return router;
}
