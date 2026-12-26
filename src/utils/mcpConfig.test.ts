import { describe, test } from 'node:test';
import assert from 'node:assert';
import {
  DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES,
  resolveHostedMaxResponseBytes,
} from './mcpConfig.js';

describe('resolveHostedMaxResponseBytes', () => {
  test('defaults to 50 MiB when unset or blank', () => {
    assert.strictEqual(
      resolveHostedMaxResponseBytes(undefined),
      DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES
    );
    assert.strictEqual(
      resolveHostedMaxResponseBytes(''),
      DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES
    );
    assert.strictEqual(
      resolveHostedMaxResponseBytes('   \t\n '),
      DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES
    );
  });

  test('disables the cap when configured as 0', () => {
    assert.strictEqual(resolveHostedMaxResponseBytes('0'), null);
    assert.strictEqual(resolveHostedMaxResponseBytes(' 000 '), null);
  });

  test('parses valid positive integer byte counts', () => {
    assert.strictEqual(resolveHostedMaxResponseBytes('100'), 100);
    assert.strictEqual(resolveHostedMaxResponseBytes(' 104857600 '), 104857600);
    assert.strictEqual(
      resolveHostedMaxResponseBytes(String(Number.MAX_SAFE_INTEGER)),
      Number.MAX_SAFE_INTEGER
    );
  });

  test('throws on negative, non-numeric, fractional, or unsafe integer values', () => {
    for (const invalid of [
      '-1',
      '+100',
      '50mb',
      '12.5',
      '1e5',
      '0x10',
      'Infinity',
      'NaN',
      '9007199254740992',
    ]) {
      assert.throws(
        () => resolveHostedMaxResponseBytes(invalid),
        /Invalid MCP_HOSTED_MAX_RESPONSE_BYTES/
      );
    }
  });
});
