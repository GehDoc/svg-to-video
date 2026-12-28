import { MAX_MCP_QUEUE_TIMEOUT_MS } from './mcpConfig.js';

export type RenderConcurrencyErrorReason = 'busy' | 'timeout';

/**
 * Error raised when a queued or incoming render is rejected due to
 * concurrency saturation (`busy`) or exceeding its queue wait budget (`timeout`).
 */
export class RenderConcurrencyError extends Error {
  readonly reason: RenderConcurrencyErrorReason;

  constructor(reason: RenderConcurrencyErrorReason, message: string) {
    super(message);
    this.name = 'RenderConcurrencyError';
    this.reason = reason;
  }
}

export interface RenderSemaphoreOptions {
  maxConcurrency: number;
  maxQueueSize: number;
  queueTimeoutMs: number;
}

interface QueuedWaiter {
  settled: boolean;
  signal: AbortSignal | undefined;
  timer: ReturnType<typeof setTimeout>;
  onAbort: () => void;
  resolve: (release: () => void) => void;
  reject: (err: Error) => void;
}

/**
 * Bounded FIFO semaphore with queue capacity limits, wait timeouts, and
 * `AbortSignal` cleanup for controlling concurrent MCP render subprocesses.
 */
export class RenderSemaphore {
  private readonly maxConcurrency: number;
  private readonly maxQueueSize: number;
  private readonly queueTimeoutMs: number;
  private readonly waiters: QueuedWaiter[] = [];
  private _activeCount = 0;

  constructor(options: RenderSemaphoreOptions) {
    const { maxConcurrency, maxQueueSize, queueTimeoutMs } = options;
    if (!Number.isSafeInteger(maxConcurrency) || maxConcurrency < 1) {
      throw new Error(
        'RenderSemaphore maxConcurrency must be a positive safe integer.'
      );
    }
    if (!Number.isSafeInteger(maxQueueSize) || maxQueueSize < 0) {
      throw new Error(
        'RenderSemaphore maxQueueSize must be a non-negative safe integer.'
      );
    }
    if (
      !Number.isSafeInteger(queueTimeoutMs) ||
      queueTimeoutMs < 1 ||
      queueTimeoutMs > MAX_MCP_QUEUE_TIMEOUT_MS
    ) {
      throw new Error(
        `RenderSemaphore queueTimeoutMs must be a positive safe integer <= ${MAX_MCP_QUEUE_TIMEOUT_MS}.`
      );
    }
    this.maxConcurrency = maxConcurrency;
    this.maxQueueSize = maxQueueSize;
    this.queueTimeoutMs = queueTimeoutMs;
  }

  get activeCount(): number {
    return this._activeCount;
  }

  get queuedCount(): number {
    return this.waiters.length;
  }

  /**
   * Acquires a concurrency slot (queuing FIFO up to `maxQueueSize` and
   * `queueTimeoutMs`), runs `fn`, and guarantees slot release in `finally`.
   */
  async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const release = await this.acquire(signal);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      return Promise.reject(
        new Error(
          'Execution aborted: render cancelled or MCP server shutting down.'
        )
      );
    }

    if (this._activeCount < this.maxConcurrency) {
      this._activeCount++;
      return Promise.resolve(this.createReleaseFn());
    }

    if (this.waiters.length >= this.maxQueueSize) {
      return Promise.reject(
        new RenderConcurrencyError(
          'busy',
          `Server busy: maximum concurrent render capacity (${this.maxConcurrency}) and queue (${this.maxQueueSize}) reached. Please retry shortly.`
        )
      );
    }

    return new Promise<() => void>((resolve, reject) => {
      const cleanupWaiter = (waiter: QueuedWaiter) => {
        clearTimeout(waiter.timer);
        waiter.signal?.removeEventListener('abort', waiter.onAbort);
        const idx = this.waiters.indexOf(waiter);
        if (idx !== -1) {
          this.waiters.splice(idx, 1);
        }
      };

      const waiter: QueuedWaiter = {
        settled: false,
        signal,
        timer: undefined as unknown as ReturnType<typeof setTimeout>,
        onAbort: () => {
          if (waiter.settled) return;
          waiter.settled = true;
          cleanupWaiter(waiter);
          reject(
            new Error(
              'Execution aborted: render cancelled or MCP server shutting down.'
            )
          );
        },
        resolve,
        reject,
      };

      waiter.timer = setTimeout(() => {
        if (waiter.settled) return;
        waiter.settled = true;
        cleanupWaiter(waiter);
        reject(
          new RenderConcurrencyError(
            'timeout',
            `Server busy: timed out after ${this.queueTimeoutMs}ms waiting for an available render slot.`
          )
        );
      }, this.queueTimeoutMs);

      signal?.addEventListener('abort', waiter.onAbort, { once: true });
      this.waiters.push(waiter);
    });
  }

  private createReleaseFn(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.releaseOne();
    };
  }

  private releaseOne(): void {
    while (this.waiters.length > 0) {
      const next = this.waiters.shift()!;
      if (next.settled) continue;

      next.settled = true;
      clearTimeout(next.timer);
      next.signal?.removeEventListener('abort', next.onAbort);

      if (next.signal?.aborted) {
        next.reject(
          new Error(
            'Execution aborted: render cancelled or MCP server shutting down.'
          )
        );
        continue;
      }

      next.resolve(this.createReleaseFn());
      return;
    }

    if (this._activeCount > 0) {
      this._activeCount--;
    }
  }
}
