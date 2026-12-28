import { describe, test } from 'node:test';
import assert from 'node:assert';
import { RenderConcurrencyError, RenderSemaphore } from './renderSemaphore.js';
import { MAX_MCP_QUEUE_TIMEOUT_MS } from './mcpConfig.js';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('RenderSemaphore', () => {
  test('validates constructor bounds strictly', () => {
    assert.throws(
      () =>
        new RenderSemaphore({
          maxConcurrency: 0,
          maxQueueSize: 1,
          queueTimeoutMs: 100,
        }),
      /maxConcurrency/
    );
    assert.throws(
      () =>
        new RenderSemaphore({
          maxConcurrency: 1,
          maxQueueSize: -1,
          queueTimeoutMs: 100,
        }),
      /maxQueueSize/
    );
    assert.throws(
      () =>
        new RenderSemaphore({
          maxConcurrency: 1,
          maxQueueSize: 1,
          queueTimeoutMs: 0,
        }),
      /queueTimeoutMs/
    );
    assert.throws(
      () =>
        new RenderSemaphore({
          maxConcurrency: 1,
          maxQueueSize: 1,
          queueTimeoutMs: MAX_MCP_QUEUE_TIMEOUT_MS + 1,
        }),
      /queueTimeoutMs/
    );
  });

  test('bounds concurrent executions and processes queued tasks in FIFO order', async () => {
    const semaphore = new RenderSemaphore({
      maxConcurrency: 2,
      maxQueueSize: 3,
      queueTimeoutMs: 5_000,
    });

    const d1 = deferred<string>();
    const d2 = deferred<string>();
    const d3 = deferred<string>();
    const d4 = deferred<string>();

    const started: string[] = [];
    let maxObservedActive = 0;

    const launch = (label: string, gate: Promise<string>) =>
      semaphore.run(async () => {
        started.push(label);
        maxObservedActive = Math.max(maxObservedActive, semaphore.activeCount);
        return await gate;
      });

    const p1 = launch('t1', d1.promise);
    const p2 = launch('t2', d2.promise);
    const p3 = launch('t3', d3.promise);
    const p4 = launch('t4', d4.promise);

    await Promise.resolve();
    assert.strictEqual(semaphore.activeCount, 2);
    assert.strictEqual(semaphore.queuedCount, 2);
    assert.deepStrictEqual(started, ['t1', 't2']);

    d1.resolve('r1');
    assert.strictEqual(await p1, 'r1');
    await Promise.resolve();
    assert.deepStrictEqual(started, ['t1', 't2', 't3']);
    assert.strictEqual(semaphore.activeCount, 2);
    assert.strictEqual(semaphore.queuedCount, 1);

    d2.resolve('r2');
    assert.strictEqual(await p2, 'r2');
    await Promise.resolve();
    assert.deepStrictEqual(started, ['t1', 't2', 't3', 't4']);
    assert.strictEqual(semaphore.activeCount, 2);
    assert.strictEqual(semaphore.queuedCount, 0);

    d3.resolve('r3');
    d4.resolve('r4');
    assert.deepStrictEqual(await Promise.all([p3, p4]), ['r3', 'r4']);
    assert.strictEqual(maxObservedActive, 2);
    assert.strictEqual(semaphore.activeCount, 0);
    assert.strictEqual(semaphore.queuedCount, 0);
  });

  test('rejects immediately with RenderConcurrencyError(busy) when queue is full', async () => {
    const semaphore = new RenderSemaphore({
      maxConcurrency: 1,
      maxQueueSize: 1,
      queueTimeoutMs: 5_000,
    });

    const gate = deferred<void>();
    const p1 = semaphore.run(() => gate.promise);
    const p2 = semaphore.run(async () => 'queued-ok');

    await assert.rejects(
      semaphore.run(async () => 'should-not-run'),
      (err: unknown) =>
        err instanceof RenderConcurrencyError &&
        err.reason === 'busy' &&
        /maximum concurrent render capacity \(1\) and queue \(1\)/i.test(
          err.message
        )
    );

    assert.strictEqual(semaphore.activeCount, 1);
    assert.strictEqual(semaphore.queuedCount, 1);

    gate.resolve();
    await p1;
    assert.strictEqual(await p2, 'queued-ok');
    assert.strictEqual(semaphore.activeCount, 0);
    assert.strictEqual(semaphore.queuedCount, 0);
  });

  test('times out waiting tasks cleanly without leaking slots or handing slots to expired waiters', async () => {
    const semaphore = new RenderSemaphore({
      maxConcurrency: 1,
      maxQueueSize: 2,
      queueTimeoutMs: 25,
    });

    const gate = deferred<void>();
    const p1 = semaphore.run(() => gate.promise);

    let timedOutRan = false;
    const pTimedOut = semaphore.run(async () => {
      timedOutRan = true;
      return 'unexpected';
    });

    await assert.rejects(
      pTimedOut,
      (err: unknown) =>
        err instanceof RenderConcurrencyError &&
        err.reason === 'timeout' &&
        /timed out after 25ms/i.test(err.message)
    );
    assert.strictEqual(timedOutRan, false);
    assert.strictEqual(semaphore.queuedCount, 0);

    // Enqueue a fresh waiter after the earlier waiter expired
    const pFresh = semaphore.run(async () => 'fresh-ok');
    gate.resolve();
    await p1;
    assert.strictEqual(await pFresh, 'fresh-ok');
    assert.strictEqual(semaphore.activeCount, 0);
    assert.strictEqual(semaphore.queuedCount, 0);
  });

  test('releases slot when task throws and rejects queued waiters immediately on AbortSignal without leaking listeners', async () => {
    const semaphore = new RenderSemaphore({
      maxConcurrency: 1,
      maxQueueSize: 15,
      queueTimeoutMs: 5_000,
    });

    const controller = new AbortController();

    // Verify repeated acquire/release cycles do not leak abort listeners onto a shared signal
    for (let i = 0; i < 15; i++) {
      const gate = deferred<void>();
      const holder = semaphore.run(() => gate.promise, controller.signal);
      const queued = semaphore.run(async () => 'ok', controller.signal);
      gate.resolve();
      await Promise.all([holder, queued]);
    }

    // Verify thrown task frees slot
    await assert.rejects(
      semaphore.run(async () => {
        throw new Error('task failed');
      }, controller.signal),
      /task failed/
    );
    assert.strictEqual(semaphore.activeCount, 0);

    // Verify abort wakes queued waiters immediately
    const holdGate = deferred<void>();
    const holder = semaphore.run(() => holdGate.promise, controller.signal);
    const queuedAborted = semaphore.run(async () => 'never', controller.signal);

    assert.strictEqual(semaphore.queuedCount, 1);
    controller.abort();

    await assert.rejects(queuedAborted, /shutting down/i);
    assert.strictEqual(semaphore.queuedCount, 0);

    // Pre-aborted signal rejects immediately
    await assert.rejects(
      semaphore.run(async () => 'never', controller.signal),
      /shutting down/i
    );

    holdGate.resolve();
    await holder;
    assert.strictEqual(semaphore.activeCount, 0);
  });
});
