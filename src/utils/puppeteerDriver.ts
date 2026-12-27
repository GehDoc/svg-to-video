import type { ChildProcess } from 'node:child_process';
import type { Browser, LaunchOptions } from 'puppeteer';

export type PuppeteerLaunchFn = (options: LaunchOptions) => Promise<Browser>;

export interface PuppeteerDriverOptions {
  browserArgs: string[];
  protocolTimeoutMs: number;
  closeTimeoutMs: number;
  signal: AbortSignal;
  executablePath?: string;
  /** Optional test injection seam overriding `puppeteer.launch`. */
  launchFn?: PuppeteerLaunchFn;
}

export function parsePuppeteerArgs(rawValue?: string): string[] {
  return (rawValue ?? '').trim().split(/\s+/).filter(Boolean);
}

/**
 * Keeps Chromium's OS sandbox enabled by default and prepends `--no-sandbox` /
 * `--disable-setuid-sandbox` only when explicitly requested via `--no-sandbox`
 * or `PUPPETEER_ARGS`.
 */
export function resolveSandboxArgs(
  explicitArgs: string[],
  allowNoSandboxFlag: boolean
): { args: string[]; sandboxDisabled: boolean } {
  const hasNoSandbox = explicitArgs.some(
    (arg) => arg === '--no-sandbox' || arg.startsWith('--no-sandbox=')
  );

  if (!allowNoSandboxFlag && !hasNoSandbox) {
    return { args: [...explicitArgs], sandboxDisabled: false };
  }

  const prefix: string[] = [];
  if (!hasNoSandbox) prefix.push('--no-sandbox');
  if (!explicitArgs.includes('--disable-setuid-sandbox')) {
    prefix.push('--disable-setuid-sandbox');
  }

  return { args: [...prefix, ...explicitArgs], sandboxDisabled: true };
}

function killBrowserProcess(child: ChildProcess | null): void {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== 'win32' && child.pid && child.pid > 0) {
    try {
      process.kill(-child.pid, 'SIGKILL');
      return;
    } catch {
      // Fall back to direct child.kill below
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Ignore ESRCH
  }
}

async function defaultPuppeteerLaunch(
  options: LaunchOptions
): Promise<Browser> {
  const { default: puppeteer } = await import('puppeteer');
  return puppeteer.launch(options);
}

/**
 * Manages headless Puppeteer launch, sandbox arguments, system Chrome fallback,
 * `AbortSignal`-driven teardown, and bounded `SIGKILL` close fallback.
 */
export class PuppeteerDriver {
  private readonly browserArgs: string[];
  private readonly protocolTimeoutMs: number;
  private readonly closeTimeoutMs: number;
  private readonly signal: AbortSignal;
  private readonly executablePath?: string;
  private readonly launchFn: PuppeteerLaunchFn;
  private activeBrowser: Browser | null = null;
  private closePromise: Promise<void> | null = null;
  private abortListener: (() => void) | null = null;

  constructor(options: PuppeteerDriverOptions) {
    this.browserArgs = options.browserArgs;
    this.protocolTimeoutMs = options.protocolTimeoutMs;
    this.closeTimeoutMs = options.closeTimeoutMs;
    this.signal = options.signal;
    this.executablePath = options.executablePath;
    this.launchFn = options.launchFn ?? defaultPuppeteerLaunch;
  }

  /**
   * Launches headless Chromium with bounded `protocolTimeout`, disabled internal
   * Puppeteer signal handlers, `AbortSignal` support, and system Chrome fallback.
   */
  async launch(onSystemChromeFallback?: () => void): Promise<Browser> {
    if (this.signal.aborted) {
      throw new Error('Conversion cancelled');
    }

    const launchOptions: LaunchOptions = {
      headless: true,
      args: this.browserArgs,
      protocolTimeout: this.protocolTimeoutMs,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      signal: this.signal,
    };

    if (this.executablePath) {
      launchOptions.executablePath = this.executablePath;
    }

    let browser: Browser;
    try {
      browser = await this.launchFn(launchOptions);
    } catch (initialError) {
      if (
        launchOptions.executablePath ||
        this.signal.aborted ||
        (initialError instanceof Error && initialError.name === 'TimeoutError')
      ) {
        throw initialError;
      }
      onSystemChromeFallback?.();
      try {
        browser = await this.launchFn({ ...launchOptions, channel: 'chrome' });
      } catch {
        throw initialError;
      }
    }

    this.activeBrowser = browser;
    if (this.signal.aborted) {
      await this.close();
      throw new Error('Conversion cancelled');
    }

    this.abortListener = () => {
      void this.close();
    };
    this.signal.addEventListener('abort', this.abortListener, { once: true });
    return browser;
  }

  /**
   * Closes the active browser once, sharing a single bounded `SIGKILL` fallback
   * promise across `AbortSignal` cancellation and `finally` callers.
   */
  close(): Promise<void> {
    if (this.abortListener) {
      this.signal.removeEventListener('abort', this.abortListener);
      this.abortListener = null;
    }

    const browser = this.activeBrowser;
    if (!browser) return Promise.resolve();
    if (this.closePromise) return this.closePromise;

    const child =
      typeof browser.process === 'function' ? browser.process() : null;
    this.closePromise = (async () => {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve()
            .then(() => browser.close())
            .catch(() => {}),
          new Promise<void>((resolve) => {
            timerId = setTimeout(() => {
              killBrowserProcess(child);
              resolve();
            }, this.closeTimeoutMs);
          }),
        ]);
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
      }
    })();

    return this.closePromise;
  }
}
