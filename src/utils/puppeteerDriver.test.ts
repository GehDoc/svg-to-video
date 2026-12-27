import { describe, test } from 'node:test';
import assert from 'node:assert';
import type { ChildProcess } from 'node:child_process';
import type { Browser, LaunchOptions } from 'puppeteer';
import {
  PuppeteerDriver,
  parsePuppeteerArgs,
  resolveSandboxArgs,
} from './puppeteerDriver.js';

function createDriverConfig(
  signal: AbortSignal,
  overrides: Partial<{
    executablePath: string;
    launchFn: (options: LaunchOptions) => Promise<Browser>;
  }> = {}
) {
  return {
    browserArgs: ['--disable-gpu'],
    protocolTimeoutMs: 30_000,
    closeTimeoutMs: 25,
    signal,
    ...overrides,
  };
}

describe('puppeteerDriver', () => {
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

    const deduped = resolveSandboxArgs(
      ['--no-sandbox', '--disable-setuid-sandbox'],
      true
    );
    assert.strictEqual(deduped.sandboxDisabled, true);
    assert.deepStrictEqual(deduped.args, [
      '--no-sandbox',
      '--disable-setuid-sandbox',
    ]);
  });

  test('launch configures timeouts, skips chrome fallback on TimeoutError, and falls back otherwise', async () => {
    const calls: LaunchOptions[] = [];
    let fallbackNotified = false;
    const controller = new AbortController();
    const mockBrowser = {
      close: async () => {},
      process: () => null,
    } as unknown as Browser;

    const driver = new PuppeteerDriver(
      createDriverConfig(controller.signal, {
        launchFn: async (opts) => {
          calls.push(opts);
          if (!opts.channel) {
            throw new Error('Could not find Chrome');
          }
          return mockBrowser;
        },
      })
    );

    const launched = await driver.launch(() => {
      fallbackNotified = true;
    });
    assert.strictEqual(launched, mockBrowser);
    assert.strictEqual(fallbackNotified, true);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0]?.protocolTimeout, 30_000);
    assert.strictEqual(calls[0]?.handleSIGINT, false);
    assert.strictEqual(calls[0]?.handleSIGTERM, false);
    assert.strictEqual(calls[0]?.handleSIGHUP, false);
    assert.strictEqual(calls[0]?.signal, controller.signal);
    assert.strictEqual(calls[1]?.channel, 'chrome');
    await driver.close();

    let timeoutCalls = 0;
    const timeoutController = new AbortController();
    const timeoutDriver = new PuppeteerDriver(
      createDriverConfig(timeoutController.signal, {
        launchFn: async () => {
          timeoutCalls++;
          const err = new Error('Timed out');
          err.name = 'TimeoutError';
          throw err;
        },
      })
    );
    await assert.rejects(timeoutDriver.launch(), /Timed out/);
    assert.strictEqual(timeoutCalls, 1);

    let customPathCalls = 0;
    const customPathDriver = new PuppeteerDriver(
      createDriverConfig(new AbortController().signal, {
        executablePath: '/custom/chromium',
        launchFn: async () => {
          customPathCalls++;
          throw new Error('Spawn failed');
        },
      })
    );
    await assert.rejects(customPathDriver.launch(), /Spawn failed/);
    assert.strictEqual(customPathCalls, 1);

    const fallbackFailDriver = new PuppeteerDriver(
      createDriverConfig(new AbortController().signal, {
        launchFn: async (opts) => {
          throw new Error(opts.channel ? 'Channel missing' : 'Bundled missing');
        },
      })
    );
    await assert.rejects(fallbackFailDriver.launch(), /Bundled missing/);
  });

  test('close shares one promise and sends SIGKILL when CDP close hangs', async () => {
    let killedSignal: string | undefined;
    let closeCalls = 0;
    const controller = new AbortController();
    const mockChild = {
      exitCode: null,
      signalCode: null,
      kill(sig?: string) {
        killedSignal = sig;
        return true;
      },
    } as unknown as ChildProcess;

    const driver = new PuppeteerDriver(
      createDriverConfig(controller.signal, {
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

    await driver.launch();
    await Promise.all([driver.close(), driver.close()]);

    assert.strictEqual(closeCalls, 1);
    assert.strictEqual(killedSignal, 'SIGKILL');
  });

  test('abort signal triggers close on active browser and blocks subsequent launches', async () => {
    let browserClosed = false;
    const controller = new AbortController();

    const driver = new PuppeteerDriver(
      createDriverConfig(controller.signal, {
        launchFn: async () =>
          ({
            close: async () => {
              browserClosed = true;
            },
            process: () => null,
          }) as unknown as Browser,
      })
    );

    await driver.launch();
    controller.abort();
    await driver.close();

    assert.strictEqual(browserClosed, true);
    await assert.rejects(driver.launch(), /Conversion cancelled/);
  });

  test('aborts mid-launch by closing newly returned browser cleanly', async () => {
    let browserClosed = false;
    const controller = new AbortController();

    const driver = new PuppeteerDriver(
      createDriverConfig(controller.signal, {
        launchFn: async () => {
          controller.abort();
          return {
            close: async () => {
              browserClosed = true;
            },
            process: () => null,
          } as unknown as Browser;
        },
      })
    );

    await assert.rejects(driver.launch(), /Conversion cancelled/);
    assert.strictEqual(browserClosed, true);
  });
});
