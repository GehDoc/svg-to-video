import { describe, test } from 'node:test';
import assert from 'node:assert';
import {
  DEFAULT_HOSTED_MAX_CONCURRENCY,
  DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES,
  DEFAULT_MCP_MAX_QUEUE_SIZE,
  DEFAULT_MCP_QUEUE_TIMEOUT_MS,
  MAX_MCP_QUEUE_TIMEOUT_MS,
  isMcpHostedEnv,
  resolveHostedMaxResponseBytes,
  resolveMcpMaxConcurrency,
  resolveMcpMaxQueueSize,
  resolveMcpQueueTimeoutMs,
} from './mcpConfig.js';

describe('isMcpHostedEnv', () => {
  test('recognizes true/1 case- and whitespace-insensitively', () => {
    assert.strictEqual(isMcpHostedEnv('true'), true);
    assert.strictEqual(isMcpHostedEnv(' TRUE '), true);
    assert.strictEqual(isMcpHostedEnv('1'), true);
    assert.strictEqual(isMcpHostedEnv(' 1 '), true);
    assert.strictEqual(isMcpHostedEnv('false'), false);
    assert.strictEqual(isMcpHostedEnv('0'), false);
    assert.strictEqual(isMcpHostedEnv(undefined), false);
  });
});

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

describe('resolveMcpMaxConcurrency', () => {
  test('defaults to DEFAULT_HOSTED_MAX_CONCURRENCY when hosted and null locally', () => {
    assert.strictEqual(
      resolveMcpMaxConcurrency(undefined, true),
      DEFAULT_HOSTED_MAX_CONCURRENCY
    );
    assert.strictEqual(
      resolveMcpMaxConcurrency('  ', true),
      DEFAULT_HOSTED_MAX_CONCURRENCY
    );
    assert.strictEqual(resolveMcpMaxConcurrency(undefined, false), null);
    assert.strictEqual(resolveMcpMaxConcurrency('', false), null);
  });

  test('disables cap when 0 and parses positive integers across hosted and local modes', () => {
    assert.strictEqual(resolveMcpMaxConcurrency('0', true), null);
    assert.strictEqual(resolveMcpMaxConcurrency(' 0 ', false), null);
    assert.strictEqual(resolveMcpMaxConcurrency('1', true), 1);
    assert.strictEqual(resolveMcpMaxConcurrency(' 4 ', false), 4);
  });

  test('throws on invalid values regardless of hosted mode', () => {
    for (const invalid of [
      '-1',
      '+2',
      '2.5',
      'abc',
      '1e2',
      '0x2',
      '9007199254740992',
    ]) {
      assert.throws(
        () => resolveMcpMaxConcurrency(invalid, true),
        /Invalid MCP_MAX_CONCURRENCY/
      );
      assert.throws(
        () => resolveMcpMaxConcurrency(invalid, false),
        /Invalid MCP_MAX_CONCURRENCY/
      );
    }
  });
});

describe('resolveMcpMaxQueueSize', () => {
  test('defaults to DEFAULT_MCP_MAX_QUEUE_SIZE and accepts 0 or positive integers', () => {
    assert.strictEqual(
      resolveMcpMaxQueueSize(undefined),
      DEFAULT_MCP_MAX_QUEUE_SIZE
    );
    assert.strictEqual(resolveMcpMaxQueueSize(' '), DEFAULT_MCP_MAX_QUEUE_SIZE);
    assert.strictEqual(resolveMcpMaxQueueSize('0'), 0);
    assert.strictEqual(resolveMcpMaxQueueSize(' 12 '), 12);
  });

  test('throws on invalid values', () => {
    for (const invalid of ['-1', '+4', '1.5', 'queue', '9007199254740992']) {
      assert.throws(
        () => resolveMcpMaxQueueSize(invalid),
        /Invalid MCP_MAX_QUEUE_SIZE/
      );
    }
  });
});

describe('resolveMcpQueueTimeoutMs', () => {
  test('defaults to DEFAULT_MCP_QUEUE_TIMEOUT_MS and parses bounded positive integers', () => {
    assert.strictEqual(
      resolveMcpQueueTimeoutMs(undefined),
      DEFAULT_MCP_QUEUE_TIMEOUT_MS
    );
    assert.strictEqual(
      resolveMcpQueueTimeoutMs(''),
      DEFAULT_MCP_QUEUE_TIMEOUT_MS
    );
    assert.strictEqual(resolveMcpQueueTimeoutMs('1'), 1);
    assert.strictEqual(resolveMcpQueueTimeoutMs(' 15000 '), 15000);
    assert.strictEqual(
      resolveMcpQueueTimeoutMs(String(MAX_MCP_QUEUE_TIMEOUT_MS)),
      MAX_MCP_QUEUE_TIMEOUT_MS
    );
  });

  test('rejects 0, negative, non-numeric, and values above 32-bit setTimeout ceiling', () => {
    for (const invalid of [
      '0',
      '000',
      '-50',
      '10.5',
      '30s',
      String(MAX_MCP_QUEUE_TIMEOUT_MS + 1),
      '9007199254740992',
    ]) {
      assert.throws(
        () => resolveMcpQueueTimeoutMs(invalid),
        /Invalid MCP_QUEUE_TIMEOUT_MS/
      );
    }
  });
});
