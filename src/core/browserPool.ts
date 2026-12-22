import type { Browser, BrowserContext, LaunchOptions, Page } from 'puppeteer';

const DEFAULT_MAX_CONCURRENT_RENDERS = 1;
const MIN_CONCURRENT_RENDERS = 1;
const MAX_CONCURRENT_RENDERS_CAP = 4;
const DEFAULT_MAX_QUEUED_RENDERS = 8;
const MAX_QUEUED_RENDERS_CAP = 32;
const DEFAULT_MAX_RENDERS_PER_BROWSER = 50;
const DEFAULT_IDLE_TTL_MS = 120_000;
const DEFAULT_TEARDOWN_TIMEOUT_MS = 5_000;

export function parsePuppeteerArgs(
  rawArgs = process.env.PUPPETEER_ARGS || ''
): string[] {
  return rawArgs
    .split(' ')
    .map((arg) => arg.trim())
    .filter((arg) => arg.length > 0);
}

export function parseClampedEnvInt(
  rawValue: string | undefined,
  min: number,
  max: number,
  fallback: number
): number {
  if (rawValue === undefined || rawValue.trim() === '') {
    return fallback;
  }
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Launches a headless Puppeteer browser using PUPPETEER_EXECUTABLE_PATH or
 * system Chrome fallback when the bundled binary is absent.
 */
export async function launchBrowser(
  puppeteerArgs: string[],
  onInfo?: (msg: string) => void
): Promise<Browser> {
  const { default: puppeteer } = await import('puppeteer');
  const launchOptions: LaunchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', ...puppeteerArgs],
  };

  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    launchOptions.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
  }

  try {
    return await puppeteer.launch(launchOptions);
  } catch (initialError) {
    if (launchOptions.executablePath) {
      throw initialError;
    }
    onInfo?.('🔍 Bundled Chrome not found, attempting system Chrome...');
    try {
      return await puppeteer.launch({ ...launchOptions, channel: 'chrome' });
    } catch {
      throw initialError;
    }
  }
}

export interface BrowserPageLease {
  readonly page: Page;
  release(poisoned?: boolean): Promise<void>;
}

export interface McpBrowserPoolOptions {
  readonly maxConcurrentRenders?: number;
  readonly maxQueuedRenders?: number;
  readonly maxRendersPerBrowser?: number;
  readonly idleTtlMs?: number;
  readonly teardownTimeoutMs?: number;
  readonly launcher?: (args: string[]) => Promise<Browser>;
}

interface PooledBrowserEntry {
  readonly browser: Browser;
  activeLeaseCount: number;
  totalRenders: number;
  draining: boolean;
  disconnected: boolean;
  idleTimer: NodeJS.Timeout | null;
}

interface QueueWaiter {
  settled: boolean;
  resolve: () => void;
  reject: (err: Error) => void;
  cleanup: () => void;
}

