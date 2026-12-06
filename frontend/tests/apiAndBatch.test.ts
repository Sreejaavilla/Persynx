import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCESS_TOKEN_STORAGE_KEY,
  clearAuthSession,
  getStoredUser,
  getValidAccessToken,
  isTokenExpired,
  setAuthSession,
} from '../src/lib/auth';
import {
  ApiRequestError,
  clearUploadedFile,
  createBatch,
  formatUploadErrorMessage,
  getBatchById,
  loginWithPassword,
  remapUploadedFile,
} from '../src/lib/api';
import {
  associateBatchItemsWithPreviewRows,
  summarizeBatchMatches,
} from '../src/lib/batch';
import type { BatchItemRecord, PreviewItemRow } from '../src/lib/types';

function makeJwtWithExp(expSeconds: number, userId = 'user-1'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ userId, exp: expSeconds })).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Frontend auth, API client, and batch matching', () => {
  let assignMock: ReturnType<typeof vi.fn>;
  let fetchMock: ReturnType<typeof vi.fn>;
  let originalWindow: typeof globalThis.window;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalFetch = globalThis.fetch;
    assignMock = vi.fn();
    fetchMock = vi.fn();

    const localStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage,
        location: {
          pathname: '/upload',
          assign: assignMock,
        },
      },
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: fetchMock,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: originalFetch,
    });
    vi.restoreAllMocks();
  });

  it('validates JWT expiration and clears expired tokens', () => {
    const futureToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const expiredToken = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);

    expect(isTokenExpired(futureToken)).toBe(false);
    expect(isTokenExpired(expiredToken)).toBe(true);
    expect(isTokenExpired('malformed-token')).toBe(true);

    setAuthSession(futureToken, {
      id: 'u1',
      email: 'operator@persynx.io',
      name: 'Operator',
      createdAt: '2026-12-06T00:00:00Z',
    });
    expect(getValidAccessToken()).toBe(futureToken);
    expect(getStoredUser()?.email).toBe('operator@persynx.io');

    setAuthSession(expiredToken);
    expect(getValidAccessToken()).toBeNull();
    expect(window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull();

    clearAuthSession();
    expect(getStoredUser()).toBeNull();
  });

  it('calls POST /api/v1/auth/login with email/password and handles 401 without redirecting', async () => {
    const token = makeJwtWithExp(Math.floor(Date.now() / 1000) + 900);
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          accessToken: token,
          user: {
            id: 'u1',
            email: 'operator@persynx.io',
            name: 'Operator',
            createdAt: '2026-12-06T00:00:00Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const loginRes = await loginWithPassword({
      email: 'operator@persynx.io',
      password: 'ValidPassword123',
    });
    expect(loginRes.accessToken).toBe(token);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          email: 'operator@persynx.io',
          password: 'ValidPassword123',
        }),
      })
    );

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      loginWithPassword({ email: 'operator@persynx.io', password: 'wrong' })
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    });
    expect(assignMock).not.toHaveBeenCalled();
  });

  it('attaches Bearer token automatically and clears session + redirects on 401', async () => {
    const token = makeJwtWithExp(Math.floor(Date.now() / 1000) + 900);
    setAuthSession(token);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          batch: {
            id: 'batch-1',
            filename: 'catalog.xlsx',
            status: 'PARSED',
            createdAt: '2026-12-06T00:00:00Z',
            itemCount: 1,
            items: [],
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const created = await createBatch(
      {
        filename: 'catalog.xlsx',
        items: [{ part_number: '6205-2RSH', product_name: 'Ball Bearing', source_row: 2 }],
      },
      'idem-uuid-1'
    );
    expect(created.batch.id).toBe('batch-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/batches',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-uuid-1',
        }),
      })
    );

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'A valid access token is required.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(getBatchById('batch-1')).rejects.toMatchObject({ status: 401 });
    expect(window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull();
    expect(assignMock).toHaveBeenCalledWith('/login?reason=expired');
  });

  it('throws visible errors on DELETE /upload/:fileId and remap failures and formats all Day 5 codes', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(clearUploadedFile('file-123')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          code: 'UPLOAD_NOT_FOUND',
          message: 'Uploaded file session not found or has already been cleared.',
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      remapUploadedFile({
        fileId: 'missing-id',
        columnMapping: { part_number: 'A', product_name: 'B' },
      })
    ).rejects.toMatchObject({
      status: 404,
      code: 'UPLOAD_NOT_FOUND',
    });

    const codes = [
      ['NO_FILE', 400],
      ['EMPTY_FILE', 400],
      ['UNSUPPORTED_FILE_TYPE', 415],
      ['INVALID_FILE_CONTENT', 400],
      ['FILE_TOO_LARGE', 413],
      ['MISSING_REQUIRED_COLUMNS', 422],
      ['UPLOAD_NOT_FOUND', 404],
    ] as const;

    for (const [code, status] of codes) {
      const msg = formatUploadErrorMessage(
        new ApiRequestError('Backend message', status, { success: false, code, message: 'Backend message' })
      );
      expect(msg.length).toBeGreaterThan(10);
    }
  });

  it('associates reordered batch duplicate results by composite key rather than array index', () => {
    const previewRows: PreviewItemRow[] = [
      {
        row_index: 1,
        source_row: 5,
        part_number: '',
        product_name: 'Broken row',
        validation_status: 'INVALID',
        validation_messages: ['Missing part_number'],
      },
      {
        row_index: 2,
        source_row: 6,
        part_number: '6205 2RSH',
        product_name: 'Deep Groove Ball Bearing',
        validation_status: 'VALID',
        validation_messages: [],
      },
      {
        row_index: 3,
        source_row: 2,
        part_number: '3205 A',
        product_name: 'Angular Contact Ball Bearing',
        validation_status: 'VALID',
        validation_messages: [],
      },
    ];

    // Simulated Person A response sorted ascending by sourceRow (row 2 before row 6, skipping invalid row 5)
    const batchItems: BatchItemRecord[] = [
      {
        id: 'bi-1',
        partNumber: '3205 A',
        normalizedPartNumber: '3205A',
        productName: 'Angular Contact Ball Bearing',
        manufacturer: null,
        size: null,
        status: 'PENDING',
        duplicateFlag: true,
        matchedErpId: 'erp-exact-1',
        matchScore: 1,
        matchClassification: 'EXACT',
        sourceRow: 2,
      },
      {
        id: 'bi-2',
        partNumber: '6205 2RSH',
        normalizedPartNumber: '62052RSH',
        productName: 'Deep Groove Ball Bearing',
        manufacturer: null,
        size: null,
        status: 'PENDING',
        duplicateFlag: true,
        matchedErpId: 'erp-fuzzy-1',
        matchScore: 0.86,
        matchClassification: 'FUZZY',
        sourceRow: 6,
      },
    ];

    const matched = associateBatchItemsWithPreviewRows(previewRows, batchItems);
    expect(matched.get(1)).toBeUndefined(); // INVALID row never receives batch classification
    expect(matched.get(2)?.matchClassification).toBe('FUZZY');
    expect(matched.get(2)?.matchScore).toBe(0.86);
    expect(matched.get(3)?.matchClassification).toBe('EXACT');
    expect(matched.get(3)?.matchedErpId).toBe('erp-exact-1');

    expect(summarizeBatchMatches(batchItems)).toEqual({
      EXACT: 1,
      FUZZY: 1,
      NONE: 0,
    });
  });
});
