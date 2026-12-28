import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readTextFixture } from './helpers/e2e.js';
import {
  execFileAsync,
  tsxCliPath,
  withMcpClient,
  type McpToolResult,
} from './helpers/mcp.js';

function withIsolatedTmpDir(
  run: (tmpDir: string) => Promise<void>
): Promise<void> {
  const isolatedTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-conc-e2e-'));
  return run(isolatedTmp).finally(() => {
    fs.rmSync(isolatedTmp, { recursive: true, force: true });
  });
}

function listLeakedTempDirs(tmpDir: string): string[] {
  return fs
    .readdirSync(tmpDir)
    .filter((entry) => entry.startsWith('svg2vid-mcp-'));
}

function getTextBlock(result: McpToolResult): string {
  assert.ok(Array.isArray(result.content));
  const first = result.content[0] as { type: string; text: string };
  assert.strictEqual(first.type, 'text');
  return first.text;
}

describe('MCP Server Concurrency & Queueing', () => {
  const rawLottie = readTextFixture('lottie-dot.json');
  const fastRenderArgs = {
    inputContent: rawLottie,
    fps: 10,
    duration: 0.3,
    format: 'apng',
  };

  test('queues concurrent renders cleanly under MCP_MAX_CONCURRENCY=1 with zero leaked temp dirs', async () => {
    await withIsolatedTmpDir(async (tmpDir) => {
      await withMcpClient(
        {
          TMPDIR: tmpDir,
          MCP_MAX_CONCURRENCY: '1',
          MCP_MAX_QUEUE_SIZE: '2',
          MCP_QUEUE_TIMEOUT_MS: '30000',
        },
        async (client) => {
          const results = await Promise.all([
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
          ]);
          for (const res of results) {
            assert.strictEqual(res.isError, undefined);
            const meta = JSON.parse(getTextBlock(res)) as {
              success: boolean;
              format: string;
            };
            assert.strictEqual(meta.success, true);
            assert.strictEqual(meta.format, 'apng');
          }
        }
      );
      assert.deepStrictEqual(listLeakedTempDirs(tmpDir), []);
    });
  });

  test('rejects overflow requests immediately with busy error when MCP_MAX_QUEUE_SIZE=0 and leaks zero temp dirs', async () => {
    await withIsolatedTmpDir(async (tmpDir) => {
      await withMcpClient(
        {
          TMPDIR: tmpDir,
          MCP_MAX_CONCURRENCY: '1',
          MCP_MAX_QUEUE_SIZE: '0',
        },
        async (client) => {
          const results = await Promise.all([
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
          ]);

          const successes = results.filter((r) => r.isError === undefined);
          const failures = results.filter((r) => r.isError === true);
          assert.strictEqual(successes.length, 1);
          assert.strictEqual(failures.length, 1);
          assert.match(
            getTextBlock(failures[0]),
            /Server busy: maximum concurrent render capacity \(1\) and queue \(0\) reached/i
          );
        }
      );
      assert.deepStrictEqual(listLeakedTempDirs(tmpDir), []);
    });
  });

  test('times out queued requests cleanly under MCP_QUEUE_TIMEOUT_MS and leaks zero temp dirs', async () => {
    await withIsolatedTmpDir(async (tmpDir) => {
      await withMcpClient(
        {
          TMPDIR: tmpDir,
          MCP_MAX_CONCURRENCY: '1',
          MCP_MAX_QUEUE_SIZE: '2',
          MCP_QUEUE_TIMEOUT_MS: '50',
        },
        async (client) => {
          const results = await Promise.all([
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
          ]);

          const successes = results.filter((r) => r.isError === undefined);
          const failures = results.filter((r) => r.isError === true);
          assert.strictEqual(successes.length, 1);
          assert.strictEqual(failures.length, 1);
          assert.match(
            getTextBlock(failures[0]),
            /Server busy: timed out after 50ms waiting for an available render slot/i
          );
        }
      );
      assert.deepStrictEqual(listLeakedTempDirs(tmpDir), []);
    });
  });

  test('defaults hosted MCP concurrency to 2 when MCP_HOSTED=true', async () => {
    await withIsolatedTmpDir(async (tmpDir) => {
      await withMcpClient(
        {
          TMPDIR: tmpDir,
          MCP_HOSTED: 'true',
          MCP_MAX_QUEUE_SIZE: '0',
        },
        async (client) => {
          const results = await Promise.all([
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
            client.callTool({
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            }),
          ]);

          const successes = results.filter((r) => r.isError === undefined);
          const failures = results.filter((r) => r.isError === true);
          assert.strictEqual(successes.length, 2);
          assert.strictEqual(failures.length, 1);
          assert.match(
            getTextBlock(failures[0]),
            /Server busy: maximum concurrent render capacity \(2\) and queue \(0\) reached/i
          );
        }
      );
      assert.deepStrictEqual(listLeakedTempDirs(tmpDir), []);
    });
  });

  test('drains queued request on client notifications/cancelled without leaking slots or temp dirs', async () => {
    await withIsolatedTmpDir(async (tmpDir) => {
      await withMcpClient(
        {
          TMPDIR: tmpDir,
          MCP_MAX_CONCURRENCY: '1',
          MCP_MAX_QUEUE_SIZE: '2',
          MCP_QUEUE_TIMEOUT_MS: '30000',
        },
        async (client) => {
          const cancelController = new AbortController();
          const first = client.callTool({
            name: 'render_svg_to_video',
            arguments: fastRenderArgs,
          });
          const queued = client.callTool(
            {
              name: 'render_svg_to_video',
              arguments: fastRenderArgs,
            },
            undefined,
            { signal: cancelController.signal }
          );

          // Give transport a moment to transmit both requests before cancelling the queued one
          await new Promise((resolve) => setTimeout(resolve, 40));
          cancelController.abort('client cancelled queued render');

          await assert.rejects(queued);
          const firstResult = await first;
          assert.strictEqual(firstResult.isError, undefined);

          // Verify semaphore slot remains healthy for subsequent renders
          const followUp = await client.callTool({
            name: 'render_svg_to_video',
            arguments: fastRenderArgs,
          });
          assert.strictEqual(followUp.isError, undefined);
        }
      );
      assert.deepStrictEqual(listLeakedTempDirs(tmpDir), []);
    });
  });

  test('fails fast at startup on invalid MCP concurrency configuration env vars', async () => {
    const invalidCases: Array<{
      env: Record<string, string>;
      pattern: RegExp;
    }> = [
      {
        env: { MCP_MAX_CONCURRENCY: 'invalid' },
        pattern: /Invalid MCP_MAX_CONCURRENCY/,
      },
      {
        env: { MCP_MAX_QUEUE_SIZE: '-1' },
        pattern: /Invalid MCP_MAX_QUEUE_SIZE/,
      },
      {
        env: { MCP_QUEUE_TIMEOUT_MS: '0' },
        pattern: /Invalid MCP_QUEUE_TIMEOUT_MS/,
      },
      {
        env: { MCP_QUEUE_TIMEOUT_MS: '2147483648' },
        pattern: /Invalid MCP_QUEUE_TIMEOUT_MS/,
      },
    ];

    for (const testCase of invalidCases) {
      await assert.rejects(
        execFileAsync(process.execPath, [tsxCliPath, 'src/mcp.ts'], {
          env: {
            ...process.env,
            NODE_ENV: 'test',
            ...testCase.env,
          },
        }),
        (err: unknown) =>
          err !== null &&
          typeof err === 'object' &&
          'stderr' in err &&
          typeof err.stderr === 'string' &&
          testCase.pattern.test(err.stderr)
      );
    }
  });
});
