import type { ChildProcess } from 'node:child_process';
import type { Browser, LaunchOptions } from 'puppeteer';

export type PuppeteerLaunchFn = (options: LaunchOptions) => Promise<Browser>;

export interface CliRenderDriverOptions {
  browserArgs: string[];
  protocolTimeoutMs: number;
  closeTimeoutMs: number;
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
 * Coordinates Puppeteer launch/close lifecycles, FFmpeg attachment, and
 * `SIGINT`/`SIGTERM`/`SIGHUP` cancellation unwinding for the CLI pipeline.
 */
export class CliRenderDriver {
  private readonly browserArgs: string[];
  private readonly protocolTimeoutMs: number;
  private readonly closeTimeoutMs: number;
  private readonly executablePath?: string;
  private readonly launchFn: PuppeteerLaunchFn;
  private readonly controller = new AbortController();
  private activeBrowser: Browser | null = null;
  private closePromise: Promise<void> | null = null;
  private activeFfmpeg: ChildProcess | null = null;

  constructor(options: CliRenderDriverOptions) {
    this.browserArgs = options.browserArgs;
    this.protocolTimeoutMs = options.protocolTimeoutMs;
    this.closeTimeoutMs = options.closeTimeoutMs;
    this.executablePath = options.executablePath;
    this.launchFn = options.launchFn ?? defaultPuppeteerLaunch;
  }

  get aborted(): boolean {
    return this.controller.signal.aborted;
  }

  /**
   * Launches headless Chromium with bounded `protocolTimeout`, disabled internal
   * Puppeteer signal handlers, `AbortSignal` support, and system Chrome fallback.
   */
  async launchBrowser(onSystemChromeFallback?: () => void): Promise<Browser> {
    if (this.aborted) {
      throw new Error('Conversion cancelled');
    }
    const launchOptions: LaunchOptions = {
      headless: true,
      args: this.browserArgs,
      protocolTimeout: this.protocolTimeoutMs,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      signal: this.controller.signal,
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
        this.aborted ||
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
    if (this.aborted) {
      await this.closeBrowser();
      throw new Error('Conversion cancelled');
    }
    return browser;
  }

  attachFfmpeg(ffmpegProcess: ChildProcess): void {
    this.activeFfmpeg = ffmpegProcess;
    if (
      this.aborted &&
      ffmpegProcess.exitCode === null &&
      ffmpegProcess.signalCode === null
    ) {
      try {
        ffmpegProcess.kill('SIGKILL');
      } catch {
        // Ignore ESRCH
      }
      throw new Error('Conversion cancelled');
    }
  }

  /**
   * Closes the active browser once, sharing a single bounded `SIGKILL` fallback
   * promise across cancellation and `finally` callers.
   */
  closeBrowser(): Promise<void> {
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

  /** Aborts in-flight browser launch, kills active FFmpeg, and closes Puppeteer. */
  abort(): void {
    if (this.aborted) return;
    this.controller.abort();
    if (
      this.activeFfmpeg &&
      this.activeFfmpeg.exitCode === null &&
      this.activeFfmpeg.signalCode === null
    ) {
      try {
        this.activeFfmpeg.kill('SIGKILL');
      } catch {
        // Ignore ESRCH
      }
    }
    void this.closeBrowser();
  }

  /**
   * Registers `SIGINT`/`SIGTERM`/`SIGHUP` listeners around `work`, calling
   * `onSignal` and `abort()` idempotently before unwinding cleanly in `finally`.
   */
  async runWithSignals<T>(
    onSignal: (signal: string) => void,
    work: () => Promise<T>
  ): Promise<T> {
    const handle = (signal: string) => {
      if (this.aborted) return;
      onSignal(signal);
      this.abort();
    };
    const onSigint = () => handle('SIGINT');
    const onSigterm = () => handle('SIGTERM');
    const onSighup = () => handle('SIGHUP');

    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
    process.once('SIGHUP', onSighup);
    try {
      return await work();
    } finally {
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
      process.removeListener('SIGHUP', onSighup);
    }
  }
}
