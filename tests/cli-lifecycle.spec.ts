import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CLI_CONCURRENCY,
  LOG_RENDERING_FRAME,
  getIsolatedCliPaths,
  renderFixtureToApng,
  runCli,
  tsxCliPath,
} from './helpers/cli.js';

describe(
  'CLI Sandbox & Process Lifecycle',
  { concurrency: CLI_CONCURRENCY },
  () => {
    let lifecycleOutDir = '';

    before(() => {
      lifecycleOutDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'svg-to-video-cli-lifecycle-')
      );
    });

    after(() => {
      if (lifecycleOutDir && fs.existsSync(lifecycleOutDir)) {
        fs.rmSync(lifecycleOutDir, { recursive: true, force: true });
      }
    });

    test('should document --no-sandbox option in --help', async () => {
      const result = await runCli(['--help']);
      assert.strictEqual(result.status, 0);
      assert.match(result.stdout, /--no-sandbox/);
    });

    test('should support explicit --no-sandbox flag and clean up partial output on SIGTERM and SIGINT', async () => {
      await renderFixtureToApng(
        lifecycleOutDir,
        'no-sandbox-flag-out',
        'loop-test',
        { duration: '0.2', extraArgs: ['--no-sandbox'] }
      );

      const assertSignalCleansUp = async (
        signal: 'SIGTERM' | 'SIGINT',
        caseName: string
      ) => {
        const { inputFile, outDir, outputFile } = getIsolatedCliPaths(
          lifecycleOutDir,
          caseName,
          'loop-test',
          '.apng'
        );
        await new Promise<void>((resolve, reject) => {
          const child = spawn(
            process.execPath,
            [
              tsxCliPath,
              'src/index.ts',
              inputFile,
              '60',
              outDir,
              '-d',
              '5',
              '--format',
              'apng',
              '--force',
            ],
            {
              stdio: ['ignore', 'pipe', 'pipe'],
              env: { ...process.env, NODE_ENV: 'test' },
            }
          );

          let signaled = false;
          const timer = setTimeout(() => {
            if (!signaled) {
              signaled = true;
              child.kill(signal);
            }
          }, 5000);

          child.stdout?.on('data', (chunk) => {
            if (!signaled && String(chunk).includes(LOG_RENDERING_FRAME)) {
              signaled = true;
              child.kill(signal);
            }
          });
          child.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
          child.on('close', (code) => {
            clearTimeout(timer);
            assert.notStrictEqual(code, 0);
            assert.strictEqual(fs.existsSync(outputFile), false);
            resolve();
          });
        });
      };

      await assertSignalCleansUp('SIGTERM', 'sigterm-cleanup-out');
      await assertSignalCleansUp('SIGINT', 'sigint-cleanup-out');
    });
  }
);
