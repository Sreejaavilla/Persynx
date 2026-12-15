export const DEFAULT_DOMAIN_DELAY_MS = 1_500;
export const DEFAULT_DOMAIN_MAX_CONCURRENCY = 1;

export interface DomainRateLimiterOptions {
  minDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error
        ? signal.reason
        : new DOMException('The operation was aborted.', 'AbortError');
    }
    return;
  }

  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('The operation was aborted.', 'AbortError');
  }

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        signal?.reason instanceof Error
          ? signal.reason
          : new DOMException('The operation was aborted.', 'AbortError')
      );
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Enforces max 1 concurrent request per domain and a minimum delay between
 * consecutive requests to the same domain.
 */
export class DomainRateLimiter {
  private readonly minDelayMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly domainQueues = new Map<string, Promise<void>>();
  private readonly lastCompletedAt = new Map<string, number>();

  constructor(options: DomainRateLimiterOptions = {}) {
    this.minDelayMs = options.minDelayMs ?? DEFAULT_DOMAIN_DELAY_MS;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? sleepWithSignal;
  }

  public async schedule<T>(
    domain: string,
    task: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const key = domain.trim().toLowerCase();
    const previous = this.domainQueues.get(key) ?? Promise.resolve();

    let releaseTurn!: () => void;
    const currentTurn = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const nextQueue = previous.catch(() => undefined).then(() => currentTurn);
    this.domainQueues.set(key, nextQueue);

    await previous.catch(() => undefined);

    try {
      if (signal?.aborted) {
        throw signal.reason instanceof Error
          ? signal.reason
          : new DOMException('The operation was aborted.', 'AbortError');
      }

      const lastAt = this.lastCompletedAt.get(key);
      if (lastAt !== undefined && this.minDelayMs > 0) {
        const elapsed = this.now() - lastAt;
        const remaining = this.minDelayMs - elapsed;
        if (remaining > 0) {
          await this.sleep(remaining, signal);
        }
      }

      let taskStarted = false;
      try {
        taskStarted = true;
        return await task();
      } finally {
        if (taskStarted) {
          this.lastCompletedAt.set(key, this.now());
        }
      }
    } finally {
      releaseTurn();
      if (this.domainQueues.get(key) === nextQueue) {
        this.domainQueues.delete(key);
      }
    }
  }
}
