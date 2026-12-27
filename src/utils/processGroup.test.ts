import { describe, test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import {
  killProcessGroup,
  ProcessGroupError,
  spawnProcessGroup,
} from './processGroup.js';

function isPidRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (err) {
    return (err as NodeJS.ErrnoException | undefined)?.code !== 'ESRCH';
  }
  // In container/sandbox PID namespaces where PID 1 does not immediately reap
  // reparented processes, a terminated grandchild briefly/permanently enters Z (zombie).
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf-8');
    if (/^State:\s*Z\b/m.test(status)) {
      return false;
    }
  } catch {
    // Non-Linux or /proc entry already reaped
  }
  return true;
}

describe('processGroup', () => {
  test('spawnProcessGroup captures stdout and stderr on clean exit', async () => {
    const res = await spawnProcessGroup(
      process.execPath,
      ['-e', 'process.stdout.write("hello"); process.stderr.write("warn");'],
      { timeoutMs: 5000 }
    );

    assert.strictEqual(res.stdout, 'hello');
    assert.strictEqual(res.stderr, 'warn');
  });

  test('spawnProcessGroup rejects with ProcessGroupError preserving stdout/stderr on non-zero exit', async () => {
    await assert.rejects(
      spawnProcessGroup(
        process.execPath,
        [
          '-e',
          'process.stdout.write(JSON.stringify({error:"boom",details:"bad"})); process.stderr.write("trace"); process.exit(1);',
        ],
        { timeoutMs: 5000 }
      ),
      (err: unknown) => {
        assert.ok(err instanceof ProcessGroupError);
        assert.strictEqual(err.code, 1);
        assert.match(err.stdout, /"error":"boom"/);
        assert.strictEqual(err.stderr, 'trace');
        return true;
      }
    );
  });

  test('spawnProcessGroup terminates entire POSIX process group including grandchild on timeout', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-test-'));
    const pidFile = path.join(tmpDir, 'grandchild.pid');

    try {
      const script = `
        const fs = require('node:fs');
        const { spawn } = require('node:child_process');
        const grand = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
        fs.writeFileSync(${JSON.stringify(pidFile)}, String(grand.pid));
        process.stdout.write('READY\\n');
        setInterval(() => {}, 1000);
      `;

      let terminateFn: (() => void) | null = null;
      const promise = spawnProcessGroup(process.execPath, ['-e', script], {
        timeoutMs: 10_000,
        gracefulKillTimeoutMs: 100,
        pipeCloseGraceMs: 200,
        onSpawn: (child, terminate) => {
          terminateFn = terminate;
          child.stdout?.on('data', (chunk: Buffer | string) => {
            if (String(chunk).includes('READY')) {
              terminate();
            }
          });
        },
      });

      assert.ok(terminateFn !== null);
      await assert.rejects(promise, (err: unknown) => {
        assert.ok(err instanceof ProcessGroupError);
        assert.strictEqual(err.killed, true);
        return true;
      });

      assert.ok(fs.existsSync(pidFile), 'Expected grandchild pidFile to exist');
      const grandchildPid = Number(fs.readFileSync(pidFile, 'utf-8').trim());
      assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0);
      await new Promise((r) => setTimeout(r, 50));
      assert.strictEqual(
        isPidRunning(grandchildPid),
        false,
        `Grandchild PID ${grandchildPid} should have been terminated with process group`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('spawnProcessGroup sends SIGTERM first so detached descendants can be cleaned up before SIGKILL escalation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-grace-'));
    const detachedPidFile = path.join(tmpDir, 'detached.pid');

    try {
      const script = `
        const fs = require('node:fs');
        const { spawn } = require('node:child_process');
        const detachedChild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], {
          stdio: 'ignore',
          detached: true,
        });
        fs.writeFileSync(${JSON.stringify(detachedPidFile)}, String(detachedChild.pid));
        process.on('SIGTERM', () => {
          try { process.kill(-detachedChild.pid, 'SIGKILL'); } catch {}
          process.exit(130);
        });
        process.stdout.write('READY\\n');
        setInterval(() => {}, 1000);
      `;

      await assert.rejects(
        spawnProcessGroup(process.execPath, ['-e', script], {
          timeoutMs: 300,
          gracefulKillTimeoutMs: 1_000,
          pipeCloseGraceMs: 200,
        }),
        (err: unknown) => {
          assert.ok(err instanceof ProcessGroupError);
          assert.strictEqual(err.timedOut, true);
          assert.strictEqual(err.killed, true);
          return true;
        }
      );

      if (fs.existsSync(detachedPidFile)) {
        const detachedPid = Number(
          fs.readFileSync(detachedPidFile, 'utf-8').trim()
        );
        await new Promise((r) => setTimeout(r, 50));
        assert.strictEqual(
          isPidRunning(detachedPid),
          false,
          `Detached child PID ${detachedPid} should be reaped during SIGTERM handler`
        );
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('spawnProcessGroup enforces maxBufferBytes by terminating the child process group', async () => {
    await assert.rejects(
      spawnProcessGroup(
        process.execPath,
        ['-e', 'process.stdout.write("A".repeat(4096));'],
        {
          timeoutMs: 5000,
          maxBufferBytes: 128,
        }
      ),
      (err: unknown) => {
        assert.ok(err instanceof ProcessGroupError);
        assert.match(err.message, /maxBuffer/);
        assert.strictEqual(err.killed, true);
        return true;
      }
    );
  });

  test('killProcessGroup guards invalid PIDs, handles ESRCH, and uses taskkill on win32', () => {
    const invalidPidCalls: string[] = [];
    const mockChild = {
      pid: 0,
      kill: () => {
        invalidPidCalls.push('child.kill');
        return true;
      },
    } as unknown as ChildProcess;

    // pid <= 0, NaN, and non-integer PIDs must be ignored completely (never calling process.kill(-0))
    for (const invalidPid of [0, -1, Number.NaN, 12.5]) {
      killProcessGroup(
        { ...mockChild, pid: invalidPid } as unknown as ChildProcess,
        'SIGKILL',
        {
          platform: 'linux',
          killProcess: (pid) => {
            invalidPidCalls.push(`kill:${pid}`);
          },
        }
      );
    }
    assert.deepStrictEqual(invalidPidCalls, []);

    // POSIX ESRCH is swallowed without falling back to child.kill
    const esrchCalls: string[] = [];
    killProcessGroup(
      {
        pid: 4321,
        kill: () => {
          esrchCalls.push('child.kill');
          return true;
        },
      } as unknown as ChildProcess,
      'SIGKILL',
      {
        platform: 'linux',
        killProcess: () => {
          const err = new Error('ESRCH') as NodeJS.ErrnoException;
          err.code = 'ESRCH';
          throw err;
        },
      }
    );
    assert.deepStrictEqual(esrchCalls, []);

    // Non-ESRCH POSIX error falls back to child.kill
    const fallbackCalls: string[] = [];
    killProcessGroup(
      {
        pid: 4321,
        kill: (sig?: NodeJS.Signals | number) => {
          fallbackCalls.push(`child.kill:${String(sig)}`);
          return true;
        },
      } as unknown as ChildProcess,
      'SIGKILL',
      {
        platform: 'linux',
        killProcess: () => {
          const err = new Error('EPERM') as NodeJS.ErrnoException;
          err.code = 'EPERM';
          throw err;
        },
      }
    );
    assert.deepStrictEqual(fallbackCalls, ['child.kill:SIGKILL']);

    // Windows calls taskkill /PID <pid> /T /F with bounded timeout
    const taskkillCalls: Array<{
      file: string;
      args: readonly string[];
      timeout?: number;
    }> = [];
    killProcessGroup(
      {
        pid: 9999,
        kill: () => true,
      } as unknown as ChildProcess,
      'SIGKILL',
      {
        platform: 'win32',
        execFileSync: ((
          file: string,
          args?: readonly string[],
          opts?: { timeout?: number }
        ) => {
          taskkillCalls.push({
            file,
            args: args ?? [],
            timeout: opts?.timeout,
          });
          return Buffer.from('');
        }) as never,
      }
    );
    assert.deepStrictEqual(taskkillCalls, [
      { file: 'taskkill', args: ['/PID', '9999', '/T', '/F'], timeout: 5000 },
    ]);
  });
});
