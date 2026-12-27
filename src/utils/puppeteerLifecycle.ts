import fs from 'node:fs';
import type { ChildProcess } from 'node:child_process';
import type { Browser } from 'puppeteer';
import { killProcessGroup, type KillProcessGroupDeps } from './processGroup.js';

export const PUPPETEER_PROTOCOL_TIMEOUT_MS = 30_000;
export const PUPPETEER_LAUNCH_TIMEOUT_MS = 30_000;
export const PUPPETEER_OP_TIMEOUT_MS = 30_000;
export const PUPPETEER_FRAME_TIMEOUT_MS = 30_000;
export const BROWSER_CLOSE_TIMEOUT_MS = 5_000;
export const FFMPEG_CLOSE_TIMEOUT_MS = 5_000;

const CONTAINER_CGROUP_RE =
  /(?:docker|kubepods|containerd|lxc|podman|crio|buildkit)/i;
const SANDBOX_ERROR_RE =
  /no usable sandbox|suid sandbox|unprivileged|userns|zygote|setuid|running as root without --no-sandbox/i;

export type SandboxDisableReason =
  | 'sandboxed'
  | 'explicit-flag'
  | 'puppeteer-args'
  | 'root'
  | 'container'
  | 'userns-disabled';

export interface SandboxDetectionDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  getuid?: (() => number) | undefined;
  fileExists?: (filePath: string) => boolean;
  readText?: (filePath: string) => string | null;
}

export interface ResolvePuppeteerSandboxOptions extends SandboxDetectionDeps {
  explicitArgs: string[];
  allowNoSandboxFlag?: boolean;
}

export interface PuppeteerSandboxResolution {
  args: string[];
  sandboxDisabled: boolean;
  reason: SandboxDisableReason;
}

function defaultReadText(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

/**
 * Checks whether a ChildProcess is still alive rather than relying on `proc.killed`,
 * which Node sets to `true` as soon as any signal (including non-fatal ones) is sent.
 */
export function isProcessAlive(
  proc: Pick<ChildProcess, 'exitCode' | 'signalCode'> | null | undefined
): boolean {
  return Boolean(proc && proc.exitCode === null && proc.signalCode === null);
}

/**
 * Tokenizes `PUPPETEER_ARGS` into non-empty CLI flags across whitespace boundaries.
 */
export function parsePuppeteerArgsEnv(rawValue?: string): string[] {
  if (!rawValue) return [];
  const trimmed = rawValue.trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/).filter((arg) => arg.length > 0);
}

/**
 * Races an async operation against a bounded timer and clears the timer on settlement.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(
      `Invalid timeout duration (${timeoutMs}ms): expected a finite positive number.`
    );
  }

  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`${errorMessage} (after ${timeoutMs}ms)`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Detects containerized Linux/CI runtimes (Docker, Podman, containerd, Kubernetes, LXC).
 */
export function isContainerEnvironment(
  deps: SandboxDetectionDeps = {}
): boolean {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const fileExists = deps.fileExists ?? fs.existsSync;
  const readText = deps.readText ?? defaultReadText;

  if (env.container && env.container.trim().length > 0) {
    return true;
  }

  if (
    env.KUBERNETES_SERVICE_HOST &&
    env.KUBERNETES_SERVICE_HOST.trim().length > 0
  ) {
    return true;
  }

  if (fileExists('/.dockerenv') || fileExists('/run/.containerenv')) {
    return true;
  }

  if (platform === 'linux') {
    for (const cgroupPath of ['/proc/1/cgroup', '/proc/self/cgroup']) {
      const content = readText(cgroupPath);
      if (content && CONTAINER_CGROUP_RE.test(content)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Detects Linux kernels where unprivileged user namespaces are explicitly disabled.
 */
export function isUnprivilegedUsernsDisabled(
  deps: SandboxDetectionDeps = {}
): boolean {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'linux') {
    return false;
  }

  const readText = deps.readText ?? defaultReadText;
  for (const sysctlPath of [
    '/proc/sys/kernel/unprivileged_userns_clone',
    '/proc/sys/user/max_user_namespaces',
  ]) {
    const raw = readText(sysctlPath);
    if (raw !== null && raw.trim() === '0') {
      return true;
    }
  }

  return false;
}

/**
 * Resolves Chromium launch arguments while keeping OS sandboxing enabled on normal
 * desktop hosts and enabling `--no-sandbox` only for explicit opt-in, root,
 * container, or restricted-userns environments.
 */
export function resolvePuppeteerSandboxArgs(
  options: ResolvePuppeteerSandboxOptions
): PuppeteerSandboxResolution {
  const { explicitArgs, allowNoSandboxFlag = false, ...deps } = options;
  const platform = deps.platform ?? process.platform;
  const getuid = 'getuid' in deps ? deps.getuid : process.getuid;

  const hasNoSandboxArg = explicitArgs.some(
    (arg) => arg === '--no-sandbox' || arg.startsWith('--no-sandbox=')
  );
  const hasDisableSetuidArg = explicitArgs.includes('--disable-setuid-sandbox');
  const isRoot =
    platform !== 'win32' && typeof getuid === 'function' && getuid() === 0;

  let reason: SandboxDisableReason = 'sandboxed';
  if (allowNoSandboxFlag) {
    reason = 'explicit-flag';
  } else if (hasNoSandboxArg) {
    reason = 'puppeteer-args';
  } else if (isRoot) {
    reason = 'root';
  } else if (isContainerEnvironment({ ...deps, platform })) {
    reason = 'container';
  } else if (isUnprivilegedUsernsDisabled({ ...deps, platform })) {
    reason = 'userns-disabled';
  }

  if (reason === 'sandboxed') {
    return {
      args: [...explicitArgs],
      sandboxDisabled: false,
      reason,
    };
  }

  const sandboxFlags: string[] = [];
  if (!hasNoSandboxArg) {
    sandboxFlags.push('--no-sandbox');
  }
  if (!hasDisableSetuidArg) {
    sandboxFlags.push('--disable-setuid-sandbox');
  }

  return {
    args: [...sandboxFlags, ...explicitArgs],
    sandboxDisabled: true,
    reason,
  };
}

/**
 * Returns `true` when an error message (or its cause chain) indicates a Chromium sandbox startup failure.
 */
export function isPuppeteerSandboxError(error: unknown): boolean {
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const msg =
      current instanceof Error
        ? current.message
        : typeof current === 'string'
          ? current
          : '';
    if (msg && SANDBOX_ERROR_RE.test(msg)) {
      return true;
    }
    current =
      current instanceof Error && 'cause' in current ? current.cause : null;
  }
  return false;
}

/**
 * Closes a Puppeteer browser within a bounded timeout and falls back to `SIGKILL`
 * on the underlying browser process if the CDP socket is wedged.
 */
export async function closeBrowserSafely(
  browser: Pick<Browser, 'close' | 'process'> | null | undefined,
  timeoutMs = BROWSER_CLOSE_TIMEOUT_MS,
  killDeps?: KillProcessGroupDeps
): Promise<void> {
  if (!browser) return;

  const child =
    typeof browser.process === 'function' ? browser.process() : null;
  const effectiveTimeoutMs =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : BROWSER_CLOSE_TIMEOUT_MS;

  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      browser.close().catch(() => {}),
      new Promise<void>((resolve) => {
        timerId = setTimeout(() => {
          if (isProcessAlive(child)) {
            killProcessGroup(child, 'SIGKILL', killDeps);
          }
          resolve();
        }, effectiveTimeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}
