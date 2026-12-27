import type { Browser } from 'puppeteer';

export const BROWSER_CLOSE_TIMEOUT_MS = 5_000;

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
  allowNoSandboxFlag = false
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

/**
 * Closes a Puppeteer browser and falls back to `SIGKILL` on its process if
 * CDP `Browser.close` does not settle within `timeoutMs`.
 */
export async function closeBrowserWithFallback(
  browser: Pick<Browser, 'close' | 'process'> | null | undefined,
  timeoutMs = BROWSER_CLOSE_TIMEOUT_MS
): Promise<void> {
  if (!browser) return;

  const child =
    typeof browser.process === 'function' ? browser.process() : null;
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve()
        .then(() => browser.close())
        .catch(() => {}),
      new Promise<void>((resolve) => {
        timerId = setTimeout(() => {
          if (child && child.exitCode === null && child.signalCode === null) {
            if (process.platform !== 'win32' && child.pid && child.pid > 0) {
              try {
                process.kill(-child.pid, 'SIGKILL');
                resolve();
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
          resolve();
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}
