import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { getFixturePath } from './e2e.js';

const require = createRequire(import.meta.url);
export const tsxCliPath = require.resolve('tsx/cli');

// Match Playwright's local resource cap (1 worker) while bounding CI parallelism within Docker shm_size=2gb.
export const CLI_CONCURRENCY = process.env.CI
  ? Math.min(2, Math.max(1, os.availableParallelism()))
  : 1;

export const LOG_STARTING_CONVERSION = '🚀 Starting conversion:';
export const LOG_RENDERING_FRAME = '📸 Rendering frame';

export interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

let activeCliProcesses = 0;
const cliWaitQueue: Array<() => void> = [];

async function acquireCliSlot(): Promise<void> {
  if (activeCliProcesses < CLI_CONCURRENCY) {
    activeCliProcesses++;
    return;
  }
  await new Promise<void>((resolve) => cliWaitQueue.push(resolve));
}

function releaseCliSlot(): void {
  const next = cliWaitQueue.shift();
  if (next) {
    next();
  } else {
    activeCliProcesses--;
  }
}

export async function runCli(args: readonly string[]): Promise<CliResult> {
  await acquireCliSlot();
  try {
    return await new Promise<CliResult>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [tsxCliPath, 'src/index.ts', ...args],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            NODE_ENV: 'test',
          },
        }
      );

      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (chunk) => {
        stdout += String(chunk);
      });
      child.stderr?.on('data', (chunk) => {
        stderr += String(chunk);
      });
      child.on('error', reject);
      child.on('close', (status) => {
        resolve({ status, stdout, stderr });
      });
    });
  } finally {
    releaseCliSlot();
  }
}

export function getIsolatedCliPaths(
  baseOutDir: string,
  caseName: string,
  fixtureName: string,
  extension: string
) {
  const caseOutDir = path.join(baseOutDir, caseName);
  return {
    inputFile: getFixturePath(`${fixtureName}.svg`),
    outDir: caseOutDir,
    outputFile: path.join(caseOutDir, `${fixtureName}${extension}`),
  };
}

export async function renderFixtureToApng(
  baseOutDir: string,
  caseName: string,
  fixtureName: string,
  options: { duration: string; extraArgs?: string[] }
): Promise<{ outDir: string; outputFile: string }> {
  const { inputFile, outDir, outputFile } = getIsolatedCliPaths(
    baseOutDir,
    caseName,
    fixtureName,
    '.apng'
  );
  const res = await runCli([
    inputFile,
    '10',
    outDir,
    '-d',
    options.duration,
    '--format',
    'apng',
    ...(options.extraArgs ?? []),
    '--force',
  ]);
  assert.strictEqual(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(outputFile));
  return { outDir, outputFile };
}
