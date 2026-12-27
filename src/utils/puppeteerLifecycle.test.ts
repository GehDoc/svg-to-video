import { describe, test } from 'node:test';
import assert from 'node:assert';
import type { ChildProcess } from 'node:child_process';
import type { Browser } from 'puppeteer';
import {
  closeBrowserSafely,
  isContainerEnvironment,
  isProcessAlive,
  isPuppeteerSandboxError,
  isUnprivilegedUsernsDisabled,
  parsePuppeteerArgsEnv,
  resolvePuppeteerSandboxArgs,
  withTimeout,
} from './puppeteerLifecycle.js';

describe('puppeteerLifecycle', () => {
  test('parsePuppeteerArgsEnv tokenizes across whitespace cleanly', () => {
    assert.deepStrictEqual(parsePuppeteerArgsEnv(undefined), []);
    assert.deepStrictEqual(parsePuppeteerArgsEnv('   \t\n '), []);
    assert.deepStrictEqual(
      parsePuppeteerArgsEnv('  --disable-gpu\t--proxy-server=127.0.0.1:8080\n'),
      ['--disable-gpu', '--proxy-server=127.0.0.1:8080']
    );
  });

  test('resolvePuppeteerSandboxArgs preserves Chromium sandbox on normal desktop hosts', () => {
    const res = resolvePuppeteerSandboxArgs({
      explicitArgs: ['--disable-gpu'],
      allowNoSandboxFlag: false,
      env: {},
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: () => null,
    });

    assert.strictEqual(res.sandboxDisabled, false);
    assert.strictEqual(res.reason, 'sandboxed');
    assert.deepStrictEqual(res.args, ['--disable-gpu']);

    const explicitUndefinedGetuid = resolvePuppeteerSandboxArgs({
      explicitArgs: [],
      env: {},
      platform: 'linux',
      getuid: undefined,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(explicitUndefinedGetuid.sandboxDisabled, false);
  });

  test('resolvePuppeteerSandboxArgs enables --no-sandbox for explicit flag, PUPPETEER_ARGS, root, container, and disabled userns', () => {
    const flagRes = resolvePuppeteerSandboxArgs({
      explicitArgs: ['--mute-audio'],
      allowNoSandboxFlag: true,
      env: {},
      platform: 'darwin',
      getuid: () => 501,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(flagRes.sandboxDisabled, true);
    assert.strictEqual(flagRes.reason, 'explicit-flag');
    assert.deepStrictEqual(flagRes.args, [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--mute-audio',
    ]);

    const envRes = resolvePuppeteerSandboxArgs({
      explicitArgs: ['--no-sandbox', '--disable-gpu'],
      env: {},
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(envRes.sandboxDisabled, true);
    assert.strictEqual(envRes.reason, 'puppeteer-args');
    assert.deepStrictEqual(envRes.args, [
      '--disable-setuid-sandbox',
      '--no-sandbox',
      '--disable-gpu',
    ]);

    const rootRes = resolvePuppeteerSandboxArgs({
      explicitArgs: [],
      env: {},
      platform: 'linux',
      getuid: () => 0,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(rootRes.sandboxDisabled, true);
    assert.strictEqual(rootRes.reason, 'root');

    const dockerRes = resolvePuppeteerSandboxArgs({
      explicitArgs: [],
      env: {},
      platform: 'linux',
      getuid: () => 1000,
      fileExists: (p) => p === '/.dockerenv',
      readText: () => null,
    });
    assert.strictEqual(dockerRes.sandboxDisabled, true);
    assert.strictEqual(dockerRes.reason, 'container');

    const cgroupRes = resolvePuppeteerSandboxArgs({
      explicitArgs: [],
      env: {},
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: (p) =>
        p === '/proc/1/cgroup'
          ? '12:memory:/kubepods/burstable/pod123\n'
          : null,
    });
    assert.strictEqual(cgroupRes.sandboxDisabled, true);
    assert.strictEqual(cgroupRes.reason, 'container');

    const usernsRes = resolvePuppeteerSandboxArgs({
      explicitArgs: [],
      env: {},
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: (p) =>
        p === '/proc/sys/user/max_user_namespaces' ? '0\n' : null,
    });
    assert.strictEqual(usernsRes.sandboxDisabled, true);
    assert.strictEqual(usernsRes.reason, 'userns-disabled');
  });

  test('isContainerEnvironment and isUnprivilegedUsernsDisabled detect Podman, Kubernetes, and sysctl toggles', () => {
    assert.strictEqual(
      isContainerEnvironment({
        env: { container: 'podman' },
        platform: 'linux',
        fileExists: () => false,
        readText: () => null,
      }),
      true
    );
    assert.strictEqual(
      isContainerEnvironment({
        env: { KUBERNETES_SERVICE_HOST: '10.96.0.1' },
        platform: 'linux',
        fileExists: () => false,
        readText: () => null,
      }),
      true
    );
    assert.strictEqual(
      isUnprivilegedUsernsDisabled({
        platform: 'linux',
        readText: (p) =>
          p === '/proc/sys/kernel/unprivileged_userns_clone' ? '0\n' : null,
      }),
      true
    );
    assert.strictEqual(
      isUnprivilegedUsernsDisabled({
        platform: 'win32',
        readText: () => '0',
      }),
      false
    );
  });

  test('isPuppeteerSandboxError matches sandbox failures across cause chain', () => {
    assert.strictEqual(
      isPuppeteerSandboxError(
        new Error('No usable sandbox! Update your kernel or use --no-sandbox')
      ),
      true
    );
    assert.strictEqual(
      isPuppeteerSandboxError(
        new Error('Launch failed', {
          cause: new Error(
            'Failed to move to new namespace: userns restricted'
          ),
        })
      ),
      true
    );
    assert.strictEqual(
      isPuppeteerSandboxError(new Error('Could not find Chrome')),
      false
    );
  });

  test('isProcessAlive checks exitCode and signalCode rather than killed flag', () => {
    assert.strictEqual(
      isProcessAlive({ exitCode: null, signalCode: null }),
      true
    );
    assert.strictEqual(
      isProcessAlive({ exitCode: 0, signalCode: null }),
      false
    );
    assert.strictEqual(
      isProcessAlive({ exitCode: null, signalCode: 'SIGKILL' }),
      false
    );
    assert.strictEqual(isProcessAlive(null), false);
  });

  test('withTimeout resolves fast promises, rejects timed-out promises, and validates timeoutMs', async () => {
    const val = await withTimeout(
      Promise.resolve('ok'),
      500,
      'Should not time out'
    );
    assert.strictEqual(val, 'ok');

    await assert.rejects(
      withTimeout(new Promise(() => {}), 20, 'Operation stalled'),
      /Operation stalled \(after 20ms\)/
    );

    await assert.rejects(
      withTimeout(Promise.resolve('x'), 0, 'Invalid'),
      /Invalid timeout duration/
    );
  });

  test('closeBrowserSafely closes normally or kills wedged browser processes via SIGKILL', async () => {
    let closedNormally = false;
    await closeBrowserSafely(
      {
        close: async () => {
          closedNormally = true;
        },
        process: () => null,
      } as unknown as Pick<Browser, 'close' | 'process'>,
      200
    );
    assert.strictEqual(closedNormally, true);

    const killedGroupCalls: Array<{
      pid: number;
      signal: string | number | undefined;
    }> = [];
    const mockChild = {
      pid: 54321,
      exitCode: null,
      signalCode: null,
      killed: true, // Even if killed flag was previously set by a non-fatal signal, exitCode/signalCode are null
      kill: () => true,
    } as unknown as ChildProcess;

    await closeBrowserSafely(
      {
        close: () => new Promise<void>(() => {}),
        process: () => mockChild,
      } as unknown as Pick<Browser, 'close' | 'process'>,
      25,
      {
        platform: 'linux',
        killProcess: (pid, sig) => {
          killedGroupCalls.push({ pid, signal: sig });
        },
      }
    );
    assert.deepStrictEqual(killedGroupCalls, [
      { pid: -54321, signal: 'SIGKILL' },
    ]);
  });
});
