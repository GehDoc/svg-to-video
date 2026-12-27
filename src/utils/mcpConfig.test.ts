import { describe, test } from 'node:test';
import assert from 'node:assert';
import {
  buildMcpChildEnv,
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

describe('buildMcpChildEnv', () => {
  test('strips host secrets and injection vars while preserving POSIX runtime allowlist', () => {
    const childEnv = buildMcpChildEnv(
      {
        PATH: '/usr/local/bin:/usr/bin',
        HOME: '/home/dev',
        TMPDIR: '/tmp',
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8',
        NODE_ENV: 'production',
        PUPPETEER_EXECUTABLE_PATH: '/usr/bin/chromium',
        PUPPETEER_ARGS: '--disable-gpu',
        PUPPETEER_CACHE_DIR: '/home/dev/.cache/puppeteer',
        FFMPEG_PATH: '/usr/local/bin/ffmpeg',
        FFMPEG_EXECUTABLE_PATH: '/usr/bin/ffmpeg',
        DO_NOT_TRACK: '1',
        DISPLAY: ':99',
        XDG_RUNTIME_DIR: '/run/user/1000',
        GITHUB_TOKEN: 'ghp_secret',
        OPENAI_API_KEY: 'sk-secret',
        AWS_SECRET_ACCESS_KEY: 'aws-secret',
        NODE_OPTIONS: '--require /tmp/evil.js',
        LD_PRELOAD: '/tmp/evil.so',
        DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
        MCP_HOSTED: 'true',
      },
      false,
      'linux'
    );

    assert.strictEqual(childEnv.PATH, '/usr/local/bin:/usr/bin');
    assert.strictEqual(childEnv.HOME, '/home/dev');
    assert.strictEqual(childEnv.TMPDIR, '/tmp');
    assert.strictEqual(childEnv.PUPPETEER_EXECUTABLE_PATH, '/usr/bin/chromium');
    assert.strictEqual(childEnv.FFMPEG_PATH, '/usr/local/bin/ffmpeg');
    assert.strictEqual(childEnv.DO_NOT_TRACK, '1');
    assert.strictEqual(childEnv.DISPLAY, ':99');
    assert.strictEqual(childEnv.XDG_RUNTIME_DIR, '/run/user/1000');
    assert.strictEqual(childEnv.SVG_TO_VIDEO_INTERFACE, 'mcp');

    // Secrets, injection hooks, and unrequested MCP_HOSTED must be absent
    assert.strictEqual('GITHUB_TOKEN' in childEnv, false);
    assert.strictEqual('OPENAI_API_KEY' in childEnv, false);
    assert.strictEqual('AWS_SECRET_ACCESS_KEY' in childEnv, false);
    assert.strictEqual('NODE_OPTIONS' in childEnv, false);
    assert.strictEqual('LD_PRELOAD' in childEnv, false);
    assert.strictEqual('DYLD_INSERT_LIBRARIES' in childEnv, false);
    assert.strictEqual('MCP_HOSTED' in childEnv, false);
  });

  test('forces MCP_HOSTED=true when hosted and matches full allowlist case-insensitively on win32', () => {
    const childEnv = buildMcpChildEnv(
      {
        Path: 'C:\\Windows\\System32',
        PATH: 'C:\\duplicate\\ignored',
        Temp: 'C:\\Temp',
        SystemRoot: 'C:\\Windows',
        ComSpec: 'C:\\Windows\\System32\\cmd.exe',
        USERPROFILE: 'C:\\Users\\dev',
        GITHUB_TOKEN: 'secret',
      },
      true,
      'win32'
    );

    assert.strictEqual(childEnv.Path, 'C:\\Windows\\System32');
    assert.strictEqual('PATH' in childEnv, false);
    assert.strictEqual(childEnv.Temp, 'C:\\Temp');
    assert.strictEqual(childEnv.SystemRoot, 'C:\\Windows');
    assert.strictEqual(childEnv.ComSpec, 'C:\\Windows\\System32\\cmd.exe');
    assert.strictEqual(childEnv.USERPROFILE, 'C:\\Users\\dev');
    assert.strictEqual(childEnv.SVG_TO_VIDEO_INTERFACE, 'mcp');
    assert.strictEqual(childEnv.MCP_HOSTED, 'true');
    assert.strictEqual('GITHUB_TOKEN' in childEnv, false);
  });
});
