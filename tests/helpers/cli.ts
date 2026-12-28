import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { FormatId } from '../../shared/formatCapabilities.js';
import {
  OUTPUT_DIR_RELATIVE,
  extractFrame,
  getFixturePath,
  getPixelRGBA,
  getProbeMetadata,
} from './e2e.js';

export function getSuiteOutputDir(suiteName: string): string {
  return path.join(OUTPUT_DIR_RELATIVE, suiteName);
}

export function cleanSuiteOutputDir(suiteOutDir: string): void {
  if (fs.existsSync(suiteOutDir)) {
    fs.rmSync(suiteOutDir, { recursive: true, force: true });
  }
}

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

export interface CliInvocationOptions {
  baseOutDir: string;
  caseName: string;
  fixture: string;
  fps: string;
  duration?: string;
  format?: FormatId;
  extraArgs?: readonly string[];
}

export interface RenderedCliOutput {
  result: CliResult;
  inputFile: string;
  outDir: string;
  outputFile: string;
}

export interface ProbedCliOutput extends RenderedCliOutput {
  metadata: Record<string, string>;
}

export interface CliFailureOptions extends CliInvocationOptions {
  expectedStderr: RegExp;
  expectedStatus?: number;
}

export interface SampledFrame {
  framePath: string;
  at: (x: number, y: number) => ReturnType<typeof getPixelRGBA>;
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
  fixture: string,
  extension: string
) {
  const fixtureFile = path.extname(fixture) ? fixture : `${fixture}.svg`;
  const baseName = path.parse(fixtureFile).name;
  const caseOutDir = path.join(baseOutDir, caseName);
  return {
    inputFile: getFixturePath(fixtureFile),
    outDir: caseOutDir,
    outputFile: path.join(caseOutDir, `${baseName}${extension}`),
  };
}

export function buildCliRenderArgs(
  inputFile: string,
  outDir: string,
  options: Pick<
    CliInvocationOptions,
    'fps' | 'duration' | 'format' | 'extraArgs'
  >
): string[] {
  return [
    inputFile,
    options.fps,
    outDir,
    ...(options.duration ? ['-d', options.duration] : []),
    ...(options.format ? ['--format', options.format] : []),
    ...(options.extraArgs ?? []),
    '--force',
  ];
}

export async function renderFixture(
  options: CliInvocationOptions
): Promise<RenderedCliOutput> {
  const extension = `.${options.format ?? 'webm'}`;
  const { inputFile, outDir, outputFile } = getIsolatedCliPaths(
    options.baseOutDir,
    options.caseName,
    options.fixture,
    extension
  );
  const args = buildCliRenderArgs(inputFile, outDir, options);
  const result = await runCli(args);
  assert.strictEqual(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(outputFile), `Expected output file: ${outputFile}`);
  return { result, inputFile, outDir, outputFile };
}

export async function renderAndProbe(
  options: CliInvocationOptions
): Promise<ProbedCliOutput> {
  const rendered = await renderFixture(options);
  return {
    ...rendered,
    metadata: getProbeMetadata(rendered.outputFile),
  };
}

export async function renderFixtureToApng(
  baseOutDir: string,
  caseName: string,
  fixtureName: string,
  options: { duration: string; extraArgs?: string[] }
): Promise<{ outDir: string; outputFile: string }> {
  const { outDir, outputFile } = await renderFixture({
    baseOutDir,
    caseName,
    fixture: fixtureName,
    fps: '10',
    duration: options.duration,
    format: 'apng',
    extraArgs: options.extraArgs,
  });
  return { outDir, outputFile };
}

export function sampleFramePixels(
  outDir: string,
  outputFile: string,
  frameName: string,
  timeSec?: number
): SampledFrame {
  const framePath = path.join(outDir, frameName);
  assert.ok(
    extractFrame(outputFile, framePath, timeSec),
    `Frame should be extracted to ${framePath}`
  );
  return {
    framePath,
    at: (x: number, y: number) => getPixelRGBA(framePath, x, y),
  };
}

export function sampleRenderedPixel(
  outDir: string,
  outputFile: string,
  frameName: string,
  x: number,
  y: number,
  timeSec?: number
) {
  return sampleFramePixels(outDir, outputFile, frameName, timeSec).at(x, y);
}

export async function assertCliFailure(
  options: CliFailureOptions
): Promise<CliResult> {
  const extension = `.${options.format ?? 'mp4'}`;
  const { inputFile, outDir } = getIsolatedCliPaths(
    options.baseOutDir,
    options.caseName,
    options.fixture,
    extension
  );
  const args = buildCliRenderArgs(inputFile, outDir, options);
  const result = await runCli(args);
  if (options.expectedStatus !== undefined) {
    assert.strictEqual(result.status, options.expectedStatus, result.stderr);
  } else {
    assert.ok(
      result.status !== null && result.status !== 0,
      `Expected non-zero exit status, got ${String(result.status)}`
    );
  }
  assert.match(result.stderr, options.expectedStderr);
  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildAttributionRegex(
  inputLabel: string,
  commentPrefix?: string
): RegExp {
  const prefix = commentPrefix ? `${escapeRegExp(commentPrefix)} \\| ` : '';
  return new RegExp(
    `^${prefix}Converted from ${escapeRegExp(inputLabel)} by svg-to-video v\\d+\\.\\d+\\.\\d+ \\(https://gehdoc\\.github\\.io/svg-to-video/\\)$`
  );
}

export function expectAttributionComment(
  metadata: Record<string, string>,
  inputLabel: string,
  commentPrefix?: string
): void {
  const actual =
    metadata['TAG:comment'] ??
    metadata['TAG:COMMENT'] ??
    metadata['TAG:description'] ??
    '';
  assert.match(actual, buildAttributionRegex(inputLabel, commentPrefix));
}
