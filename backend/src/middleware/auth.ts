import type { RequestHandler } from 'express';
import { verifyAccessToken } from '../auth/auth.js';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

function sendUnauthorized(res: Parameters<RequestHandler>[1]): void {
  res.status(401).json({
    success: false,
    error: {
      code: 'UNAUTHORIZED',
      message: 'A valid access token is required.',
    },
  });
}

export const authenticate: RequestHandler = (req, res, next) => {
  const authorization = req.get('authorization');
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    sendUnauthorized(res);
    return;
  }

  const userId = verifyAccessToken(match[1]);
  if (!userId) {
    sendUnauthorized(res);
    return;
  }

  req.userId = userId;
  next();
};
