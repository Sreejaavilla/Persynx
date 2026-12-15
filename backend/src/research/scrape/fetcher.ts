import {
  DEFAULT_CACHE_TTL_MS,
  ResearchPageCache,
  sha256Hex,
  type CachedPageMetadata,
} from './cache.js';
import {
  DEFAULT_DOMAIN_DELAY_MS,
  DomainRateLimiter,
  sleepWithSignal,
} from './rateLimiter.js';
import { RobotsChecker } from './robots.js';
import type { PageFetcher, ScrapedPage } from './types.js';

export const DEFAULT_USER_AGENT = 'PersynxBot/0.1 (+https://github.com/Sreejaavilla/Persynx)';
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
export const DEFAULT_FETCH_MAX_RETRIES = 2;
export const DEFAULT_FETCH_RETRY_BACKOFF_MS: readonly number[] = [1_000, 2_000];
export const DEFAULT_MAX_REDIRECTS = 5;
export const DEFAULT_MAX_HTML_BYTES = 2 * 1024 * 1024;

export type FetchErrorCode =
  | 'ROBOTS_DISALLOWED'
  | 'FETCH_TIMEOUT'
  | 'FETCH_FAILED'
  | 'RATE_LIMITED'
  | 'BLOCKED'
  | 'UNSUPPORTED_CONTENT_TYPE'
  | 'TOO_LARGE';

export class FetchError extends Error {
  public readonly code: FetchErrorCode;
  public readonly status?: number;
  public readonly url?: string;
  public readonly retryAfter?: number;

  constructor(
    code: FetchErrorCode,
    message: string,
    details?: {
      status?: number;
      url?: string;
      retryAfter?: number;
      cause?: unknown;
    }
  ) {
    super(message, details?.cause !== undefined ? { cause: details.cause } : undefined);
    this.name = 'FetchError';
    this.code = code;
    if (details?.status !== undefined) {
      this.status = details.status;
    }
    if (details?.url !== undefined) {
      this.url = details.url;
    }
    if (details?.retryAfter !== undefined) {
      this.retryAfter = details.retryAfter;
    }
  }
}

export interface FetchSourceMetadata extends CachedPageMetadata {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  fetchedAt: string;
  fromCache: boolean;
  contentSha256: string;
}

