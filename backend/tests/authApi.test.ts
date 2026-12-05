import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { hashPassword, signAccessToken, verifyAccessToken } from '../src/auth/auth.js';

const prismaMocks = vi.hoisted(() => ({
  create: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    user: {
      create: prismaMocks.create,
      findUnique: prismaMocks.findUnique,
    },
  },
}));

import { createApp } from '../src/app.js';

const validEmail = 'person@example.com';
const validPassword = 'a-very-long-password';
const userId = 'c0a80123-0000-4000-8000-000000000001';
const createdAt = new Date('2026-01-02T03:04:05.000Z');

const user = {
  id: userId,
  email: validEmail,
  name: 'Test Person',
  createdAt,
  updatedAt: createdAt,
  passwordHash: '',
};

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'persynx-auth-test-'));
}

describe('Authentication API', () => {
  let tempUploadDir: string;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    tempUploadDir = makeTempDir();
    app = createApp({ uploadDir: tempUploadDir });
  });

  afterEach(() => {
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  it('registers a user, normalizes email, and returns a safe profile and token', async () => {
    prismaMocks.create.mockResolvedValue({
      id: userId,
      email: validEmail,
      name: user.name,
      createdAt,
    });

    const response = await request(app).post('/api/v1/auth/register').send({
      name: user.name,
      email: '  PERSON@EXAMPLE.COM ',
      password: validPassword,
    });

    expect(response.status).toBe(201);
    expect(prismaMocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: validEmail,
          name: user.name,
        }),
        select: {
          id: true,
          email: true,
          name: true,
          createdAt: true,
        },
      }),
    );
    expect(response.body.user).toEqual({
      id: userId,
      email: validEmail,
      name: user.name,
      createdAt: createdAt.toISOString(),
    });
    expect(response.body).not.toHaveProperty('password');
    expect(response.body.user).not.toHaveProperty('passwordHash');
    expect(verifyAccessToken(response.body.accessToken)).toBe(userId);
  });

  it('returns a conflict when Prisma reports a duplicate email', async () => {
    prismaMocks.create.mockRejectedValue({ code: 'P2002' });

    const response = await request(app).post('/api/v1/auth/register').send({
      name: user.name,
      email: validEmail,
      password: validPassword,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('rejects invalid emails and passwords shorter than 12 characters', async () => {
    const invalidEmail = await request(app).post('/api/v1/auth/register').send({
      name: user.name,
      email: 'not-an-email',
      password: validPassword,
    });
    const shortPassword = await request(app).post('/api/v1/auth/register').send({
      name: user.name,
      email: validEmail,
      password: 'short',
    });

    expect(invalidEmail.status).toBe(400);
    expect(shortPassword.status).toBe(400);
    expect(prismaMocks.create).not.toHaveBeenCalled();
  });

  it('logs in with a normalized email and returns a safe profile', async () => {
    const passwordHash = await hashPassword(validPassword);
    prismaMocks.findUnique.mockResolvedValue({ ...user, passwordHash });

    const response = await request(app).post('/api/v1/auth/login').send({
      email: ' PERSON@EXAMPLE.COM ',
      password: validPassword,
    });

    expect(response.status).toBe(200);
    expect(prismaMocks.findUnique).toHaveBeenCalledWith({
      where: { email: validEmail },
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
    expect(response.body).not.toHaveProperty('password');
    expect(verifyAccessToken(response.body.accessToken)).toBe(userId);
  });

  it('uses the same invalid-credentials response for wrong passwords and unknown accounts', async () => {
    const passwordHash = await hashPassword(validPassword);
    prismaMocks.findUnique.mockResolvedValueOnce({ ...user, passwordHash }).mockResolvedValueOnce(null);

    const wrongPassword = await request(app).post('/api/v1/auth/login').send({
      email: validEmail,
      password: 'another-wrong-password',
    });
    const unknownAccount = await request(app).post('/api/v1/auth/login').send({
      email: 'unknown@example.com',
      password: validPassword,
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownAccount.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownAccount.body);
  });

  it('rejects missing, invalid, and expired bearer tokens', async () => {
    const missing = await request(app).get('/api/v1/auth/me');
    const invalid = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid-token');
    const validToken = signAccessToken(userId);
    const [header, payload, signature] = validToken.split('.');
    const tamperedToken = `${header}.${payload}.${signature === 'x' ? 'y' : 'x'}`;
    const tampered = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tamperedToken}`);
    const unsupportedAlgorithmToken = jwt.sign({ userId }, env.JWT_SECRET, {
      algorithm: 'HS384',
      expiresIn: '1h',
    });
    const unsupportedAlgorithm = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${unsupportedAlgorithmToken}`);
    const expiredToken = jwt.sign({ userId }, env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: -1,
    });
    const expired = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(tampered.status).toBe(401);
    expect(unsupportedAlgorithm.status).toBe(401);
    expect(expired.status).toBe(401);
  });

  it('keeps health endpoints public while omitting environment and uptime details', async () => {
    const versionedHealth = await request(app).get('/api/v1/health');
    const rootHealth = await request(app).get('/health');

    expect(versionedHealth.status).toBe(200);
    expect(versionedHealth.body.status).toBe('ok');
    expect(versionedHealth.body).not.toHaveProperty('environment');
    expect(versionedHealth.body).not.toHaveProperty('uptime');
    expect(rootHealth.status).toBe(200);
    expect(rootHealth.body.status).toBe('ok');
  });

  it('returns the authenticated user without password fields', async () => {
    prismaMocks.findUnique.mockResolvedValue({
      id: userId,
      email: validEmail,
      name: user.name,
      createdAt,
    });

    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${signAccessToken(userId)}`);

    expect(response.status).toBe(200);
    expect(prismaMocks.findUnique).toHaveBeenCalledWith({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
      },
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
  });

  it('returns 404 when an authenticated account no longer exists', async () => {
    prismaMocks.findUnique.mockResolvedValue(null);

    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${signAccessToken(userId)}`);

    expect(response.status).toBe(404);
  });
});
