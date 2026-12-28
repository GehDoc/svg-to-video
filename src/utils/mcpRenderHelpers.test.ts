import { describe, test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildRenderCliArgs,
  buildRenderSuccessResponse,
  combineAbortSignals,
  formatCliExecutionError,
  prepareRenderInput,
} from './mcpRenderHelpers.js';

describe('mcpRenderHelpers', () => {
  test('combineAbortSignals fires when either primary or secondary aborts', () => {
    const primary = new AbortController();
    assert.strictEqual(combineAbortSignals(primary.signal), primary.signal);

    const secondary = new AbortController();
    const combined = combineAbortSignals(primary.signal, secondary.signal);
    assert.strictEqual(combined.aborted, false);
    secondary.abort();
    assert.strictEqual(combined.aborted, true);
  });

  test('prepareRenderInput validates inline payloads and file precedence without creating temp files', async () => {
    const missing = await prepareRenderInput({
      inputFilePath: undefined,
      inputContent: undefined,
      isHosted: false,
    });
    assert.strictEqual(missing.ok, false);
    if (!missing.ok) {
      assert.strictEqual(missing.response.isError, true);
    }

    const inlineOk = await prepareRenderInput({
      inputFilePath: undefined,
      inputContent: '<svg width="10" height="10"/>',
      isHosted: true,
    });
    assert.deepStrictEqual(inlineOk, {
      ok: true,
      kind: 'inline',
      content: '<svg width="10" height="10"/>',
      ext: '.svg',
    });

    // inputFilePath takes precedence over inputContent when provided
    const filePrecedence = await prepareRenderInput({
      inputFilePath: '/nonexistent/missing-file.svg',
      inputContent: '<svg width="10" height="10"/>',
      isHosted: false,
    });
    assert.strictEqual(filePrecedence.ok, false);
    if (!filePrecedence.ok) {
      assert.match(
        (filePrecedence.response.content[0] as { text: string }).text,
        /Input file not found/
      );
    }
  });

  test('buildRenderCliArgs omits --allow-scripts in hosted mode and preserves flags', () => {
    const hostedArgs = buildRenderCliArgs({
      cliIndexPath: '/app/src/index.ts',
      tsxCliPath: '/app/node_modules/tsx/cli.mjs',
      inputPath: '/tmp/in.svg',
      outDir: '/tmp/out',
      fps: 30,
      duration: 2,
      format: 'apng',
      transparent: true,
      resolution: '720p',
      scale: 2,
      bgColor: '#112233',
      hold: 1,
      bitrate: '2M',
      crf: 18,
      quality: 90,
      loop: false,
      isHosted: true,
      allowScripts: true,
    });
    assert.strictEqual(hostedArgs[0], '/app/node_modules/tsx/cli.mjs');
    assert.strictEqual(hostedArgs.includes('--allow-scripts'), false);
    assert.strictEqual(hostedArgs.includes('--no-loop'), true);
    assert.strictEqual(hostedArgs.includes('--transparent'), true);

    const localArgs = buildRenderCliArgs({
      cliIndexPath: '/app/dist/src/index.js',
      tsxCliPath: null,
      inputPath: '/tmp/in.svg',
      outDir: '/tmp/out',
      fps: undefined,
      duration: undefined,
      format: undefined,
      transparent: undefined,
      resolution: undefined,
      scale: undefined,
      bgColor: undefined,
      hold: undefined,
      bitrate: undefined,
      crf: undefined,
      quality: undefined,
      loop: 3,
      isHosted: false,
      allowScripts: true,
    });
    assert.strictEqual(localArgs[0], '/app/dist/src/index.js');
    assert.strictEqual(localArgs.includes('--allow-scripts'), true);
    assert.ok(localArgs.includes('--loop'));
    assert.ok(localArgs.includes('3'));
  });

  test('buildRenderSuccessResponse enforces hostedMaxResponseBytes and strips outputFile in-band', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-helper-test-'));
    try {
      const outFile = path.join(tmpDir, 'out.png');
      fs.writeFileSync(outFile, Buffer.alloc(128, 1));

      const rawOutput = JSON.stringify({
        success: true,
        outputFile: outFile,
        format: 'apng',
        duration: 1,
        fps: 10,
        totalFrames: 10,
        resolution: '100x100',
        transparent: false,
      });

      const capped = buildRenderSuccessResponse({
        rawOutput,
        isExplicitOutDir: false,
        isHosted: true,
        hostedMaxResponseBytes: 64,
        fallbackFormat: 'apng',
        getMimeType: () => 'image/png',
      });
      assert.strictEqual(capped.isError, true);
      assert.match(
        (capped.content[0] as { text: string }).text,
        /exceeds maximum hosted inline response size/
      );

      const inBand = buildRenderSuccessResponse({
        rawOutput,
        isExplicitOutDir: false,
        isHosted: true,
        hostedMaxResponseBytes: 256,
        fallbackFormat: 'apng',
        getMimeType: () => 'image/png',
      });
      assert.strictEqual(inBand.isError, undefined);
      assert.strictEqual(inBand.content.length, 2);
      const meta = JSON.parse(
        (inBand.content[0] as { text: string }).text
      ) as Record<string, unknown>;
      assert.strictEqual(meta.outputFile, undefined);
      assert.strictEqual(inBand.content[1].type, 'image');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('formatCliExecutionError extracts structured JSON error details', () => {
    const err = Object.assign(new Error('Command failed'), {
      stdout: JSON.stringify({ error: 'Render failed', details: 'bad frame' }),
      stderr: 'extra trace',
    });
    assert.strictEqual(
      formatCliExecutionError(err),
      'Render failed (bad frame)\nextra trace'
    );
  });
});