export interface PageFetcherOptions {
  userAgent?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBackoffMs?: readonly number[];
  maxRedirects?: number;
  maxHtmlBytes?: number;
  /** Controls 2 MB cap handling: defaults to 'truncate' per §7.0; set 'error' to throw TOO_LARGE. */
  tooLargeBehavior?: 'truncate' | 'error';
  /** Optional hard upper ceiling in bytes above which TOO_LARGE is thrown immediately. */
  hardMaxHtmlBytes?: number;
  allowedDomains?: readonly string[] | ((url: URL) => boolean);
  cache?: ResearchPageCache;
  cacheDir?: string;
  cacheTtlMs?: number;
  robots?: RobotsChecker;
  robotsTtlMs?: number;
  robotsTimeoutMs?: number;
  rateLimiter?: DomainRateLimiter;
  minDomainDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  onSourceMetadata?: (metadata: FetchSourceMetadata) => void;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function normalizeCandidateUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    throw new FetchError('FETCH_FAILED', `Invalid URL: ${rawUrl}`, {
      url: rawUrl,
      cause: error,
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new FetchError('BLOCKED', `Unsupported URL protocol: ${parsed.protocol}`, {
      url: rawUrl,
    });
  }

  parsed.hash = '';
  return parsed;
}

function isDomainAllowed(
  url: URL,
  allowedDomains?: readonly string[] | ((url: URL) => boolean)
): boolean {
  if (!allowedDomains) {
    return true;
  }
  if (typeof allowedDomains === 'function') {
    return allowedDomains(url);
  }

  const hostname = url.hostname.toLowerCase();
  return allowedDomains.some((entry) => {
    const normalized = entry.trim().toLowerCase().replace(/^\.+/, '');
    if (!normalized) {
      return false;
    }
    return hostname === normalized || hostname.endsWith(`.${normalized}`);
  });
}

function parseCharset(contentType: string): string {
  const match = /;\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  return match?.[1]?.trim() || 'utf-8';
}

function parseContentLength(headers: Headers): number | null {
  const raw = headers.get('content-length');
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function parseRetryAfterSeconds(headers: Headers, nowMs: number): number | undefined {
  const raw = headers.get('retry-after')?.trim();
  if (!raw) {
    return undefined;
  }
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const seconds = Number(raw);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
  }
  const targetMs = Date.parse(raw);
  if (Number.isNaN(targetMs)) {
    return undefined;
  }
  const deltaMs = targetMs - nowMs;
  return deltaMs <= 0 ? 0 : Math.ceil(deltaMs / 1000);
}

function trimIncompleteTrailingUtf8(bytes: Uint8Array): Uint8Array {
  if (bytes.length === 0) {
    return bytes;
  }

  let end = bytes.length;
  // Walk back past at most 3 UTF-8 continuation bytes (10xxxxxx).
  let continuationCount = 0;
  while (end > 0 && continuationCount < 3 && (bytes[end - 1]! & 0xc0) === 0x80) {
    end -= 1;
    continuationCount += 1;
  }

  if (end === 0) {
    return bytes;
  }

  const lead = bytes[end - 1]!;
  let expectedLength = 1;
  if ((lead & 0x80) === 0) {
    expectedLength = 1;
  } else if ((lead & 0xe0) === 0xc0) {
    expectedLength = 2;
  } else if ((lead & 0xf0) === 0xe0) {
    expectedLength = 3;
  } else if ((lead & 0xf8) === 0xf0) {
    expectedLength = 4;
  }

  const actualLength = continuationCount + 1;
  if (actualLength < expectedLength) {
    return bytes.subarray(0, end - 1);
  }
  return bytes;
}

function decodeHtmlBuffer(bytes: Uint8Array, contentType: string): string {
  const charset = parseCharset(contentType).toLowerCase();
  const normalizedBytes =
    charset === 'utf-8' || charset === 'utf8' ? trimIncompleteTrailingUtf8(bytes) : bytes;

  try {
    return new TextDecoder(charset, { fatal: false }).decode(normalizedBytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(
      trimIncompleteTrailingUtf8(bytes)
    );
  }
}

async function readHtmlBody(
  response: Response,
  url: string,
  maxHtmlBytes: number,
  tooLargeBehavior: 'truncate' | 'error',
  hardMaxHtmlBytes?: number
): Promise<{ html: string; truncated: boolean; bytesRead: number; contentLength: number | null }> {
  const contentType = response.headers.get('content-type') ?? 'text/html';
  const contentLength = parseContentLength(response.headers);

  if (hardMaxHtmlBytes !== undefined && contentLength !== null && contentLength > hardMaxHtmlBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new FetchError(
      'TOO_LARGE',
      `Response Content-Length (${contentLength} bytes) exceeds hard limit (${hardMaxHtmlBytes} bytes).`,
      { status: response.status, url }
    );
  }

  if (tooLargeBehavior === 'error' && contentLength !== null && contentLength > maxHtmlBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new FetchError(
      'TOO_LARGE',
      `Response Content-Length (${contentLength} bytes) exceeds ${maxHtmlBytes} byte limit.`,
      { status: response.status, url }
    );
  }

  const chunks: Uint8Array[] = [];
  let collectedBytes = 0;
  let totalReadBytes = 0;
  let truncated = false;

  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    totalReadBytes = buffer.byteLength;
    if (hardMaxHtmlBytes !== undefined && totalReadBytes > hardMaxHtmlBytes) {
      throw new FetchError('TOO_LARGE', `Response exceeds hard limit (${hardMaxHtmlBytes} bytes).`, {
        status: response.status,
        url,
      });
    }
    if (totalReadBytes > maxHtmlBytes) {
      if (tooLargeBehavior === 'error') {
        throw new FetchError('TOO_LARGE', `Response exceeds ${maxHtmlBytes} byte limit.`, {
          status: response.status,
          url,
        });
      }
      truncated = true;
      const sliced = buffer.subarray(0, maxHtmlBytes);
      return {
        html: decodeHtmlBuffer(sliced, contentType),
        truncated,
        bytesRead: sliced.byteLength,
        contentLength,
      };
    }
    return {
      html: decodeHtmlBuffer(buffer, contentType),
      truncated: false,
      bytesRead: buffer.byteLength,
      contentLength,
    };
  }

  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }

      totalReadBytes += value.byteLength;

      if (hardMaxHtmlBytes !== undefined && totalReadBytes > hardMaxHtmlBytes) {
        await reader.cancel('Response exceeded hard HTML limit').catch(() => undefined);
        throw new FetchError(
          'TOO_LARGE',
          `Response exceeded hard limit (${hardMaxHtmlBytes} bytes).`,
          { status: response.status, url }
        );
      }

