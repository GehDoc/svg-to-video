import {
  execFile,
  type ChildProcess,
  type ExecFileException,
  type ExecFileOptionsWithStringEncoding,
} from 'node:child_process';

const MCP_MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export type ExecFileFn = (
  command: string,
  args: readonly string[],
  options: ExecFileOptionsWithStringEncoding,
  callback: (
    error: ExecFileException | null,
    stdout: string,
    stderr: string
  ) => void
) => ChildProcess;

export interface McpProcessRunnerOptions {
  timeoutMs: number;
  abortGraceMs: number;
  /** Optional test injection seam overriding `node:child_process.execFile`. */
  execFileFn?: ExecFileFn;
}

/**
 * Manages CLI subprocess execution, active task tracking, and bounded
 * `SIGTERM` -> `SIGKILL` graceful shutdown for the MCP server.
 */
export class McpProcessRunner {
  private readonly timeoutMs: number;
  private readonly abortGraceMs: number;
  private readonly execFileFn: ExecFileFn;
  private readonly controller = new AbortController();
  private readonly activeTasks = new Set<Promise<unknown>>();
  private shutdownPromise: Promise<void> | null = null;

  constructor(options: McpProcessRunnerOptions) {
    this.timeoutMs = options.timeoutMs;
    this.abortGraceMs = options.abortGraceMs;
    this.execFileFn = options.execFileFn ?? execFile;
  }

  get aborted(): boolean {
    return this.controller.signal.aborted;
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /**
   * Registers an async work unit so `shutdown()` waits for its `finally`
   * cleanup (such as temporary directory removal) before exiting.
   */
  async track<T>(fn: () => Promise<T>): Promise<T> {
    const taskPromise = fn();
    this.activeTasks.add(taskPromise);
    try {
      return await taskPromise;
    } finally {
      this.activeTasks.delete(taskPromise);
    }
  }

  /**
   * Executes a CLI subprocess via `execFile` (`killSignal: 'SIGTERM'`) wired to
   * this runner's `AbortSignal` (and optional per-request `requestSignal`)
   * with a `SIGKILL` grace fallback.
   */
  run(
    command: string,
    args: readonly string[],
    env: NodeJS.ProcessEnv = process.env,
    requestSignal?: AbortSignal
  ): Promise<{ stdout: string }> {
    const signal = requestSignal
      ? AbortSignal.any([this.controller.signal, requestSignal])
      : this.controller.signal;
    if (signal.aborted) {
      return Promise.reject(
        new Error(
          'Execution aborted: render cancelled or MCP server shutting down.'
        )
      );
    }

    return new Promise((resolve, reject) => {
      let abortGraceTimer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;

      const onAbort = () => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGTERM');
          } catch {
            // Ignore ESRCH
          }
          abortGraceTimer = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) {
              try {
                child.kill('SIGKILL');
              } catch {
                // Ignore ESRCH
              }
            }
          }, this.abortGraceMs);
        }
      };

      const child = this.execFileFn(
        command,
        args,
        {
          encoding: 'utf-8',
          cwd: process.cwd(),
          timeout: this.timeoutMs,
          killSignal: 'SIGTERM',
          maxBuffer: MCP_MAX_BUFFER_BYTES,
          env,
        },
        (error, stdout, stderr) => {
          settled = true;
          if (abortGraceTimer !== undefined) clearTimeout(abortGraceTimer);
          signal.removeEventListener('abort', onAbort);
          if (error) {
            Object.assign(error, { stdout, stderr });
            reject(error);
          } else {
            resolve({ stdout });
          }
        }
      );

      if (!settled) {
        if (signal.aborted) {
          onAbort();
        } else {
          signal.addEventListener('abort', onAbort, { once: true });
        }
      }
    });
  }

  /** Aborts any in-flight subprocesses (e.g. on transport close). */
  abort(): void {
    this.controller.abort();
  }

  /**
   * Aborts active subprocesses once and shares a single bounded `shutdownPromise`
   * across concurrent callers so all tracked tasks and flush callbacks settle
   * before exiting.
   */
  shutdown(onAfterAbort?: () => Promise<unknown>): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;

    this.controller.abort();
    const pending: Promise<unknown>[] = [...this.activeTasks];
    if (onAfterAbort) {
      pending.push(Promise.resolve().then(onAfterAbort));
    }

    this.shutdownPromise = (async () => {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled(pending),
          new Promise<void>((resolve) => {
            timerId = setTimeout(resolve, this.abortGraceMs + 1_000);
          }),
        ]);
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
      }
    })();

    return this.shutdownPromise;
  }

  /**
   * Attaches `SIGINT` (exit `130`) and `SIGTERM` (exit `0`) handlers that run
   * `shutdown(onAfterAbort)` once and ignore repeat signals until `detach()`.
   */
  installSignalHandlers(
    onAfterAbort: () => Promise<unknown>,
    exitFn?: (code: number) => void
  ): () => void {
    const exit = exitFn ?? ((code: number) => process.exit(code));
    let signalHandled = false;

    const onSignal = (code: number) => {
      if (signalHandled) return;
      signalHandled = true;
      void this.shutdown(onAfterAbort).finally(() => exit(code));
    };

    const onSigint = () => onSignal(130);
    const onSigterm = () => onSignal(0);

    process.on('SIGINT', onSigint);
    process.on('SIGTERM', onSigterm);

    return () => {
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
    };
  }
}
