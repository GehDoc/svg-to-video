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

  test('resolveSandboxArgs keeps sandbox enabled by default and disables it only for explicit flag or PUPPETEER_ARGS', () => {
    const defaultArgs = resolveSandboxArgs(['--disable-gpu'], false);
    assert.strictEqual(defaultArgs.sandboxDisabled, false);
    assert.deepStrictEqual(defaultArgs.args, ['--disable-gpu']);

    const flag = resolveSandboxArgs(['--mute-audio'], true);
    assert.strictEqual(flag.sandboxDisabled, true);
    assert.deepStrictEqual(flag.args, [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--mute-audio',
    ]);

    const envArg = resolveSandboxArgs(['--no-sandbox=true'], false);
    assert.strictEqual(envArg.sandboxDisabled, true);
    assert.deepStrictEqual(envArg.args, [
      '--disable-setuid-sandbox',
      '--no-sandbox=true',
    ]);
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
