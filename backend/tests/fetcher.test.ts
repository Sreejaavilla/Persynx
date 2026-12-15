import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CACHE_TTL_MS,
  DEFAULT_RESEARCH_CACHE_DIR,
} from '../src/research/scrape/cache.js';
import {
  createPageFetcher,
  DEFAULT_FETCH_MAX_RETRIES,
  DEFAULT_FETCH_RETRY_BACKOFF_MS,
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_MAX_HTML_BYTES,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_USER_AGENT,
  FetchError,
  type FetchSourceMetadata,
} from '../src/research/scrape/fetcher.js';
import {
  DEFAULT_DOMAIN_DELAY_MS,
  DEFAULT_DOMAIN_MAX_CONCURRENCY,
} from '../src/research/scrape/rateLimiter.js';
import type { PageFetcher } from '../src/research/scrape/types.js';

type RouteHandler = (req: http.IncomingMessage, res: http.ServerResponse) => void;

describe('B1.1 PageFetcher (node:http local server)', () => {
  let server: http.Server;
  let baseUrl: string;
  let currentHandler: RouteHandler;
  let tempCacheDirs: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      currentHandler(req, res);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    currentHandler = (_req, res) => {
      res.writeHead(404);
      res.end();
    };
  });

  afterEach(async () => {
    for (const dir of tempCacheDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempCacheDirs = [];
    vi.restoreAllMocks();
  });

  async function makeTempCacheDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'persynx-fetcher-cache-'));
    tempCacheDirs.push(dir);
    return dir;
  }

  it('exposes the planned defaults for User-Agent, timeout, retries, backoff, redirects, cache, and rate limits', () => {
    expect(DEFAULT_USER_AGENT).toBe(
      'PersynxBot/0.1 (+https://github.com/Sreejaavilla/Persynx)'
    );
    expect(DEFAULT_FETCH_TIMEOUT_MS).toBe(15_000);
    expect(DEFAULT_FETCH_MAX_RETRIES).toBe(2);
    expect(DEFAULT_FETCH_RETRY_BACKOFF_MS).toEqual([1_000, 2_000]);
    expect(DEFAULT_MAX_REDIRECTS).toBe(5);
    expect(DEFAULT_MAX_HTML_BYTES).toBe(2 * 1024 * 1024);
    expect(DEFAULT_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(DEFAULT_DOMAIN_DELAY_MS).toBe(1_500);
    expect(DEFAULT_DOMAIN_MAX_CONCURRENCY).toBe(1);
    expect(DEFAULT_RESEARCH_CACHE_DIR.replace(/\\/g, '/')).toMatch(
      /backend\/\.cache\/research$/
    );
  });

  it('retries timeouts up to maxRetries and throws FETCH_TIMEOUT when all attempts time out', async () => {
    const cacheDir = await makeTempCacheDir();
    let slowHits = 0;

    currentHandler = (req, res) => {
      if (req.url === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('User-agent: *\nAllow: /\n');
        return;
      }
      if (req.url === '/slow') {
        slowHits += 1;
        // Deliberately leave response open past timeoutMs without leaking handles forever.
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.end();
          }
        }, 1_500);
        res.on('close', () => clearTimeout(timer));
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const fetcher: PageFetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      timeoutMs: 80,
      robotsTimeoutMs: 2_000,
      maxRetries: 2,
      retryBackoffMs: [10, 20],
      minDomainDelayMs: 0,
    });

    let caught: unknown;
    try {
      await fetcher.fetch(`${baseUrl}/slow`);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(FetchError);
    expect((caught as FetchError).code).toBe('FETCH_TIMEOUT');
    expect(slowHits).toBe(3);
  });

  it('retries 5xx responses with configured [1000, 2000] backoff and succeeds on the third attempt', async () => {
    const cacheDir = await makeTempCacheDir();
    let productHits = 0;
    const sleepSpy = vi.fn(async () => undefined);
    const seenUserAgents: string[] = [];

    currentHandler = (req, res) => {
      if (req.headers['user-agent']) {
        seenUserAgents.push(req.headers['user-agent']);
      }
      if (req.url === '/robots.txt') {
        res.writeHead(404);
        res.end();
        return;
      }
      if (req.url === '/flaky') {
        productHits += 1;
        if (productHits === 1) {
          res.writeHead(503);
          res.end('Unavailable');
          return;
        }
        if (productHits === 2) {
          res.writeHead(502);
          res.end('Bad Gateway');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html><title>6205-2RSH</title><body><p>Bearing</p></body></html>');
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const fetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      maxRetries: 2,
      retryBackoffMs: [1_000, 2_000],
      minDomainDelayMs: 0,
      sleep: sleepSpy,
    });

    const page = await fetcher.fetch(`${baseUrl}/flaky`);

    expect(productHits).toBe(3);
    expect(sleepSpy.mock.calls.map((c) => c[0])).toEqual([1_000, 2_000]);
    expect(seenUserAgents.every((ua) => ua === DEFAULT_USER_AGENT)).toBe(true);
    expect(page.status).toBe(200);
    expect(page.url).toBe(`${baseUrl}/flaky`);
    expect(page.finalUrl).toBe(`${baseUrl}/flaky`);
    expect(page.fromCache).toBe(false);
    expect(page.contentSha256).toHaveLength(64);
    expect(page.html).toContain('6205-2RSH');
  });

  it('does not retry 403 BLOCKED, 404/410 FETCH_FAILED, 429 RATE_LIMITED, or non-HTML content', async () => {
    const cacheDir = await makeTempCacheDir();
    const counts: Record<string, number> = {};

    currentHandler = (req, res) => {
      const urlPath = req.url ?? '/';
      counts[urlPath] = (counts[urlPath] ?? 0) + 1;
      if (urlPath === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('User-agent: *\nAllow: /\n');
        return;
      }
      if (urlPath === '/forbidden') {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (urlPath === '/missing') {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      if (urlPath === '/gone') {
        res.writeHead(410);
        res.end('Gone');
        return;
      }
      if (urlPath === '/throttled') {
        res.writeHead(429, { 'Retry-After': '45' });
        res.end('Too Many Requests');
        return;
      }
      if (urlPath === '/datasheet.pdf') {
        res.writeHead(200, { 'Content-Type': 'application/pdf' });
        res.end('%PDF-1.4');
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const fetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 0,
      retryBackoffMs: [10, 20],
    });

    await expect(fetcher.fetch(`${baseUrl}/forbidden`)).rejects.toMatchObject({
      code: 'BLOCKED',
      status: 403,
    });
    expect(counts['/forbidden']).toBe(1);

    await expect(fetcher.fetch(`${baseUrl}/missing`)).rejects.toMatchObject({
      code: 'FETCH_FAILED',
      status: 404,
    });
    expect(counts['/missing']).toBe(1);

    await expect(fetcher.fetch(`${baseUrl}/gone`)).rejects.toMatchObject({
      code: 'FETCH_FAILED',
      status: 410,
    });
    expect(counts['/gone']).toBe(1);

    await expect(fetcher.fetch(`${baseUrl}/throttled`)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      retryAfter: 45,
    });
    expect(counts['/throttled']).toBe(1);

    await expect(fetcher.fetch(`${baseUrl}/datasheet.pdf`)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CONTENT_TYPE',
      status: 200,
    });
    expect(counts['/datasheet.pdf']).toBe(1);
  });

  it('rechecks allowlist and robots.txt after redirects and enforces the 5-redirect limit', async () => {
    const cacheDir = await makeTempCacheDir();
    let secretHits = 0;

    currentHandler = (req, res) => {
      if (req.url === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('User-agent: *\nDisallow: /private/\n');
        return;
      }
      if (req.url === '/redirect-outside') {
        res.writeHead(302, { Location: 'http://outside.example.com/product' });
        res.end();
        return;
      }
      if (req.url === '/redirect-private') {
        res.writeHead(301, { Location: '/private/hidden' });
        res.end();
        return;
      }
      if (req.url === '/private/hidden') {
        secretHits += 1;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>Hidden</html>');
        return;
      }
      if (req.url?.startsWith('/hop-')) {
        const hop = Number(req.url.slice(5));
        if (hop < 6) {
          res.writeHead(302, { Location: `/hop-${hop + 1}` });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>Too late</html>');
        return;
      }
      if (req.url === '/ok-redirect') {
        res.writeHead(302, { Location: '/final-product' });
        res.end();
        return;
      }
      if (req.url === '/final-product') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><h1>Final Product</h1></html>');
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const fetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 0,
      maxRedirects: 5,
    });

    await expect(fetcher.fetch(`${baseUrl}/redirect-outside`)).rejects.toMatchObject({
      code: 'BLOCKED',
    });

    await expect(fetcher.fetch(`${baseUrl}/redirect-private`)).rejects.toMatchObject({
      code: 'ROBOTS_DISALLOWED',
    });
    expect(secretHits).toBe(0);

    await expect(fetcher.fetch(`${baseUrl}/hop-0`)).rejects.toMatchObject({
      code: 'FETCH_FAILED',
    });

    const page = await fetcher.fetch(`${baseUrl}/ok-redirect`);
    expect(page.url).toBe(`${baseUrl}/ok-redirect`);
    expect(page.finalUrl).toBe(`${baseUrl}/final-product`);
    expect(page.html).toContain('Final Product');
  });

  it('honours robots.txt disallow/allow specificity and caches robots rules for 24 hours', async () => {
    const cacheDir = await makeTempCacheDir();
    let robotsRequests = 0;
    let blockedPageRequests = 0;
    let fakeNowMs = 1_700_000_000_000;

    currentHandler = (req, res) => {
      if (req.url === '/robots.txt') {
        robotsRequests += 1;
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(
          [
            'User-agent: OtherBot',
            'Disallow: /',
            '',
            'User-agent: PersynxBot',
            'Disallow: /blocked/',
            'Allow: /blocked/public.html',
          ].join('\n')
        );
        return;
      }
      if (req.url?.startsWith('/blocked/secret')) {
        blockedPageRequests += 1;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>Secret</html>');
        return;
      }
      if (req.url === '/blocked/public.html') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>Public Spec</html>');
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const fetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 0,
      now: () => fakeNowMs,
    });

    await expect(fetcher.fetch(`${baseUrl}/blocked/secret`)).rejects.toMatchObject({
      code: 'ROBOTS_DISALLOWED',
    });
    expect(blockedPageRequests).toBe(0);
    expect(robotsRequests).toBe(1);

    const allowedPage = await fetcher.fetch(`${baseUrl}/blocked/public.html`);
    expect(allowedPage.html).toContain('Public Spec');
    expect(robotsRequests).toBe(1);

    // Advance past 24 hours; robots.txt cache should refresh.
    fakeNowMs += DEFAULT_CACHE_TTL_MS + 1;
    await expect(fetcher.fetch(`${baseUrl}/blocked/secret-2`)).rejects.toMatchObject({
      code: 'ROBOTS_DISALLOWED',
    });
    expect(robotsRequests).toBe(2);
  });

  it('caches fetched HTML on disk keyed by SHA-256 of finalUrl for 24 hours and sets fromCache/contentSha256', async () => {
    const cacheDir = await makeTempCacheDir();
    let pageHits = 0;
    let fakeNowMs = 1_700_000_000_000;
    const htmlBody = '<!doctype html><html><body><h1>Product 6205</h1></body></html>';
    const expectedContentSha = createHash('sha256').update(htmlBody, 'utf8').digest('hex');

    currentHandler = (req, res) => {
      if (req.url === '/robots.txt') {
        res.writeHead(404);
        res.end();
        return;
      }
      if (req.url === '/cached-product') {
        pageHits += 1;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(htmlBody);
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const fetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 0,
      now: () => fakeNowMs,
    });

    const first = await fetcher.fetch(`${baseUrl}/cached-product`);
    expect(pageHits).toBe(1);
    expect(first.fromCache).toBe(false);
    expect(first.contentSha256).toBe(expectedContentSha);
    expect(Object.keys(first).sort()).toEqual([
      'contentSha256',
      'contentType',
      'fetchedAt',
      'finalUrl',
      'fromCache',
      'html',
      'status',
      'url',
    ]);

    const expectedCacheFile = path.join(
      cacheDir,
      `${createHash('sha256').update(`${baseUrl}/cached-product`).digest('hex')}.json`
    );
    await expect(fs.stat(expectedCacheFile)).resolves.toBeDefined();

    // Within 24h: cache hit without hitting server again.
    fakeNowMs += 60 * 60 * 1000;
    const second = await fetcher.fetch(`${baseUrl}/cached-product`);
    expect(pageHits).toBe(1);
    expect(second.fromCache).toBe(true);
    expect(second.html).toBe(htmlBody);
    expect(second.contentSha256).toBe(expectedContentSha);
    expect(second.fetchedAt).toBe(first.fetchedAt);

    // Past 24h TTL: cache expires and re-fetches.
    fakeNowMs += DEFAULT_CACHE_TTL_MS;
    const third = await fetcher.fetch(`${baseUrl}/cached-product`);
    expect(pageHits).toBe(2);
    expect(third.fromCache).toBe(false);
  });

  it('truncates oversized HTML at the configured limit, records source metadata, and throws TOO_LARGE when configured/hard-capped', async () => {
    const cacheDir = await makeTempCacheDir();
    const largeHtml = `<html><body>${'A'.repeat(4096)}</body></html>`;
    const capturedMeta: FetchSourceMetadata[] = [];

    currentHandler = (req, res) => {
      if (req.url === '/robots.txt') {
        res.writeHead(404);
        res.end();
        return;
      }
      if (req.url === '/oversized') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(Buffer.byteLength(largeHtml, 'utf8')),
        });
        res.end(largeHtml);
        return;
      }
      res.writeHead(404);
      res.end();
    };

    const truncatingFetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 0,
      maxHtmlBytes: 1024,
      tooLargeBehavior: 'truncate',
      onSourceMetadata: (meta) => capturedMeta.push(meta),
    });

    const truncatedPage = await truncatingFetcher.fetch(`${baseUrl}/oversized`);
    expect(Buffer.byteLength(truncatedPage.html, 'utf8')).toBe(1024);
    expect(truncatedPage.contentSha256).toBe(
      createHash('sha256').update(truncatedPage.html, 'utf8').digest('hex')
    );
    expect(capturedMeta).toHaveLength(1);
    expect(capturedMeta[0]).toMatchObject({
      finalUrl: `${baseUrl}/oversized`,
      truncated: true,
      bytesRead: 1024,
      contentLength: Buffer.byteLength(largeHtml, 'utf8'),
      fromCache: false,
    });

    // Cache hit preserves truncation metadata cleanly.
    const cachedPage = await truncatingFetcher.fetch(`${baseUrl}/oversized`);
    expect(cachedPage.fromCache).toBe(true);
    expect(capturedMeta).toHaveLength(2);
    expect(capturedMeta[1]?.truncated).toBe(true);

    // Rejecting policy throws FetchError('TOO_LARGE') without retrying.
    const strictCacheDir = await makeTempCacheDir();
    const strictFetcher = createPageFetcher({
      cacheDir: strictCacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 0,
      maxHtmlBytes: 1024,
      tooLargeBehavior: 'error',
    });

    await expect(strictFetcher.fetch(`${baseUrl}/oversized`)).rejects.toMatchObject({
      code: 'TOO_LARGE',
      status: 200,
    });
  });

  it('enforces max 1 concurrent request and minimum delay between requests to the same domain', async () => {
    const cacheDir = await makeTempCacheDir();
    let activeRequests = 0;
    let maxActiveRequests = 0;
    const requestStartTimes: number[] = [];

    currentHandler = (req, res) => {
      if (req.url === '/robots.txt') {
        res.writeHead(404);
        res.end();
        return;
      }
      activeRequests += 1;
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
      requestStartTimes.push(Date.now());

      setTimeout(() => {
        activeRequests -= 1;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<html>${req.url}</html>`);
      }, 25);
    };

    const fetcher = createPageFetcher({
      cacheDir,
      allowedDomains: ['127.0.0.1'],
      minDomainDelayMs: 120,
    });

    const [p1, p2] = await Promise.all([
      fetcher.fetch(`${baseUrl}/item-1`),
      fetcher.fetch(`${baseUrl}/item-2`),
    ]);

    expect(p1.html).toContain('/item-1');
    expect(p2.html).toContain('/item-2');
    expect(maxActiveRequests).toBe(1);
    expect(requestStartTimes).toHaveLength(2);
    expect(requestStartTimes[1]! - requestStartTimes[0]!).toBeGreaterThanOrEqual(115);
  });
});