function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  const err = new Error(
    typeof signal?.reason === 'string' && signal.reason
      ? signal.reason
      : 'Render aborted.'
  );
  err.name = 'AbortError';
  return err;
}

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    throw createAbortError(signal);
  }
  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      reject(createAbortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Manages a warm headless Chromium Browser across MCP render requests while
 * isolating each conversion inside an ephemeral incognito BrowserContext,
 * bounding concurrency/queue depth, and forcibly terminating wedged browsers.
 */
export class McpBrowserPool {
  private readonly maxConcurrentRenders: number;
  private readonly maxQueuedRenders: number;
  private readonly maxRendersPerBrowser: number;
  private readonly idleTtlMs: number;
  private readonly teardownTimeoutMs: number;
  private readonly launcher: (args: string[]) => Promise<Browser>;

  private currentEntry: PooledBrowserEntry | null = null;
  private readonly allEntries = new Set<PooledBrowserEntry>();
  private launchPromise: Promise<PooledBrowserEntry> | null = null;
  private activeSlots = 0;
  private readonly waiters: QueueWaiter[] = [];
  private closed = false;
  private closePromise: Promise<void> | null = null;

  constructor(options: McpBrowserPoolOptions = {}) {
    this.maxConcurrentRenders = Math.min(
      MAX_CONCURRENT_RENDERS_CAP,
      Math.max(
        MIN_CONCURRENT_RENDERS,
        options.maxConcurrentRenders ??
          parseClampedEnvInt(
            process.env.MCP_MAX_CONCURRENT_RENDERS,
            MIN_CONCURRENT_RENDERS,
            MAX_CONCURRENT_RENDERS_CAP,
            DEFAULT_MAX_CONCURRENT_RENDERS
          )
      )
    );
    this.maxQueuedRenders = Math.min(
      MAX_QUEUED_RENDERS_CAP,
      Math.max(
        0,
        options.maxQueuedRenders ??
          parseClampedEnvInt(
            process.env.MCP_MAX_QUEUED_RENDERS,
            0,
            MAX_QUEUED_RENDERS_CAP,
            DEFAULT_MAX_QUEUED_RENDERS
          )
      )
    );
    this.maxRendersPerBrowser = Math.max(
      1,
      options.maxRendersPerBrowser ?? DEFAULT_MAX_RENDERS_PER_BROWSER
    );
    this.idleTtlMs = Math.max(0, options.idleTtlMs ?? DEFAULT_IDLE_TTL_MS);
    this.teardownTimeoutMs = Math.max(
      100,
      options.teardownTimeoutMs ?? DEFAULT_TEARDOWN_TIMEOUT_MS
    );
    this.launcher =
      options.launcher ?? ((args: string[]) => launchBrowser(args));
  }

  get activeBrowserCount(): number {
    return this.allEntries.size;
  }

  get activeLeaseCount(): number {
    return this.activeSlots;
  }

  private async acquireSlot(signal?: AbortSignal): Promise<void> {
    if (this.closed) {
      throw new Error('MCP browser pool has been closed.');
    }
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    if (this.activeSlots < this.maxConcurrentRenders) {
      this.activeSlots++;
      return;
    }

    if (this.waiters.length >= this.maxQueuedRenders) {
      throw new Error(
        `MCP render queue is full (${this.maxConcurrentRenders} active, ${this.maxQueuedRenders} queued). Retry shortly.`
      );
    }

    await new Promise<void>((resolve, reject) => {
      const waiter: QueueWaiter = {
        settled: false,
        resolve: () => {
          if (waiter.settled) return;
          waiter.settled = true;
          waiter.cleanup();
          resolve();
        },
        reject: (err: Error) => {
          if (waiter.settled) return;
          waiter.settled = true;
          waiter.cleanup();
          reject(err);
        },
        cleanup: () => {
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
          const idx = this.waiters.indexOf(waiter);
          if (idx !== -1) {
            this.waiters.splice(idx, 1);
          }
        },
      };

      const onAbort = () => {
        waiter.reject(createAbortError(signal));
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.waiters.push(waiter);
    });
  }

  private releaseSlot(): void {
    while (this.waiters.length > 0) {
      const next = this.waiters.shift()!;
      if (!next.settled) {
        // Transfer the active slot directly to avoid concurrent overshoot.
        next.resolve();
        return;
      }
    }
    this.activeSlots = Math.max(0, this.activeSlots - 1);
  }

  private async ensureBrowserEntry(
    signal?: AbortSignal
  ): Promise<PooledBrowserEntry> {
    if (this.closed) {
      throw new Error('MCP browser pool has been closed.');
    }

    const existing = this.currentEntry;
    if (existing && !existing.draining && !existing.disconnected) {
      return existing;
    }

    if (!this.launchPromise) {
      const puppeteerArgs = parsePuppeteerArgs();
      this.launchPromise = (async () => {
        const browser = await this.launcher(puppeteerArgs);
        const entry: PooledBrowserEntry = {
          browser,
          activeLeaseCount: 0,
          totalRenders: 0,
          draining: false,
          disconnected: false,
          idleTimer: null,
        };
        this.allEntries.add(entry);

        browser.on?.('disconnected', () => {
          entry.disconnected = true;
          entry.draining = true;
          if (entry.idleTimer) {
            clearTimeout(entry.idleTimer);
            entry.idleTimer = null;
          }
          if (this.currentEntry === entry) {
            this.currentEntry = null;
          }
          this.allEntries.delete(entry);
        });

        if (this.closed) {
          await this.disposeBrowserEntry(entry);
          throw new Error('MCP browser pool closed during browser launch.');
        }

        this.currentEntry = entry;
        this.scheduleIdleEviction(entry);
        return entry;
      })().finally(() => {
        this.launchPromise = null;
      });
    }

    return await raceWithAbort(this.launchPromise, signal);
  }

  private scheduleIdleEviction(entry: PooledBrowserEntry): void {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
    if (this.idleTtlMs <= 0 || entry.draining || entry.disconnected) {
      return;
    }
    entry.idleTimer = setTimeout(() => {
      entry.idleTimer = null;
      entry.draining = true;
      if (this.currentEntry === entry) {
        this.currentEntry = null;
      }
      if (entry.activeLeaseCount === 0) {
        void this.disposeBrowserEntry(entry);
      }
    }, this.idleTtlMs);
    entry.idleTimer.unref();
  }

  private async disposeBrowserEntry(entry: PooledBrowserEntry): Promise<void> {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
    entry.draining = true;
    if (this.currentEntry === entry) {
      this.currentEntry = null;
    }
    this.allEntries.delete(entry);

    if (entry.disconnected) {
      return;
    }

    try {
      await runWithTimeout(
        entry.browser.close(),
        this.teardownTimeoutMs,
        'Browser close'
      );
    } catch {
      try {
        entry.browser.process()?.kill('SIGKILL');
      } catch {
        // Ignore if process already exited
      }
    }
  }

  /**
   * Acquires an isolated incognito BrowserContext and Page from the warm pool.
   */
  async acquirePage(signal?: AbortSignal): Promise<BrowserPageLease> {
    await this.acquireSlot(signal);

    let entry: PooledBrowserEntry | null = null;
    let context: BrowserContext | null = null;
    let leaseRegistered = false;
    let leasedPage: Page;

    try {
      entry = await this.ensureBrowserEntry(signal);
      if (entry.idleTimer) {
        clearTimeout(entry.idleTimer);
        entry.idleTimer = null;
      }

      entry.activeLeaseCount++;
      entry.totalRenders++;
      leaseRegistered = true;

      if (entry.totalRenders >= this.maxRendersPerBrowser) {
        entry.draining = true;
        if (this.currentEntry === entry) {
          this.currentEntry = null;
        }
      }

      context = await raceWithAbort(
        (async () => {
          const created = await entry!.browser.createBrowserContext();
          if (signal?.aborted) {
            await runWithTimeout(
              created.close(),
              this.teardownTimeoutMs,
              'Aborted BrowserContext close'
            ).catch(() => {});
          }
          return created;
        })(),
        signal
      );
      leasedPage = await raceWithAbort(context.newPage(), signal);
    } catch (err) {
      if (context) {
        await runWithTimeout(
          context.close(),
          this.teardownTimeoutMs,
          'BrowserContext close'
        ).catch(() => {});
      }
      if (entry && leaseRegistered) {
        entry.activeLeaseCount = Math.max(0, entry.activeLeaseCount - 1);
        entry.draining = true;
        if (this.currentEntry === entry) {
          this.currentEntry = null;
        }
        if (entry.activeLeaseCount === 0) {
          await this.disposeBrowserEntry(entry);
        }
      }
      this.releaseSlot();
      throw err;
    }

    const leasedEntry = entry;
    const leasedContext = context;
    let released = false;

    return {
      page: leasedPage,
      release: async (poisoned = false): Promise<void> => {
        if (released) return;
        released = true;

        try {
          await runWithTimeout(
            leasedContext.close(),
            this.teardownTimeoutMs,
            'BrowserContext close'
          ).catch(() => {
            poisoned = true;
          });
        } finally {
          leasedEntry.activeLeaseCount = Math.max(
            0,
            leasedEntry.activeLeaseCount - 1
          );
          if (poisoned || leasedEntry.disconnected || this.closed) {
            leasedEntry.draining = true;
            if (this.currentEntry === leasedEntry) {
              this.currentEntry = null;
            }
          }
          if (
            (leasedEntry.draining || this.closed) &&
            leasedEntry.activeLeaseCount === 0
          ) {
            await this.disposeBrowserEntry(leasedEntry);
          } else if (
            !leasedEntry.draining &&
            leasedEntry.activeLeaseCount === 0
          ) {
            this.scheduleIdleEviction(leasedEntry);
          }
          this.releaseSlot();
        }
      },
    };
  }

  /**
   * Drains pending waiters and shuts down all pooled browser processes.
   */
  async close(): Promise<void> {
    if (this.closePromise) {
      return this.closePromise;
    }
    this.closed = true;

    this.closePromise = (async () => {
      while (this.waiters.length > 0) {
        const waiter = this.waiters.shift()!;
        waiter.reject(new Error('MCP browser pool closed.'));
      }

      if (this.launchPromise) {
        await this.launchPromise.catch(() => {});
      }

      const entries = Array.from(this.allEntries);
      await Promise.all(
        entries.map((entry) => this.disposeBrowserEntry(entry))
      );
    })();

    return this.closePromise;
  }
}
