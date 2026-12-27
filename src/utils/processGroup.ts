import child_process, { type ChildProcess } from 'node:child_process';

export const DEFAULT_MAX_BUFFER_BYTES = 10 * 1024 * 1024;
export const DEFAULT_PIPE_CLOSE_GRACE_MS = 1_000;
export const DEFAULT_GRACEFUL_KILL_TIMEOUT_MS = 1_500;
const WIN32_TASKKILL_TIMEOUT_MS = 5_000;

export interface ProcessGroupErrorOptions {
  stdout: string;
  stderr: string;
  code: number | null;
  signal: NodeJS.Signals | null;
  killed: boolean;
  timedOut?: boolean;
}

export class ProcessGroupError extends Error {
  public readonly stdout: string;
  public readonly stderr: string;
  public readonly code: number | null;
  public readonly signal: NodeJS.Signals | null;
  public readonly killed: boolean;
  public readonly timedOut: boolean;

  constructor(message: string, options: ProcessGroupErrorOptions) {
    super(message);
    this.name = 'ProcessGroupError';
    this.stdout = options.stdout;
    this.stderr = options.stderr;
    this.code = options.code;
    this.signal = options.signal;
    this.killed = options.killed;
    this.timedOut = Boolean(options.timedOut);
  }
}

export interface KillProcessGroupDeps {
  platform?: NodeJS.Platform;
  killProcess?: (pid: number, signal?: NodeJS.Signals | number) => void;
  execFileSync?: typeof child_process.execFileSync;
}

/**
 * Terminates a child process and its entire process group (`-child.pid` on POSIX,
 * `taskkill /PID ... /T /F` on Windows), guarding missing/non-integer/non-positive PIDs and `ESRCH`.
 */
export function killProcessGroup(
  child: Pick<ChildProcess, 'pid' | 'kill'> | null | undefined,
  signal: NodeJS.Signals = 'SIGKILL',
  deps: KillProcessGroupDeps = {}
): void {
  if (!child || !Number.isInteger(child.pid) || (child.pid as number) <= 0) {
    return;
  }

  const pid = child.pid as number;
  const platform = deps.platform ?? process.platform;
  const killFn = deps.killProcess ?? process.kill.bind(process);
  const execFileSyncFn = deps.execFileSync ?? child_process.execFileSync;

  if (platform === 'win32') {
    try {
      execFileSyncFn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: WIN32_TASKKILL_TIMEOUT_MS,
      });
      return;
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore ESRCH / already-exited errors
      }
      return;
    }
  }

  try {
    killFn(-pid, signal);
  } catch (err) {
    if ((err as NodeJS.ErrnoException | undefined)?.code === 'ESRCH') {
      return;
    }
    try {
      child.kill(signal);
    } catch {
      // Ignore ESRCH / already-exited errors
    }
  }
}

export interface SpawnProcessGroupOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  maxBufferBytes?: number;
  pipeCloseGraceMs?: number;
  gracefulKillTimeoutMs?: number;
  onSpawn?: (child: ChildProcess, terminate: () => void) => void;
  onExit?: (child: ChildProcess) => void;
}

export interface SpawnProcessGroupResult {
  stdout: string;
  stderr: string;
}

/**
 * Spawns a CLI subprocess inside an isolated process group (`detached: true` on POSIX),
 * enforcing bounded stdout/stderr buffering, a wall-clock timeout that sends `SIGTERM`
 * (allowing the child to close detached Chromium instances and temp profiles) before
 * escalating to `SIGKILL` on the process group, and a post-exit pipe-close grace timer.
 */
