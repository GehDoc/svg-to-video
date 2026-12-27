import { describe, test } from 'node:test';
import assert from 'node:assert';
import { withAbortSignals } from './processSignals.js';

describe('processSignals', () => {
  test('withAbortSignals detaches listeners cleanly on resolve and reject', async () => {
    const before = {
      sigint: process.listenerCount('SIGINT'),
      sigterm: process.listenerCount('SIGTERM'),
      sighup: process.listenerCount('SIGHUP'),
    };

    const result = await withAbortSignals(
      () => {},
      async (signal) => {
        assert.strictEqual(signal.aborted, false);
        assert.strictEqual(process.listenerCount('SIGINT'), before.sigint + 1);
        assert.strictEqual(
          process.listenerCount('SIGTERM'),
          before.sigterm + 1
        );
        assert.strictEqual(process.listenerCount('SIGHUP'), before.sighup + 1);
        return 'ok';
      }
    );
    assert.strictEqual(result, 'ok');
    assert.strictEqual(process.listenerCount('SIGINT'), before.sigint);
    assert.strictEqual(process.listenerCount('SIGTERM'), before.sigterm);
    assert.strictEqual(process.listenerCount('SIGHUP'), before.sighup);

    await assert.rejects(
      withAbortSignals(
        () => {},
        async () => {
          throw new Error('boom');
        }
      ),
      /boom/
    );
    assert.strictEqual(process.listenerCount('SIGINT'), before.sigint);
    assert.strictEqual(process.listenerCount('SIGTERM'), before.sigterm);
    assert.strictEqual(process.listenerCount('SIGHUP'), before.sighup);
  });

  test('withAbortSignals aborts once on first signal and absorbs duplicate/cross signals', async () => {
    const received: string[] = [];
    let observedAborted = false;

    await withAbortSignals(
      (sig) => received.push(sig),
      async (signal) => {
        process.emit('SIGTERM');
        process.emit('SIGTERM');
        process.emit('SIGINT');
        process.emit('SIGHUP');
        observedAborted = signal.aborted;
      }
    );

    assert.strictEqual(observedAborted, true);
    assert.deepStrictEqual(received, ['SIGTERM']);
  });
});
