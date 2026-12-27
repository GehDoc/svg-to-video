import { describe, test } from 'node:test';
import assert from 'node:assert';
import type { ChildProcess } from 'node:child_process';
import type { Browser } from 'puppeteer';
import {
  closeBrowserWithFallback,
  parsePuppeteerArgs,
  resolveSandboxArgs,
} from './browserSandbox.js';

describe('browserSandbox', () => {
  test('parsePuppeteerArgs splits whitespace cleanly', () => {
    assert.deepStrictEqual(parsePuppeteerArgs(undefined), []);
    assert.deepStrictEqual(
      parsePuppeteerArgs('  --disable-gpu\t--no-sandbox '),
      ['--disable-gpu', '--no-sandbox']
    );
  });

  test('resolveSandboxArgs keeps sandbox enabled on desktop and disables it for flag, env, root, or containers', () => {
    const desktop = resolveSandboxArgs(['--disable-gpu'], false, {
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(desktop.sandboxDisabled, false);
    assert.deepStrictEqual(desktop.args, ['--disable-gpu']);

    const flag = resolveSandboxArgs(['--mute-audio'], true, {
      platform: 'darwin',
      getuid: () => 501,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(flag.sandboxDisabled, true);
    assert.deepStrictEqual(flag.args, [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--mute-audio',
    ]);

    const envArg = resolveSandboxArgs(['--no-sandbox=true'], false, {
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(envArg.sandboxDisabled, true);
    assert.deepStrictEqual(envArg.args, [
      '--disable-setuid-sandbox',
      '--no-sandbox=true',
    ]);

    const winRootIgnored = resolveSandboxArgs([], false, {
      platform: 'win32',
      getuid: () => 0,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(winRootIgnored.sandboxDisabled, false);

    const root = resolveSandboxArgs([], false, {
      platform: 'linux',
      getuid: () => 0,
      fileExists: () => false,
      readText: () => null,
    });
    assert.strictEqual(root.sandboxDisabled, true);

    for (const marker of ['/.dockerenv', '/run/.containerenv']) {
      const container = resolveSandboxArgs([], false, {
        platform: 'linux',
        getuid: () => 1000,
        fileExists: (p) => p === marker,
        readText: () => null,
      });
      assert.strictEqual(container.sandboxDisabled, true);
    }

    const cgroupContainer = resolveSandboxArgs([], false, {
      platform: 'linux',
      getuid: () => 1000,
      fileExists: () => false,
      readText: () => '12:memory:/kubepods/pod123\n',
    });
    assert.strictEqual(cgroupContainer.sandboxDisabled, true);
  });

  test('closeBrowserWithFallback resolves cleanly on normal close and kills wedged browser processes via SIGKILL', async () => {
    let closedNormally = false;
    await closeBrowserWithFallback(
      {
        close: async () => {
          closedNormally = true;
        },
        process: () => null,
      } as unknown as Pick<Browser, 'close' | 'process'>,
      200
    );
    assert.strictEqual(closedNormally, true);

    const killedSignals: Array<string | number | undefined> = [];
    const mockChild = {
      exitCode: null,
      signalCode: null,
      kill: (sig?: string | number) => {
        killedSignals.push(sig);
        return true;
      },
    } as unknown as ChildProcess;

    await closeBrowserWithFallback(
      {
        close: () => new Promise<void>(() => {}),
        process: () => mockChild,
      } as unknown as Pick<Browser, 'close' | 'process'>,
      20
    );
    assert.deepStrictEqual(killedSignals, ['SIGKILL']);
  });
});