      const remaining = maxHtmlBytes - collectedBytes;
      if (value.byteLength > remaining) {
        if (tooLargeBehavior === 'error') {
          await reader.cancel('Response exceeded max HTML size').catch(() => undefined);
          throw new FetchError('TOO_LARGE', `Response exceeded ${maxHtmlBytes} byte limit.`, {
            status: response.status,
            url,
          });
        }
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          collectedBytes += remaining;
        }
        truncated = true;
        await reader.cancel('Truncated HTML at max size').catch(() => undefined);
        break;
      }

      chunks.push(value);
      collectedBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = Buffer.concat(chunks);
  return {
    html: decodeHtmlBuffer(merged, contentType),
    truncated,
    bytesRead: merged.byteLength,
    contentLength,
  };
}

class RetryableAttemptError extends Error {
  public readonly fetchError: FetchError;

  constructor(fetchError: FetchError) {
    super(fetchError.message, { cause: fetchError });
    this.name = 'RetryableAttemptError';
    this.fetchError = fetchError;
  }
}

export function createPageFetcher(options: PageFetcherOptions = {}): PageFetcher {
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_FETCH_MAX_RETRIES;
  const retryBackoffMs = options.retryBackoffMs ?? DEFAULT_FETCH_RETRY_BACKOFF_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxHtmlBytes = options.maxHtmlBytes ?? DEFAULT_MAX_HTML_BYTES;
  const tooLargeBehavior = options.tooLargeBehavior ?? 'truncate';
  const hardMaxHtmlBytes = options.hardMaxHtmlBytes;
  const allowedDomains = options.allowedDomains;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const sleep = options.sleep ?? sleepWithSignal;
  const now = options.now ?? (() => Date.now());
  const onSourceMetadata = options.onSourceMetadata;

  const rateLimiter =
    options.rateLimiter ??
    new DomainRateLimiter({
      minDelayMs: options.minDomainDelayMs ?? DEFAULT_DOMAIN_DELAY_MS,
      now,
      sleep,
    });

  const cache =
    options.cache ??
    new ResearchPageCache({
      ...(options.cacheDir ? { cacheDir: options.cacheDir } : {}),
      ttlMs: options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
      now,
    });

  const robots =
    options.robots ??
    new RobotsChecker({
      userAgent,
      ttlMs: options.robotsTtlMs ?? DEFAULT_CACHE_TTL_MS,
      timeoutMs: options.robotsTimeoutMs ?? timeoutMs,
      rateLimiter,
      fetchImpl,
      now,
    });

  async function enforcePolicyAndCache(
    url: URL,
    initialUrl: string,
    signal?: AbortSignal
  ): Promise<ScrapedPage | null> {
    if (!isDomainAllowed(url, allowedDomains)) {
      throw new FetchError(
        'BLOCKED',
        `Domain "${url.hostname}" is outside the allowed domain list.`,
        { url: url.toString() }
      );
    }

    const robotsOutcome = await robots.checkUrl(url, signal);
    if (!robotsOutcome.allowed) {
      const robotsError = new FetchError(
        robotsOutcome.errorCode ?? 'ROBOTS_DISALLOWED',
        robotsOutcome.reason ?? `Disallowed by robots.txt: ${url.toString()}`,
        {
          url: url.toString(),
          ...(robotsOutcome.status !== undefined ? { status: robotsOutcome.status } : {}),
          ...(robotsOutcome.cause !== undefined ? { cause: robotsOutcome.cause } : {}),
        }
      );
      if (
        (robotsError.code === 'FETCH_TIMEOUT' || robotsError.code === 'FETCH_FAILED') &&
        !signal?.aborted
      ) {
        throw new RetryableAttemptError(robotsError);
      }
      throw robotsError;
    }

    const cached = await cache.get(url.toString());
    if (cached) {
      const page: ScrapedPage = {
        ...cached.page,
        url: initialUrl,
        fromCache: true,
      };
      if (onSourceMetadata) {
        onSourceMetadata({
          url: page.url,
          finalUrl: page.finalUrl,
          status: page.status,
          contentType: page.contentType,
          fetchedAt: page.fetchedAt,
          fromCache: true,
          contentSha256: page.contentSha256,
          truncated: cached.metadata?.truncated ?? false,
          bytesRead: cached.metadata?.bytesRead ?? Buffer.byteLength(page.html, 'utf8'),
          contentLength: cached.metadata?.contentLength ?? null,
        });
      }
      return page;
    }

    return null;
  }

  async function fetchOnceFollowingRedirects(
    startUrl: URL,
    initialUrl: string,
    callerSignal?: AbortSignal
  ): Promise<ScrapedPage> {
    let currentUrl = startUrl;

    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
      const policyHit = await enforcePolicyAndCache(currentUrl, initialUrl, callerSignal);
      if (policyHit) {
        return policyHit;
      }

      const targetString = currentUrl.toString();

      const response = await rateLimiter.schedule(
        currentUrl.hostname,
        async () => {
          const timeoutSignal = AbortSignal.timeout(timeoutMs);
          const combinedSignal = callerSignal
            ? AbortSignal.any([callerSignal, timeoutSignal])
            : timeoutSignal;

          try {
            return await fetchImpl(targetString, {
              method: 'GET',
              redirect: 'manual',
              headers: {
                'User-Agent': userAgent,
                Accept: 'text/html',
              },
              signal: combinedSignal,
            });
          } catch (error) {
            if (callerSignal?.aborted) {
              throw new FetchError('FETCH_FAILED', `Fetch aborted for ${targetString}`, {
                url: targetString,
                cause: error,
              });
            }
            if (
              timeoutSignal.aborted ||
              (error instanceof Error &&
                (error.name === 'TimeoutError' || error.name === 'AbortError'))
            ) {
              throw new RetryableAttemptError(
                new FetchError('FETCH_TIMEOUT', `Timed out fetching ${targetString}`, {
                  url: targetString,
                  cause: error,
                })
              );
            }
            throw new RetryableAttemptError(
              new FetchError(
                'FETCH_FAILED',
                `Network error fetching ${targetString}: ${error instanceof Error ? error.message : String(error)}`,
                { url: targetString, cause: error }
              )
            );
          }
        },
        callerSignal
      );

      if (REDIRECT_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        if (redirectCount >= maxRedirects) {
          throw new FetchError(
            'FETCH_FAILED',
            `Exceeded maximum redirect count (${maxRedirects}) fetching ${initialUrl}`,
            { status: response.status, url: targetString }
          );
        }

        const location = response.headers.get('location')?.trim();
        if (!location) {
          throw new FetchError(
            'FETCH_FAILED',
            `Redirect response (${response.status}) missing Location header at ${targetString}`,
            { status: response.status, url: targetString }
          );
        }

        let resolvedRedirect: URL;
        try {
          resolvedRedirect = new URL(location, currentUrl);
        } catch (error) {
          throw new FetchError(
            'FETCH_FAILED',
            `Invalid redirect Location "${location}" from ${targetString}`,
            { status: response.status, url: targetString, cause: error }
          );
        }

        currentUrl = normalizeCandidateUrl(resolvedRedirect.toString());
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel().catch(() => undefined);
        throw new FetchError(
          'BLOCKED',
          `Access denied (HTTP ${response.status}) for ${targetString}`,
          { status: response.status, url: targetString }
        );
      }

      if (response.status === 429) {
        await response.body?.cancel().catch(() => undefined);
        const retryAfter = parseRetryAfterSeconds(response.headers, now());
        throw new FetchError(
          'RATE_LIMITED',
          `Rate limited (HTTP 429) for ${targetString}`,
          {
            status: 429,
            url: targetString,
            ...(retryAfter !== undefined ? { retryAfter } : {}),
          }
        );
      }

      if (response.status >= 400 && response.status < 500) {
        await response.body?.cancel().catch(() => undefined);
        throw new FetchError(
          'FETCH_FAILED',
          `HTTP ${response.status} fetching ${targetString}`,
          { status: response.status, url: targetString }
        );
      }

      if (response.status >= 500) {
        await response.body?.cancel().catch(() => undefined);
        throw new RetryableAttemptError(
          new FetchError(
            'FETCH_FAILED',
            `Upstream server error (HTTP ${response.status}) fetching ${targetString}`,
            { status: response.status, url: targetString }
          )
        );
      }

      if (response.status < 200 || response.status >= 300) {
        await response.body?.cancel().catch(() => undefined);
        throw new FetchError(
          'FETCH_FAILED',
          `Unexpected HTTP status ${response.status} fetching ${targetString}`,
          { status: response.status, url: targetString }
        );
      }

      const rawContentType = response.headers.get('content-type')?.trim() ?? '';
      const mimeType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
      if (mimeType !== 'text/html') {
        await response.body?.cancel().catch(() => undefined);
        throw new FetchError(
          'UNSUPPORTED_CONTENT_TYPE',
          `Unsupported content type "${rawContentType || 'unknown'}" at ${targetString}; expected text/html.`,
          { status: response.status, url: targetString }
        );
      }

      let bodyResult: {
        html: string;
        truncated: boolean;
        bytesRead: number;
        contentLength: number | null;
      };
      try {
        bodyResult = await readHtmlBody(
          response,
          targetString,
          maxHtmlBytes,
          tooLargeBehavior,
          hardMaxHtmlBytes
        );
      } catch (error) {
        if (error instanceof FetchError) {
          throw error;
        }
        if (callerSignal?.aborted) {
          throw new FetchError('FETCH_FAILED', `Fetch aborted reading body from ${targetString}`, {
            url: targetString,
            cause: error,
          });
        }
        if (
          error instanceof Error &&
          (error.name === 'TimeoutError' || error.name === 'AbortError')
        ) {
          throw new RetryableAttemptError(
            new FetchError('FETCH_TIMEOUT', `Timed out reading body from ${targetString}`, {
              url: targetString,
              cause: error,
            })
          );
        }
        throw new RetryableAttemptError(
          new FetchError(
            'FETCH_FAILED',
            `Stream error reading body from ${targetString}: ${error instanceof Error ? error.message : String(error)}`,
            { url: targetString, cause: error }
          )
        );
      }

      const fetchedAt = new Date(now()).toISOString();
      const contentSha256 = sha256Hex(bodyResult.html);

      const page: ScrapedPage = {
        url: initialUrl,
        finalUrl: targetString,
        status: response.status,
        contentType: rawContentType || 'text/html',
        html: bodyResult.html,
        fetchedAt,
        fromCache: false,
        contentSha256,
      };

      const cacheMeta: CachedPageMetadata = {
        truncated: bodyResult.truncated,
        bytesRead: bodyResult.bytesRead,
        contentLength: bodyResult.contentLength,
      };

      await cache.set(targetString, page, cacheMeta);

      if (onSourceMetadata) {
        onSourceMetadata({
          url: page.url,
          finalUrl: page.finalUrl,
          status: page.status,
          contentType: page.contentType,
          fetchedAt: page.fetchedAt,
          fromCache: false,
          contentSha256: page.contentSha256,
          ...cacheMeta,
        });
      }

      return page;
    }

    throw new FetchError(
      'FETCH_FAILED',
      `Exceeded maximum redirect count (${maxRedirects}) fetching ${initialUrl}`,
      { url: initialUrl }
    );
  }

  return {
    async fetch(url: string, opts?: { signal?: AbortSignal }): Promise<ScrapedPage> {
      const normalizedUrl = normalizeCandidateUrl(url);
      const initialUrl = normalizedUrl.toString();

      let lastError: FetchError | null = null;

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        if (opts?.signal?.aborted) {
          throw new FetchError('FETCH_FAILED', `Fetch aborted for ${initialUrl}`, {
            url: initialUrl,
            cause: opts.signal.reason,
          });
        }

        try {
          return await fetchOnceFollowingRedirects(normalizedUrl, initialUrl, opts?.signal);
        } catch (error) {
          if (error instanceof RetryableAttemptError) {
            lastError = error.fetchError;
            if (attempt < maxRetries) {
              const delay =
                retryBackoffMs[attempt] ?? retryBackoffMs[retryBackoffMs.length - 1] ?? 1_000;
              try {
                await sleep(delay, opts?.signal);
              } catch (sleepAbortError) {
                throw new FetchError('FETCH_FAILED', `Fetch aborted during retry backoff`, {
                  url: initialUrl,
                  cause: sleepAbortError,
                });
              }
              continue;
            }
            throw lastError;
          }

          if (error instanceof FetchError) {
            throw error;
          }

          if (
            opts?.signal?.aborted ||
            (error instanceof DOMException && error.name === 'AbortError')
          ) {
            throw new FetchError('FETCH_FAILED', `Fetch aborted for ${initialUrl}`, {
              url: initialUrl,
              cause: error,
            });
          }

          throw new FetchError(
            'FETCH_FAILED',
            error instanceof Error ? error.message : String(error),
            { url: initialUrl, cause: error }
          );
        }
      }

      throw lastError ?? new FetchError('FETCH_FAILED', `Failed to fetch ${initialUrl}`);
    },
  };
}
