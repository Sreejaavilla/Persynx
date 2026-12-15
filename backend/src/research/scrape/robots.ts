import { DEFAULT_CACHE_TTL_MS } from './cache.js';
import type { DomainRateLimiter } from './rateLimiter.js';

export interface RobotsRule {
  allow: boolean;
  pattern: string;
  regex: RegExp;
}

export interface ParsedRobotsRules {
  rules: RobotsRule[];
  fetchedAtMs: number;
}

export interface RobotsCheckOutcome {
  allowed: boolean;
  reason?: string;
  errorCode?: 'ROBOTS_DISALLOWED' | 'FETCH_TIMEOUT' | 'FETCH_FAILED' | 'RATE_LIMITED';
  status?: number;
  cause?: unknown;
}

export interface RobotsCheckerOptions {
  userAgent: string;
  ttlMs?: number;
  timeoutMs?: number;
  rateLimiter: DomainRateLimiter;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function compileRobotsPattern(rawPattern: string): RegExp {
  const anchoredEnd = rawPattern.endsWith('$');
  const core = anchoredEnd ? rawPattern.slice(0, -1) : rawPattern;
  const parts = core.split('*').map(escapeRegexLiteral);
  const regexBody = `^${parts.join('.*')}${anchoredEnd ? '$' : ''}`;
  return new RegExp(regexBody);
}

function extractAgentToken(userAgent: string): string {
  const firstWord = userAgent.trim().split(/[\s/]+/)[0] ?? '';
  return firstWord.toLowerCase();
}

function doesAgentMatch(directiveAgent: string, botToken: string): 'exact' | 'wildcard' | null {
  const normalized = directiveAgent.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === '*') {
    return 'wildcard';
  }
  const directiveProduct = normalized.split('/')[0] ?? normalized;
  if (botToken && (botToken === directiveProduct || botToken.startsWith(directiveProduct))) {
    return 'exact';
  }
  return null;
}

/**
 * Parses a robots.txt document according to RFC 9309 group matching and
 * longest-match Allow/Disallow precedence.
 */
export function parseRobotsTxt(content: string, userAgent: string): RobotsRule[] {
  const cleaned = content.replace(/^\uFEFF/, '');
  const botToken = extractAgentToken(userAgent);

  const exactRules: RobotsRule[] = [];
  const wildcardRules: RobotsRule[] = [];

  let currentTargets: Array<'exact' | 'wildcard'> = [];
  let seenNonAgentDirective = false;

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const commentIndex = rawLine.indexOf('#');
    const line = (commentIndex >= 0 ? rawLine.slice(0, commentIndex) : rawLine).trim();
    if (!line) {
      continue;
    }

    const colonIndex = line.indexOf(':');
    if (colonIndex <= 0) {
      continue;
    }

    const directive = line.slice(0, colonIndex).trim().toLowerCase();
    const value = line.slice(colonIndex + 1).trim();

    if (directive === 'user-agent') {
      if (seenNonAgentDirective) {
        currentTargets = [];
        seenNonAgentDirective = false;
      }
      const match = doesAgentMatch(value, botToken);
      if (match && !currentTargets.includes(match)) {
        currentTargets.push(match);
      }
      continue;
    }

    if (directive !== 'allow' && directive !== 'disallow') {
      if (currentTargets.length > 0) {
        seenNonAgentDirective = true;
      }
      continue;
    }

    if (currentTargets.length === 0) {
      continue;
    }

    seenNonAgentDirective = true;

    // Empty Disallow means allow all within the group; empty Allow is a no-op.
    if (!value) {
      continue;
    }

    const rule: RobotsRule = {
      allow: directive === 'allow',
      pattern: value,
      regex: compileRobotsPattern(value),
    };

    if (currentTargets.includes('exact')) {
      exactRules.push(rule);
    }
    if (currentTargets.includes('wildcard')) {
      wildcardRules.push(rule);
    }
  }

  return exactRules.length > 0 ? exactRules : wildcardRules;
}

export function isPathAllowedByRules(pathWithQuery: string, rules: readonly RobotsRule[]): boolean {
  let winningRule: RobotsRule | null = null;

  for (const rule of rules) {
    if (!rule.regex.test(pathWithQuery)) {
      continue;
    }

    if (!winningRule) {
      winningRule = rule;
      continue;
    }

    if (rule.pattern.length > winningRule.pattern.length) {
      winningRule = rule;
    } else if (
      rule.pattern.length === winningRule.pattern.length &&
      rule.allow &&
      !winningRule.allow
    ) {
      winningRule = rule;
    }
  }

  return winningRule ? winningRule.allow : true;
}

function isTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) {
    return true;
  }
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

export class RobotsChecker {
  private readonly userAgent: string;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly rateLimiter: DomainRateLimiter;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, ParsedRobotsRules>();
  private readonly inFlight = new Map<string, Promise<ParsedRobotsRules>>();

  constructor(options: RobotsCheckerOptions) {
    this.userAgent = options.userAgent;
    this.ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.rateLimiter = options.rateLimiter;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.now = options.now ?? (() => Date.now());
  }