export function spawnProcessGroup(
  command: string,
  args: string[],
  options: SpawnProcessGroupOptions
): Promise<SpawnProcessGroupResult> {
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    return Promise.reject(
      new RangeError(
        `Invalid timeoutMs (${options.timeoutMs}): expected a finite positive number.`
      )
    );
  }

  const maxBufferBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
  const pipeCloseGraceMs =
    options.pipeCloseGraceMs ?? DEFAULT_PIPE_CLOSE_GRACE_MS;
  const gracefulKillTimeoutMs =
    options.gracefulKillTimeoutMs ?? DEFAULT_GRACEFUL_KILL_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    const child = child_process.spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    let timedOut = false;
    let bufferExceeded = false;
    let wasTerminated = false;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let escalateTimer: ReturnType<typeof setTimeout> | undefined;
    let pipeGraceTimer: ReturnType<typeof setTimeout> | undefined;

    const clearTimers = () => {
      if (timeoutTimer !== undefined) {
        clearTimeout(timeoutTimer);
        timeoutTimer = undefined;
      }
      if (escalateTimer !== undefined) {
        clearTimeout(escalateTimer);
        escalateTimer = undefined;
      }
      if (pipeGraceTimer !== undefined) {
        clearTimeout(pipeGraceTimer);
        pipeGraceTimer = undefined;
      }
    };

    const armPipeCloseGrace = (
      code: number | null,
      signal: NodeJS.Signals | null
    ) => {
      if (settled || pipeGraceTimer !== undefined) return;
      pipeGraceTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        settle(code, signal);
      }, pipeCloseGraceMs);
    };

    const terminate = (immediate = false) => {
      if (settled) return;
      wasTerminated = true;

      if (child.exitCode !== null || child.signalCode !== null) {
        armPipeCloseGrace(child.exitCode, child.signalCode);
        return;
      }

      if (
        immediate ||
        process.platform === 'win32' ||
        gracefulKillTimeoutMs <= 0
      ) {
        killProcessGroup(child, 'SIGKILL');
        return;
      }

      if (escalateTimer === undefined) {
        killProcessGroup(child, 'SIGTERM');
        escalateTimer = setTimeout(() => {
          escalateTimer = undefined;
          if (
            !settled &&
            child.exitCode === null &&
            child.signalCode === null
          ) {
            killProcessGroup(child, 'SIGKILL');
          }
        }, gracefulKillTimeoutMs);
      }
    };

    options.onSpawn?.(child, () => terminate(false));

    const settle = (
      code: number | null,
      signal: NodeJS.Signals | null,
      spawnError?: Error
    ) => {
      if (settled) return;
      settled = true;
      clearTimers();
      options.onExit?.(child);

      const stdout = Buffer.concat(stdoutChunks).toString('utf-8');
      const stderr = Buffer.concat(stderrChunks).toString('utf-8');

      if (spawnError) {
        reject(
          new ProcessGroupError(spawnError.message, {
            stdout,
            stderr,
            code,
            signal,
            killed: wasTerminated,
          })
        );
        return;
      }

      if (timedOut) {
        reject(
          new ProcessGroupError(
            `Subprocess timed out after ${options.timeoutMs}ms`,
            {
              stdout,
              stderr,
              code,
              signal,
              killed: true,
              timedOut: true,
            }
          )
        );
        return;
      }

      if (bufferExceeded) {
        reject(
          new ProcessGroupError(
            `Subprocess output exceeded maxBuffer (${maxBufferBytes} bytes)`,
            {
              stdout,
              stderr,
              code,
              signal,
              killed: true,
            }
          )
        );
        return;
      }

      if (code !== 0 || signal !== null) {
        const reason = code !== null ? `exit code ${code}` : `signal ${signal}`;
        reject(
          new ProcessGroupError(`Subprocess failed with ${reason}`, {
            stdout,
            stderr,
            code,
            signal,
            killed: wasTerminated || signal !== null,
          })
        );
        return;
      }

      resolve({ stdout, stderr });
    };

    const appendChunk = (target: Buffer[], chunk: Buffer | string) => {
      if (settled || bufferExceeded) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (totalBytes + buf.length > maxBufferBytes) {
        bufferExceeded = true;
        terminate(true);
        return;
      }
      totalBytes += buf.length;
      target.push(buf);
    };

    child.stdout?.on('data', (chunk: Buffer | string) => {
      appendChunk(stdoutChunks, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      appendChunk(stderrChunks, chunk);
    });

    timeoutTimer = setTimeout(() => {
      timedOut = true;
      terminate(false);
    }, options.timeoutMs);

    child.on('error', (err) => {
      settle(child.exitCode, child.signalCode, err);
    });

    child.on('exit', (code, signal) => {
      if (escalateTimer !== undefined) {
        clearTimeout(escalateTimer);
        escalateTimer = undefined;
      }
      if (wasTerminated || signal !== null) {
        armPipeCloseGrace(code, signal);
      }
    });

    child.on('close', (code, signal) => {
      settle(code, signal);
    });
  });
}
