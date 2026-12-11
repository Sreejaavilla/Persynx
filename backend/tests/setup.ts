import { randomBytes } from 'node:crypto';

// API tests mock Prisma; the reserved domain prevents falling back to any .env database.
process.env.DATABASE_URL =
  'postgresql://persynx_test.invalid/persynx_test?schema=public';
process.env.JWT_SECRET ??= randomBytes(32).toString('hex');
