import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScrapedPage } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_RESEARCH_CACHE_DIR = path.resolve(
  __dirname,
  '../../../.cache/research'
);
export const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface CachedPageMetadata {
  truncated: boolean;
  bytesRead: number;
  contentLength: number | null;
}

export interface CacheLookupResult {
  page: ScrapedPage;
  metadata?: CachedPageMetadata;
}

interface StoredCacheEntry {
  page: ScrapedPage;
  cachedAtMs: number;
  metadata?: CachedPageMetadata;
}

export interface ResearchPageCacheOptions {
  cacheDir?: string;
  ttlMs?: number;
  now?: () => number;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export class ResearchPageCache {
  private readonly cacheDir: string;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: ResearchPageCacheOptions = {}) {
    this.cacheDir = options.cacheDir ?? DEFAULT_RESEARCH_CACHE_DIR;
    this.ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    this.now = options.now ?? (() => Date.now());
  }

  public getFilePathForUrl(finalUrl: string): string {
    return path.join(this.cacheDir, `${sha256Hex(finalUrl)}.json`);
  }

  public async get(url: string): Promise<CacheLookupResult | null> {
    if (this.ttlMs <= 0) {
      return null;
    }

    const filePath = this.getFilePathForUrl(url);
    let raw: string;
    try {
      raw = await fs.readFile(filePath, 'utf8');
    } catch {
      return null;
    }

    let parsed: StoredCacheEntry;
    try {
      parsed = JSON.parse(raw) as StoredCacheEntry;
    } catch {
      return null;
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.cachedAtMs !== 'number' ||
      !parsed.page ||
      typeof parsed.page.html !== 'string'
    ) {
      return null;
    }

    if (this.now() - parsed.cachedAtMs > this.ttlMs) {
      await fs.unlink(filePath).catch(() => undefined);
      return null;
    }

    return {
      page: {
        ...parsed.page,
        fromCache: true,
      },
      ...(parsed.metadata ? { metadata: parsed.metadata } : {}),
    };
  }

  public async set(
    finalUrl: string,
    page: ScrapedPage,
    metadata?: CachedPageMetadata
  ): Promise<void> {
    if (this.ttlMs <= 0) {
      return;
    }

    await fs.mkdir(this.cacheDir, { recursive: true });

    const entry: StoredCacheEntry = {
      page: {
        ...page,
        fromCache: false,
      },
      cachedAtMs: this.now(),
      ...(metadata ? { metadata } : {}),
    };

    const targetPath = this.getFilePathForUrl(finalUrl);
    const tempPath = `${targetPath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;

    await fs.writeFile(tempPath, JSON.stringify(entry), 'utf8');
    await fs.rename(tempPath, targetPath);
  }
}
