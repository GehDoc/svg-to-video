import { describe, test } from 'node:test';
import assert from 'node:assert';
import type { ChildProcess } from 'node:child_process';
import type { Browser, LaunchOptions } from 'puppeteer';
import {
  CliRenderDriver,
  parsePuppeteerArgs,
  resolveSandboxArgs,
} from './cliRenderDriver.js';

function createDriverConfig(
  overrides: Partial<{
    executablePath: string;
    launchFn: (options: LaunchOptions) => Promise<Browser>;
  }> = {}
) {
  return {
    browserArgs: ['--disable-gpu'],
    protocolTimeoutMs: 30_000,
    closeTimeoutMs: 25,
    ...overrides,
  };
}

describe('cliRenderDriver', () => {
  test('parsePuppeteerArgs and resolveSandboxArgs enforce explicit sandbox opt-out', () => {
    assert.deepStrictEqual(parsePuppeteerArgs(undefined), []);
    assert.deepStrictEqual(
      parsePuppeteerArgs('  --disable-gpu\t--no-sandbox '),
      ['--disable-gpu', '--no-sandbox']
    );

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

  test('launchBrowser configures timeouts, skips chrome fallback on TimeoutError, and falls back otherwise', async () => {
    const calls: LaunchOptions[] = [];
    let fallbackNotified = false;
    const mockBrowser = {
      close: async () => {},
      process: () => null,
    } as unknown as Browser;

    const driver = new CliRenderDriver(
      createDriverConfig({
        launchFn: async (opts) => {
          calls.push(opts);
          if (!opts.channel) {
            throw new Error('Could not find Chrome');
          }
          return mockBrowser;
        },
      })
    );

    const launched = await driver.launchBrowser(() => {
      fallbackNotified = true;
    });
    assert.strictEqual(launched, mockBrowser);
    assert.strictEqual(fallbackNotified, true);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0]?.protocolTimeout, 30_000);
    assert.strictEqual(calls[0]?.handleSIGINT, false);
    assert.strictEqual(calls[0]?.handleSIGTERM, false);
    assert.strictEqual(calls[0]?.handleSIGHUP, false);
    assert.strictEqual(calls[1]?.channel, 'chrome');

    let timeoutCalls = 0;
    const timeoutDriver = new CliRenderDriver(
      createDriverConfig({
        launchFn: async () => {
          timeoutCalls++;
          const err = new Error('Timed out');
          err.name = 'TimeoutError';
          throw err;
        },
      })
    );
    await assert.rejects(timeoutDriver.launchBrowser(), /Timed out/);
    assert.strictEqual(timeoutCalls, 1);
  });

  test('closeBrowser shares one promise and sends SIGKILL when CDP close hangs', async () => {
    let killedSignal: string | undefined;
    let closeCalls = 0;
    const mockChild = {
      exitCode: null,
      signalCode: null,
      kill(sig?: string) {
        killedSignal = sig;
        return true;
      },
    } as unknown as ChildProcess;

    const driver = new CliRenderDriver(
      createDriverConfig({
        launchFn: async () =>
          ({
            close: () => {
              closeCalls++;
              return new Promise<void>(() => {});
            },
            process: () => mockChild,
          }) as unknown as Browser,
      })
    );

    await driver.launchBrowser();
    await Promise.all([driver.closeBrowser(), driver.closeBrowser()]);

    assert.strictEqual(closeCalls, 1);
    assert.strictEqual(killedSignal, 'SIGKILL');
  });

  test('abort kills attached FFmpeg, closes browser, and runWithSignals detaches listeners cleanly', async () => {
    let ffmpegSignal: string | undefined;
    let browserClosed = false;
    const mockFfmpeg = {
      exitCode: null,
      signalCode: null,
      kill(sig?: string) {
        ffmpegSignal = sig;
        return true;
      },
    } as unknown as ChildProcess;

    const driver = new CliRenderDriver(
      createDriverConfig({
        launchFn: async () =>
          ({
            close: async () => {
              browserClosed = true;
            },
            process: () => null,
          }) as unknown as Browser,
      })
    );

    await driver.launchBrowser();
    driver.attachFfmpeg(mockFfmpeg);

    const beforeCount = process.listenerCount('SIGTERM');
    let caughtSignal: string | undefined;

    await assert.rejects(
      driver.runWithSignals(
        (sig) => {
          caughtSignal = sig;
        },
        async () => {
          process.emit('SIGTERM', 'SIGTERM');
          await new Promise((resolve) => setTimeout(resolve, 10));
          throw new Error('Conversion cancelled');
        }
      ),
      /Conversion cancelled/
    );

    assert.strictEqual(caughtSignal, 'SIGTERM');
    assert.strictEqual(driver.aborted, true);
    assert.strictEqual(ffmpegSignal, 'SIGKILL');
    assert.strictEqual(browserClosed, true);
    assert.strictEqual(process.listenerCount('SIGTERM'), beforeCount);
    await assert.rejects(driver.launchBrowser(), /Conversion cancelled/);
  });
});
