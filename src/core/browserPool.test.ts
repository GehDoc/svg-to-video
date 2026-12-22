import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  McpBrowserPool,
  parseClampedEnvInt,
  raceWithAbort,
} from './browserPool.js';

interface FakeBrowserControl {
  browser: {
    createBrowserContext: () => Promise<unknown>;
    close: () => Promise<void>;
    on: (event: string, cb: () => void) => void;
    process: () => { kill: (sig: string) => void };
  };
  contextsClosed: number;
  browserCloses: number;
  kills: string[];
  disconnect: () => void;
}

function createFakeBrowser(opts?: {
  hangContextClose?: boolean;
  hangBrowserClose?: boolean;
}): FakeBrowserControl {
  let disconnectCb: (() => void) | null = null;
  const control: FakeBrowserControl = {
    contextsClosed: 0,
    browserCloses: 0,
    kills: [],
    disconnect: () => {
      disconnectCb?.();
    },
    browser: {
      on: (event: string, cb: () => void) => {
        if (event === 'disconnected') disconnectCb = cb;
      },
      process: () => ({
        kill: (sig: string) => {
          control.kills.push(sig);
        },
      }),
      close: async () => {
        control.browserCloses++;
        if (opts?.hangBrowserClose) {
          await new Promise(() => {});
        }
      },
      createBrowserContext: async () => ({
        newPage: async () => ({ id: Math.random() }),
        close: async () => {
          control.contextsClosed++;
          if (opts?.hangContextClose) {
            await new Promise(() => {});
          }
        },
      }),
    },
  };
  return control;
}

describe('McpBrowserPool', () => {
  it('parseClampedEnvInt validates integers and clamps bounds', () => {
    assert.strictEqual(parseClampedEnvInt(undefined, 1, 4, 1), 1);
    assert.strictEqual(parseClampedEnvInt('0', 1, 4, 1), 1);
    assert.strictEqual(parseClampedEnvInt('99', 1, 4, 1), 4);
    assert.strictEqual(parseClampedEnvInt('2', 1, 4, 1), 2);
    assert.strictEqual(parseClampedEnvInt('abc', 1, 4, 1), 1);
    assert.strictEqual(parseClampedEnvInt('2.5', 1, 4, 1), 1);
  });

  it('reuses a single warm Browser across renders and isolates each via BrowserContext', async () => {
    let launchCount = 0;
    const fake = createFakeBrowser();
    const pool = new McpBrowserPool({
      maxConcurrentRenders: 1,
      idleTtlMs: 60_000,
      launcher: async () => {
        launchCount++;
        return fake.browser as never;
      },
    });

    assert.strictEqual(pool.activeBrowserCount, 0);
    const lease1 = await pool.acquirePage();
    await lease1.release(false);
    const lease2 = await pool.acquirePage();
    await lease2.release(false);

    assert.strictEqual(launchCount, 1);
    assert.strictEqual(fake.contextsClosed, 2);
    assert.strictEqual(pool.activeBrowserCount, 1);

    await pool.close();
    assert.strictEqual(fake.browserCloses, 1);
    assert.strictEqual(pool.activeBrowserCount, 0);
  });

  it('drains concurrent leases safely when maxRendersPerBrowser is reached', async () => {
    const fakes: FakeBrowserControl[] = [];
    const pool = new McpBrowserPool({
      maxConcurrentRenders: 2,
      maxRendersPerBrowser: 2,
      idleTtlMs: 60_000,
      launcher: async () => {
        const next = createFakeBrowser();
        fakes.push(next);
        return next.browser as never;
      },
    });

    const lease1 = await pool.acquirePage();
    const lease2 = await pool.acquirePage();
    assert.strictEqual(fakes.length, 1);

    // Release lease1 first: browser 1 is draining, but lease2 is still active
    await lease1.release(false);
    assert.strictEqual(fakes[0].browserCloses, 0);

    // Acquiring lease3 should launch browser 2 because browser 1 is draining
    const lease3 = await pool.acquirePage();
    assert.strictEqual(fakes.length, 2);

    await lease2.release(false);
    assert.strictEqual(fakes[0].browserCloses, 1);

    await lease3.release(false);
    await pool.close();
    assert.strictEqual(fakes[1].browserCloses, 1);
  });

  it('enforces bounded wait queue and supports AbortSignal cancellation while queued', async () => {
    const fake = createFakeBrowser();
    const pool = new McpBrowserPool({
      maxConcurrentRenders: 1,
      maxQueuedRenders: 1,
      idleTtlMs: 60_000,
      launcher: async () => fake.browser as never,
    });

    const active = await pool.acquirePage();
    const ac = new AbortController();
    const queuedPromise = pool.acquirePage(ac.signal);

    // Second waiter exceeds maxQueuedRenders=1
    await assert.rejects(() => pool.acquirePage(), /queue is full/i);

    ac.abort(new Error('Client cancelled'));
    await assert.rejects(() => queuedPromise, /Client cancelled/);

    await active.release(false);
    await pool.close();
  });

  it('recycles poisoned browsers and falls back to SIGKILL when teardown hangs', async () => {
    const fakes: FakeBrowserControl[] = [];
    const pool = new McpBrowserPool({
      maxConcurrentRenders: 1,
      teardownTimeoutMs: 120,
      idleTtlMs: 60_000,
      launcher: async () => {
        const next = createFakeBrowser({
          hangContextClose: fakes.length === 0,
          hangBrowserClose: fakes.length === 0,
        });
        fakes.push(next);
        return next.browser as never;
      },
    });

    const lease1 = await pool.acquirePage();
    await lease1.release(true);
    assert.deepStrictEqual(fakes[0].kills, ['SIGKILL']);

    const lease2 = await pool.acquirePage();
    assert.strictEqual(fakes.length, 2);
    await lease2.release(false);
    await pool.close();
    assert.strictEqual(fakes[1].browserCloses, 1);
  });

  it('raceWithAbort rejects hung operations immediately and close() awaits shared shutdown across concurrent calls', async () => {
    const neverResolves = new Promise<void>(() => {});
    const ac = new AbortController();
    const raced = raceWithAbort(neverResolves, ac.signal);
    ac.abort(new Error('Timed out'));
    await assert.rejects(() => raced, /Timed out/);

    const closeResolvers: Array<() => void> = [];
    const pool = new McpBrowserPool({
      maxConcurrentRenders: 1,
      idleTtlMs: 60_000,
      launcher: async () =>
        ({
          on: () => {},
          process: () => ({ kill: () => {} }),
          createBrowserContext: async () => ({
            newPage: async () => ({}),
            close: async () => {},
          }),
          close: () =>
            new Promise<void>((resolve) => {
              closeResolvers.push(resolve);
            }),
        }) as never,
    });
    const lease = await pool.acquirePage();
    await lease.release(false);

    let firstDone = false;
    let secondDone = false;
    const p1 = pool.close().then(() => {
      firstDone = true;
    });
    const p2 = pool.close().then(() => {
      secondDone = true;
    });
    await Promise.resolve();
    assert.strictEqual(firstDone, false);
    assert.strictEqual(secondDone, false);

    closeResolvers.forEach((r) => r());
    await Promise.all([p1, p2]);
    assert.strictEqual(firstDone, true);
    assert.strictEqual(secondDone, true);
  });
});