  private async getRulesForOrigin(
    url: URL,
    signal?: AbortSignal
  ): Promise<{ ok: true; rules: RobotsRule[] } | { ok: false; failure: RobotsCheckOutcome }> {
    const originKey = url.origin.toLowerCase();
    const existing = this.cache.get(originKey);
    if (existing && this.now() - existing.fetchedAtMs <= this.ttlMs) {
      return { ok: true, rules: existing.rules };
    }

    const pending = this.inFlight.get(originKey);
    if (pending) {
      try {
        const rules = await pending;
        return { ok: true, rules: rules.rules };
      } catch (err) {
        if (err && typeof err === 'object' && 'allowed' in err) {
          return { ok: false, failure: err as RobotsCheckOutcome };
        }
        return {
          ok: false,
          failure: {
            allowed: false,
            errorCode: 'FETCH_FAILED',
            reason: err instanceof Error ? err.message : 'Failed to fetch robots.txt',
            cause: err,
          },
        };
      }
    }

    const loadPromise = this.fetchAndParseRobots(url, signal);
    this.inFlight.set(originKey, loadPromise);

    try {
      const parsed = await loadPromise;
      this.cache.set(originKey, parsed);
      return { ok: true, rules: parsed.rules };
    } catch (err) {
      if (err && typeof err === 'object' && 'allowed' in err) {
        return { ok: false, failure: err as RobotsCheckOutcome };
      }
      return {
        ok: false,
        failure: {
          allowed: false,
          errorCode: 'FETCH_FAILED',
          reason: err instanceof Error ? err.message : 'Failed to fetch robots.txt',
          cause: err,
        },
      };
    } finally {
      if (this.inFlight.get(originKey) === loadPromise) {
        this.inFlight.delete(originKey);
      }
    }
  }

  private async fetchAndParseRobots(url: URL, signal?: AbortSignal): Promise<ParsedRobotsRules> {
    const robotsUrl = new URL('/robots.txt', url.origin).toString();

    return this.rateLimiter.schedule(
      url.hostname,
      async () => {
        const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
        const combinedSignal = signal
          ? AbortSignal.any([signal, timeoutSignal])
          : timeoutSignal;

        let response: Response;
        try {
          response = await this.fetchImpl(robotsUrl, {
            method: 'GET',
            redirect: 'follow',
            headers: {
              'User-Agent': this.userAgent,
            },
            signal: combinedSignal,
          });
        } catch (error) {
          if (signal?.aborted) {
            throw {
              allowed: false,
              errorCode: 'FETCH_FAILED',
              reason: 'robots.txt fetch aborted by caller',
              cause: error,
            } satisfies RobotsCheckOutcome;
          }
          if (isTimeoutError(error, timeoutSignal)) {
            throw {
              allowed: false,
              errorCode: 'FETCH_TIMEOUT',
              reason: `Timed out fetching ${robotsUrl}`,
              cause: error,
            } satisfies RobotsCheckOutcome;
          }
          throw {
            allowed: false,
            errorCode: 'FETCH_FAILED',
            reason: `Network error fetching ${robotsUrl}: ${error instanceof Error ? error.message : String(error)}`,
            cause: error,
          } satisfies RobotsCheckOutcome;
        }

        if (response.status === 429) {
          await response.body?.cancel().catch(() => undefined);
          throw {
            allowed: false,
            errorCode: 'RATE_LIMITED',
            status: 429,
            reason: `Rate limited when fetching ${robotsUrl}`,
          } satisfies RobotsCheckOutcome;
        }

        // Per RFC 9309, 5xx makes robots rules unavailable; do not bypass or cache for 24h.
        if (response.status >= 500) {
          await response.body?.cancel().catch(() => undefined);
          throw {
            allowed: false,
            errorCode: 'ROBOTS_DISALLOWED',
            status: response.status,
            reason: `robots.txt unavailable (HTTP ${response.status}) at ${robotsUrl}`,
          } satisfies RobotsCheckOutcome;
        }

        // Per RFC 9309, 4xx (including 404/410) permits crawling.
        if (response.status >= 400 && response.status < 500) {
          await response.body?.cancel().catch(() => undefined);
          return {
            rules: [],
            fetchedAtMs: this.now(),
          };
        }

        const bodyText = await response.text();
        return {
          rules: parseRobotsTxt(bodyText, this.userAgent),
          fetchedAtMs: this.now(),
        };
      },
      signal
    );
  }

  public async checkUrl(url: URL, signal?: AbortSignal): Promise<RobotsCheckOutcome> {
    const rulesResult = await this.getRulesForOrigin(url, signal);
    if (!rulesResult.ok) {
      return rulesResult.failure;
    }

    const pathWithQuery = `${url.pathname}${url.search}`;
    const allowed = isPathAllowedByRules(pathWithQuery, rulesResult.rules);
    if (!allowed) {
      return {
        allowed: false,
        errorCode: 'ROBOTS_DISALLOWED',
        reason: `URL disallowed by robots.txt for ${this.userAgent}: ${url.toString()}`,
      };
    }

    return { allowed: true };
  }
}
