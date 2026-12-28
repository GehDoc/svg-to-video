import { describe, test } from 'node:test';
import assert from 'node:assert';
import type { ChildProcess, ExecFileException } from 'node:child_process';
import { McpProcessRunner, type ExecFileFn } from './mcpProcessRunner.js';

describe('McpProcessRunner', () => {
  test('run() returns stdout on success, attaches output on error, and rejects without spawning when aborted', async () => {
    let spawnCount = 0;
    const mockExecFile: ExecFileFn = (
      _command,
      args,
      options,
      callback
    ): ChildProcess => {
      spawnCount++;
      assert.strictEqual(options.killSignal, 'SIGTERM');
      assert.strictEqual(options.timeout, 5_000);
      if (args.includes('fail')) {
        callback(new Error('boom') as ExecFileException, 'out-msg', 'err-msg');
      } else {
        callback(null, '{"success":true}', '');
      }
      return {
        exitCode: 0,
        signalCode: null,
        kill: () => true,
      } as ChildProcess;
    };

    const runner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 50,
      execFileFn: mockExecFile,
    });

    const ok = await runner.run('node', ['ok']);
    assert.strictEqual(ok.stdout, '{"success":true}');

    await assert.rejects(
      runner.run('node', ['fail']),
      (err: Error & { stdout?: string; stderr?: string }) =>
        err.message === 'boom' &&
        err.stdout === 'out-msg' &&
        err.stderr === 'err-msg'
    );

    runner.abort();
    assert.strictEqual(runner.aborted, true);
    const countBeforeAbortedRun = spawnCount;
    await assert.rejects(runner.run('node', ['ok']), /shutting down/i);
    assert.strictEqual(spawnCount, countBeforeAbortedRun);
  });

  test('per-call requestSignal aborts an active or pre-cancelled child without aborting runner', async () => {
    const signals: Array<NodeJS.Signals | number | undefined> = [];
    let finishChild: (() => void) | undefined;

    const mockExecFile: ExecFileFn = (
      _command,
      _args,
      _options,
      callback
    ): ChildProcess => {
      const child = {
        exitCode: null as number | null,
        signalCode: null as NodeJS.Signals | null,
        kill(signal?: NodeJS.Signals | number) {
          signals.push(signal);
          return true;
        },
      };
      finishChild = () => {
        child.signalCode = 'SIGTERM';
        callback(new Error('cancelled') as ExecFileException, '', '');
      };
      return child as unknown as ChildProcess;
    };

    const runner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 50,
      execFileFn: mockExecFile,
    });

    const reqController = new AbortController();
    const runPromise = runner.run(
      'node',
      ['work'],
      process.env,
      reqController.signal
    );
    reqController.abort();
    assert.deepStrictEqual(signals, ['SIGTERM']);
    assert.strictEqual(runner.aborted, false);
    finishChild?.();
    await assert.rejects(runPromise, /cancelled/);

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      runner.run('node', ['work'], process.env, preAborted.signal),
      /shutting down/i
    );
  });

  test('abort() sends SIGTERM and escalates to SIGKILL after abortGraceMs if child stays alive', async () => {
    const signals: Array<NodeJS.Signals | number | undefined> = [];
    let finishChild: (() => void) | undefined;

    const mockExecFile: ExecFileFn = (
      _command,
      _args,
      _options,
      callback
    ): ChildProcess => {
      const child = {
        exitCode: null as number | null,
        signalCode: null as NodeJS.Signals | null,
        kill(signal?: NodeJS.Signals | number) {
          signals.push(signal);
          return true;
        },
      };
      finishChild = () => {
        child.signalCode = 'SIGKILL';
        callback(new Error('killed') as ExecFileException, '', '');
      };
      return child as unknown as ChildProcess;
    };

    const runner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 25,
      execFileFn: mockExecFile,
    });

    const runPromise = runner.run('node', ['hang']);
    runner.abort();
    assert.deepStrictEqual(signals, ['SIGTERM']);

    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepStrictEqual(signals, ['SIGTERM', 'SIGKILL']);

    finishChild?.();
    await assert.rejects(runPromise, /killed/);
  });

  test('shutdown() shares one in-flight promise so concurrent callers wait for active tracked tasks and flush callback before resolving', async () => {
    let cleanupFinished = false;
    let secondResolvedEarly = false;
    let flushCount = 0;

    const runner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 500,
    });
    const trackedPromise = runner.track(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      cleanupFinished = true;
      return 'done';
    });

    const firstShutdown = runner.shutdown(async () => {
      flushCount++;
    });
    const secondShutdown = runner
      .shutdown(async () => {
        flushCount++;
      })
      .then(() => {
        if (!cleanupFinished) secondResolvedEarly = true;
      });

    await Promise.all([firstShutdown, secondShutdown]);

    assert.strictEqual(cleanupFinished, true);
    assert.strictEqual(secondResolvedEarly, false);
    assert.strictEqual(flushCount, 1);
    assert.strictEqual(await trackedPromise, 'done');
  });

  test('installSignalHandlers ignores duplicate/cross signals while shutting down, handles SIGTERM -> 0, and detaches cleanly', async () => {
    const beforeSigint = process.listenerCount('SIGINT');
    const beforeSigterm = process.listenerCount('SIGTERM');

    let flushCount = 0;
    const exitCodes: number[] = [];
    let resolveExit!: () => void;
    const exited = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });

    const sigintRunner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 100,
    });
    const detachSigint = sigintRunner.installSignalHandlers(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        flushCount++;
      },
      (code) => {
        exitCodes.push(code);
        resolveExit();
      }
    );

    try {
      process.emit('SIGINT');
      process.emit('SIGINT');
      process.emit('SIGTERM');
      await exited;

      assert.strictEqual(sigintRunner.aborted, true);
      assert.strictEqual(flushCount, 1);
      assert.deepStrictEqual(exitCodes, [130]);
    } finally {
      detachSigint();
    }

    assert.strictEqual(process.listenerCount('SIGINT'), beforeSigint);
    assert.strictEqual(process.listenerCount('SIGTERM'), beforeSigterm);

    const sigtermExitCodes: number[] = [];
    let resolveSigtermExit!: () => void;
    const sigtermExited = new Promise<void>((resolve) => {
      resolveSigtermExit = resolve;
    });
    const sigtermRunner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 100,
    });
    const detachSigterm = sigtermRunner.installSignalHandlers(
      async () => {},
      (code) => {
        sigtermExitCodes.push(code);
        resolveSigtermExit();
      }
    );
    try {
      assert.strictEqual(process.listenerCount('SIGINT'), beforeSigint + 1);
      assert.strictEqual(process.listenerCount('SIGTERM'), beforeSigterm + 1);
      process.emit('SIGTERM');
      await sigtermExited;
      assert.deepStrictEqual(sigtermExitCodes, [0]);
    } finally {
      detachSigterm();
    }

    assert.strictEqual(process.listenerCount('SIGINT'), beforeSigint);
    assert.strictEqual(process.listenerCount('SIGTERM'), beforeSigterm);

    const unusedRunner = new McpProcessRunner({
      timeoutMs: 5_000,
      abortGraceMs: 100,
    });
    const detachUnused = unusedRunner.installSignalHandlers(async () => {});
    detachUnused();
    assert.strictEqual(process.listenerCount('SIGINT'), beforeSigint);
    assert.strictEqual(process.listenerCount('SIGTERM'), beforeSigterm);
  });
});
