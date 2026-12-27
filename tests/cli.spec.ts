import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  OUTPUT_DIR_RELATIVE as outputDir,
  getFixturePath,
  getProbeMetadata,
  getFrameCount,
  hasAlphaStream,
  extractFrame,
  getPixelRGBA,
  isPixelTransparent,
} from './helpers/e2e.js';

const require = createRequire(import.meta.url);
const tsxCliPath = require.resolve('tsx/cli');

// Match Playwright's local resource cap (1 worker) while bounding CI parallelism within Docker shm_size=2gb.
const CLI_CONCURRENCY = process.env.CI
  ? Math.min(2, Math.max(1, os.availableParallelism()))
  : 1;

const LOG_STARTING_CONVERSION = '🚀 Starting conversion:';
const LOG_RENDERING_FRAME = '📸 Rendering frame';

interface CliResult {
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

async function runCli(
  args: string[],
  options: { env?: Record<string, string | undefined> } = {}
): Promise<CliResult> {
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
            ...options.env,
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

function getIsolatedPaths(
  caseName: string,
  fixtureName: string,
  extension = '.mp4'
) {
  const caseOutDir = path.join(outputDir, caseName);
  return {
    inputFile: getFixturePath(`${fixtureName}.svg`),
    outDir: caseOutDir,
    outputFile: path.join(caseOutDir, `${fixtureName}${extension}`),
  };
}

async function renderFixtureToApng(
  caseName: string,
  fixtureName: string,
  options: { duration?: string; fps?: string; extraArgs?: string[] } = {}
): Promise<{ outDir: string; outputFile: string }> {
  const { inputFile, outDir, outputFile } = getIsolatedPaths(
    caseName,
    fixtureName,
    '.apng'
  );
  const res = await runCli([
    inputFile,
    options.fps ?? '10',
    outDir,
    ...(options.duration ? ['-d', options.duration] : []),
    '--format',
    'apng',
    ...(options.extraArgs ?? []),
    '--force',
  ]);
  assert.strictEqual(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(outputFile));
  return { outDir, outputFile };
}

function sampleApngPixel(
  outDir: string,
  outputFile: string,
  frameName: string,
  timeSec: number,
  x: number,
  y: number
) {
  const framePath = path.join(outDir, frameName);
  extractFrame(outputFile, framePath, timeSec);
  return getPixelRGBA(framePath, x, y);
}

describe('CLI Functionality', { concurrency: 1 }, () => {
  before(() => {
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
  });

  after(() => {
    if (fs.existsSync(outputDir)) {
      fs.rmSync(outputDir, { recursive: true, force: true });
    }
  });

  describe('Version & Help', { concurrency: CLI_CONCURRENCY }, () => {
    test('should output version', async () => {
      const result = await runCli(['--version']);
      assert.match(result.stdout, /\d+\.\d+\.\d+/);
    });

    test('should document --no-sandbox option in --help', async () => {
      const result = await runCli(['--help']);
      assert.strictEqual(result.status, 0);
      assert.match(result.stdout, /--no-sandbox/);
    });
  });

  describe(
    'Machine Output (--quiet, --json)',
    { concurrency: CLI_CONCURRENCY },
    () => {
      test('should suppress progress logs when --quiet is passed', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'quiet',
          'loop-test'
        );
        const result = await runCli([
          inputFile,
          '10',
          outDir,
          '-d',
          '0.3',
          '--format',
          'mp4',
          '--quiet',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.strictEqual(result.stdout.includes(LOG_RENDERING_FRAME), false);
        assert.strictEqual(
          result.stdout.includes(LOG_STARTING_CONVERSION),
          false
        );
      });

      test('should output clean JSON when --json is passed', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'json',
          'loop-test'
        );
        const result = await runCli([
          inputFile,
          '10',
          outDir,
          '-d',
          '0.5',
          '--format',
          'mp4',
          '--json',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.strictEqual(result.stdout.includes(LOG_RENDERING_FRAME), false);
        assert.strictEqual(
          result.stdout.includes(LOG_STARTING_CONVERSION),
          false
        );

        const data = JSON.parse(result.stdout.trim());
        assert.strictEqual(data.success, true);
        assert.strictEqual(data.duration, 0.5);
        assert.strictEqual(data.fps, 10);
        assert.strictEqual(data.outputFile, outputFile);
      });
    }
  );

  describe('Duration Auto-Detection', { concurrency: CLI_CONCURRENCY }, () => {
    test('should auto-detect duration from loop-test.svg', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'auto-duration',
        'loop-test'
      );
      const result = await runCli([
        inputFile,
        '5',
        outDir,
        '--format',
        'mp4',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
    });

    test('should fail if no duration is provided and cannot detect', async () => {
      const { inputFile, outDir } = getIsolatedPaths(
        'no-duration',
        'font-test'
      );
      const result = await runCli([inputFile, '10', outDir, '--force']);
      assert.strictEqual(result.status, 1);
      assert.match(result.stderr, /Could not detect duration/);
    });
  });

  describe('Rendering', { concurrency: CLI_CONCURRENCY }, () => {
    test('should render font-test.svg into a valid webm file by default and output standard progress logs', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'default-webm',
        'font-test',
        '.webm'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '1',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
      assert.strictEqual(result.stdout.includes(LOG_STARTING_CONVERSION), true);
      assert.strictEqual(result.stdout.includes(LOG_RENDERING_FRAME), true);

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '500');
      assert.strictEqual(data.height, '300');
      assert.ok(parseFloat(data.duration) >= 1.0);
      assert.strictEqual(data['TAG:title'], undefined);
      assert.match(
        data['TAG:comment'] ?? data['TAG:COMMENT'],
        /^Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
      );
    });

    test('should render font-test.svg with explicit 1080p resolution', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'res-1080p',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--resolution',
        '1080p',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '1920');
      assert.strictEqual(data.height, '1080');
    });

    test('should render font-test.svg with custom formatted resolution (1080x1080)', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'res-1080x1080',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--resolution',
        '1080x1080',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '1080');
      assert.strictEqual(data.height, '1080');
    });

    test('should render font-test.svg with vertical resolution (1080x1920)', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'res-1080x1920',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--resolution',
        '1080x1920',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '1080');
      assert.strictEqual(data.height, '1920');
    });

    test('should render transparent-test.svg with explicit background color (blue)', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'bg-blue',
        'transparent-test'
      );
      const framePath = outputFile.replace(/\.[^.]+$/, '.png');

      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--bg-color',
        '#0000FF',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      assert.ok(
        extractFrame(outputFile, framePath),
        'Frame should be extracted'
      );
      const pixel = getPixelRGBA(framePath);
      assert.ok(
        pixel.b > 240 && pixel.r < 15 && pixel.g < 15,
        `Expected blue, got ${JSON.stringify(pixel)}`
      );
    });

    test('should render font-test.svg with explicit scale factor', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'scale-2',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--scale',
        '2.0',
        '--resolution',
        'original',
        '--force',
      ]);

      assert.strictEqual(
        result.status,
        0,
        `Process failed with stderr: ${result.stderr}`
      );
      assert.ok(fs.existsSync(outputFile));

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '1000');
      assert.strictEqual(data.height, '600');
    });

    test('should render transparent-test.svg with transparent background and alpha channel', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'transparent-webm',
        'transparent-test',
        '.webm'
      );
      const result = await runCli([
        inputFile,
        '6',
        outDir,
        '-d',
        '2',
        '--transparent',
        '--force',
      ]);

      assert.strictEqual(
        result.status,
        0,
        `Process failed with stderr: ${result.stderr}`
      );
      assert.ok(fs.existsSync(outputFile));

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '500');
      assert.strictEqual(data.height, '300');
      assert.ok(parseFloat(data.duration) >= 2.0);
      assert.strictEqual(data['TAG:alpha_mode'], '1');
    });

    test('should render font-test.svg with custom metadata', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'metadata-mp4',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--metadata',
        'title=Custom Title',
        'comment=Test Comment',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data['TAG:title'], 'Custom Title');
      assert.match(
        data['TAG:comment'] ?? data['TAG:COMMENT'],
        /^Test Comment \| Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
      );
    });

    test('should render font-test.svg to animated GIF with custom metadata', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'metadata-gif',
        'font-test',
        '.gif'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'gif',
        '--metadata',
        'title=GIF Title',
        'comment=GIF Comment',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data['TAG:title'], 'GIF Title');
      assert.match(
        data['TAG:comment'],
        /^GIF Comment \| Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
      );
    });

    test('should render transparent-test.svg to transparent animated GIF', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'transparent-gif',
        'transparent-test',
        '.gif'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'gif',
        '--transparent',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data.width, '500');
      assert.strictEqual(data.height, '300');
    });

    test('should render transparent-loop-test.svg to transparent animated GIF with color keying', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'color-key-gif',
        'transparent-loop-test',
        '.gif'
      );
      const framePath = path.join(outDir, 'transparent-loop-test-frame.png');

      const result = await runCli([
        inputFile,
        '12',
        outDir,
        '-d',
        '1',
        '--format',
        'gif',
        '--transparent',
        '--bg-color',
        '#FF0000',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      assert.ok(
        extractFrame(outputFile, framePath),
        'Frame should be extracted'
      );
      const outerPixel = getPixelRGBA(framePath, 10, 10);
      assert.strictEqual(outerPixel.a, 0, 'Outer pixel should be transparent');

      const centerPixel = getPixelRGBA(framePath, 50, 50);
      assert.strictEqual(centerPixel.a, 255, 'Center pixel should be opaque');

      const midFrameBefore = getPixelRGBA(framePath, 185, 50);
      assert.strictEqual(
        midFrameBefore.a,
        0,
        'Target position (185,50) should initially be transparent'
      );

      // Edge pixel should be matted with red keying color (r higher than center pixel r)
      const edgePixel = getPixelRGBA(framePath, 69, 50);
      assert.ok(
        edgePixel.r > centerPixel.r,
        `Edge pixel red (${edgePixel.r}) should be greater than center pixel red (${centerPixel.r}) due to red keying`
      );

      // Verify SMIL animation progresses over time (circle cx moves from 50 to ~185 by t=0.9s)
      const laterFramePath = path.join(
        outDir,
        'transparent-loop-test-frame-later.png'
      );
      assert.ok(
        extractFrame(outputFile, laterFramePath, 0.9),
        'Later frame should be extracted'
      );
      assert.strictEqual(
        getPixelRGBA(laterFramePath, 50, 50).a,
        0,
        'Initial center (50,50) should become transparent as circle moves right'
      );
      assert.strictEqual(
        getPixelRGBA(laterFramePath, 185, 50).a,
        255,
        'Circle should reach (185,50) at t=0.9s'
      );
    });

    test('should default transparent GIF edge matting to #ffffff when --bg-color is omitted', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'default-matte-gif',
        'transparent-loop-test',
        '.gif'
      );
      const framePath = path.join(outDir, 'transparent-loop-test-frame.png');

      const result = await runCli([
        inputFile,
        '12',
        outDir,
        '-d',
        '0.5',
        '--format',
        'gif',
        '--transparent',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
      assert.ok(extractFrame(outputFile, framePath));

      const outerPixel = getPixelRGBA(framePath, 10, 10);
      assert.strictEqual(outerPixel.a, 0, 'Outer pixel should be transparent');

      const centerPixel = getPixelRGBA(framePath, 50, 50);
      assert.strictEqual(centerPixel.a, 255, 'Center pixel should be opaque');

      const edgePixel = getPixelRGBA(framePath, 69, 50);
      assert.strictEqual(edgePixel.a, 255, 'Inner edge pixel should be opaque');
      assert.ok(
        edgePixel.r > centerPixel.r && edgePixel.g > centerPixel.g,
        `Edge pixel (${edgePixel.r},${edgePixel.g},${edgePixel.b}) should blend toward #ffffff compared to center (${centerPixel.r},${centerPixel.g},${centerPixel.b})`
      );
    });

    test('should support short 3-digit hex --bg-color (#f00) and reject non-hex or translucent matte colors for transparent GIF', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'short-hex-matte-gif',
        'transparent-loop-test',
        '.gif'
      );
      const framePath = path.join(outDir, 'transparent-loop-test-frame.png');

      const result = await runCli([
        inputFile,
        '12',
        outDir,
        '-d',
        '0.5',
        '--format',
        'gif',
        '--transparent',
        '--bg-color',
        '#f00',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));
      assert.ok(extractFrame(outputFile, framePath));

      const outerPixel = getPixelRGBA(framePath, 10, 10);
      assert.strictEqual(outerPixel.a, 0, 'Outer pixel should be transparent');

      const centerPixel = getPixelRGBA(framePath, 50, 50);
      const edgePixel = getPixelRGBA(framePath, 69, 50);
      assert.ok(
        edgePixel.r > centerPixel.r,
        `Edge pixel r (${edgePixel.r}) should increase toward #f00 compared to center (${centerPixel.r})`
      );

      const nonHexRes = await runCli([
        inputFile,
        '12',
        outDir,
        '-d',
        '0.5',
        '--format',
        'gif',
        '--transparent',
        '--bg-color',
        'rgb(255, 0, 0)',
        '--force',
      ]);
      assert.notStrictEqual(nonHexRes.status, 0);

      const translucentRes = await runCli([
        inputFile,
        '12',
        outDir,
        '-d',
        '0.5',
        '--format',
        'gif',
        '--transparent',
        '--bg-color',
        '#ff000080',
        '--force',
      ]);
      assert.notStrictEqual(translucentRes.status, 0);
    });

    test('should render font-test.svg to animated PNG (aPNG) with custom metadata', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'metadata-apng',
        'font-test',
        '.apng'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'apng',
        '--metadata',
        'title=aPNG Title',
        'comment=aPNG Comment',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      const data = getProbeMetadata(outputFile);
      assert.strictEqual(data['TAG:title'], 'aPNG Title');
      assert.match(
        data['TAG:description'],
        /^aPNG Comment \| Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
      );
    });

    test('should fail when an invalid format is specified', async () => {
      const { inputFile, outDir } = getIsolatedPaths(
        'invalid-format',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'invalidformat',
        '--force',
      ]);
      assert.strictEqual(result.status, 1);
      assert.match(result.stderr, /Invalid format "invalidformat"/);
    });

    test('should fail when an invalid --ffmpeg-path is specified', async () => {
      const { inputFile, outDir } = getIsolatedPaths(
        'invalid-ffmpeg',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--ffmpeg-path',
        '/non/existent/ffmpeg/binary',
        '--force',
      ]);
      assert.strictEqual(result.status, 1);
      assert.match(
        result.stderr,
        /Configured FFmpeg path not found or not executable/
      );
    });

    test('should fail when transparent is used with a format without alpha support (e.g. mp4)', async () => {
      const { inputFile, outDir } = getIsolatedPaths(
        'invalid-transparent-mp4',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--format',
        'mp4',
        '--transparent',
        '--force',
      ]);
      assert.strictEqual(result.status, 1);
      assert.match(result.stderr, /Format "mp4" does not support transparency/);
    });

    test('should fail when resolution format is invalid', async () => {
      const { inputFile, outDir } = getIsolatedPaths(
        'invalid-resolution',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '10',
        outDir,
        '-d',
        '0.3',
        '--resolution',
        'invalid_res',
        '--force',
      ]);
      assert.strictEqual(result.status, 1);
      assert.match(result.stderr, /Invalid resolution option "invalid_res"/);
    });

    test('should not write intermediate PNG frame files to disk by default', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'no-keep-test',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '6',
        outDir,
        '-d',
        '0.5',
        '--format',
        'mp4',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      const files = fs.readdirSync(outDir);
      const pngFiles = files.filter((f) => f.endsWith('.png'));
      assert.strictEqual(
        pngFiles.length,
        0,
        `Expected 0 PNG frame files on disk, but found: ${pngFiles.join(', ')}`
      );
    });

    test('should write intermediate PNG frame files to disk when --keep-frames is passed', async () => {
      const { inputFile, outDir, outputFile } = getIsolatedPaths(
        'keep-test',
        'font-test'
      );
      const result = await runCli([
        inputFile,
        '6',
        outDir,
        '-d',
        '0.5',
        '--format',
        'mp4',
        '--keep-frames',
        '--force',
      ]);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(outputFile));

      const files = fs.readdirSync(outDir);
      const pngFiles = files.filter((f) => /^\d+\.png$/.test(f));
      assert.strictEqual(
        pngFiles.length,
        3,
        `Expected 3 PNG frame files on disk, but found ${pngFiles.length}`
      );
    });
  });

  describe(
    'Encoding Quality & Bitrate Controls (--bitrate, --crf, --quality)',
    { concurrency: CLI_CONCURRENCY },
    () => {
      test('should pass validation and encode with custom bitrate and crf', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'bitrate-crf',
          'loop-test',
          '.webm'
        );
        const result = await runCli([
          inputFile,
          '6',
          outDir,
          '-d',
          '0.5',
          '--bitrate',
          '2M',
          '--crf',
          '22',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.ok(result.stdout.includes('Bitrate: 2M'));
        assert.ok(result.stdout.includes('CRF: 22'));
      });

      test('should fail when given invalid bitrate', async () => {
        const { inputFile, outDir } = getIsolatedPaths(
          'invalid-bitrate',
          'loop-test'
        );
        const result = await runCli([
          inputFile,
          '6',
          outDir,
          '-d',
          '0.5',
          '--bitrate',
          'invalid_bitrate',
          '--force',
        ]);
        assert.notStrictEqual(result.status, 0);
        assert.match(result.stderr, /Invalid bitrate format/);
      });

      test('should fail when given out of bounds crf', async () => {
        const { inputFile, outDir } = getIsolatedPaths(
          'invalid-crf',
          'loop-test'
        );
        const result = await runCli([
          inputFile,
          '6',
          outDir,
          '-d',
          '0.5',
          '--crf',
          '99',
          '--force',
        ]);
        assert.notStrictEqual(result.status, 0);
        assert.match(
          result.stderr,
          /CRF value must be a number between 0 and 63/
        );
      });

      test('should encode GIF with quality parameter', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'gif-quality',
          'loop-test',
          '.gif'
        );
        const result = await runCli([
          inputFile,
          '6',
          outDir,
          '-d',
          '0.5',
          '--format',
          'gif',
          '--quality',
          '60',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.ok(result.stdout.includes('Quality: 60'));
      });

      test('should encode GIF with --no-loop flag', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'gif-no-loop',
          'loop-test',
          '.gif'
        );
        const result = await runCli([
          inputFile,
          '6',
          outDir,
          '-d',
          '0.5',
          '--format',
          'gif',
          '--no-loop',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.ok(result.stdout.includes('Loop: disabled'));
      });

      test('should encode aPNG with --loop parameter', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'apng-loop',
          'loop-test',
          '.apng'
        );
        const result = await runCli([
          inputFile,
          '6',
          outDir,
          '-d',
          '0.5',
          '--format',
          'apng',
          '--loop',
          '1',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.ok(result.stdout.includes('Loop: 1'));
      });

      test('should render transparent-loop-test.svg to transparent animated WebP with metadata, loop control, and alpha', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'webp-transparent',
          'transparent-loop-test',
          '.webp'
        );
        const framePath = path.join(
          outDir,
          'transparent-loop-test-webp-frame.png'
        );
        const result = await runCli([
          inputFile,
          '10',
          outDir,
          '-d',
          '0.5',
          '--format',
          'webp',
          '--transparent',
          '--quality',
          '85',
          '--no-loop',
          '--metadata',
          'title=WebP Title',
          'comment=WebP Comment',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.strictEqual(getFrameCount(outputFile), 5);
        assert.strictEqual(hasAlphaStream(outputFile), true);

        const meta = getProbeMetadata(outputFile);
        assert.strictEqual(meta.loop, '1');
        assert.strictEqual(meta['TAG:title'], 'WebP Title');
        assert.match(
          meta['TAG:comment'],
          /^WebP Comment \| Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
        );

        assert.ok(
          extractFrame(outputFile, framePath),
          'WebP frame should be extracted'
        );
        assert.strictEqual(
          getPixelRGBA(framePath, 10, 10).a,
          0,
          'Outer pixel should be transparent in animated WebP'
        );
        assert.ok(
          getPixelRGBA(framePath, 50, 50).a > 240,
          'Center pixel should be opaque in animated WebP'
        );
      });

      test('should render transparent-loop-test.svg to lossless animated WebP (--quality 100)', async () => {
        const { inputFile, outDir, outputFile } = getIsolatedPaths(
          'webp-lossless',
          'transparent-loop-test',
          '.webp'
        );
        const result = await runCli([
          inputFile,
          '10',
          outDir,
          '-d',
          '0.5',
          '--format',
          'webp',
          '--transparent',
          '--quality',
          '100',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));
        assert.strictEqual(getFrameCount(outputFile), 5);
        assert.strictEqual(hasAlphaStream(outputFile), true);
        const meta = getProbeMetadata(outputFile);
        assert.strictEqual(meta.loop, '0');
      });

      test('should convert Lottie (.json) to MP4 with auto-detected duration, scaled viewport, and Lottie attribution', async () => {
        const lottieFixture = getFixturePath('lottie-dot.json');
        const outDir = path.join(outputDir, 'lottie-mp4');
        const outputFile = path.join(outDir, 'lottie-dot.mp4');
        const result = await runCli([
          lottieFixture,
          '10',
          outDir,
          '--format',
          'mp4',
          '--scale',
          '2',
          '--metadata',
          'title=Lottie Dot',
          '--force',
        ]);
        assert.strictEqual(result.status, 0, result.stderr);
        assert.ok(fs.existsSync(outputFile));

        const data = getProbeMetadata(outputFile);
        assert.strictEqual(Number(data.width), 400);
        assert.strictEqual(Number(data.height), 400);
        assert.strictEqual(data['TAG:title'], 'Lottie Dot');
        assert.match(
          data['TAG:comment'],
          /^Converted from Lottie JSON by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
        );

        // Verify actual rendered non-blank pixels & progression: dot expands from radius 40 -> 80 over 1s
        const framePath = path.join(outDir, 'lottie-dot-frame-start.png');
        extractFrame(outputFile, framePath, 0);
        const center = getPixelRGBA(framePath, 200, 200);
        assert.ok(
          center.b > 180 && center.b > center.r + 80,
          `Expected blue dot pixel at center (200,200), got rgba(${center.r},${center.g},${center.b},${center.a})`
        );
        const outerStart = getPixelRGBA(framePath, 260, 200);
        assert.ok(
          outerStart.b - outerStart.r < 30,
          `Expected (260,200) to be neutral background at t=0, got rgba(${outerStart.r},${outerStart.g},${outerStart.b},${outerStart.a})`
        );

        const laterFramePath = path.join(outDir, 'lottie-dot-frame-end.png');
        extractFrame(outputFile, laterFramePath, 0.8);
        const outerLater = getPixelRGBA(laterFramePath, 260, 200);
        assert.ok(
          outerLater.b > 180 && outerLater.b > outerLater.r + 80,
          `Expected expanding dot to cover (260,200) by t=0.8s, got rgba(${outerLater.r},${outerLater.g},${outerLater.b},${outerLater.a})`
        );
      });

      test('should reject Lottie (.json) files with external asset URLs (SSRF guardrail)', async () => {
        const maliciousPath = getFixturePath('lottie-ssrf-external.json');
        const outDir = path.join(outputDir, 'lottie-ssrf');

        const result = await runCli([maliciousPath, '10', outDir, '--force']);
        assert.strictEqual(result.status, 1);
        assert.match(result.stderr, /blocked for security reasons/i);
      });

      test('should convert dotLottie (.lottie) and Telegram sticker (.tgs) to MP4 with distinct format attribution and progression', async () => {
        const dotLottieInput = getFixturePath('lottie-dot.lottie');
        const tgsInput = getFixturePath('lottie-dot.tgs');
        const dotOutDir = path.join(outputDir, 'dotlottie-out');
        const tgsOutDir = path.join(outputDir, 'tgs-out');
        const gifOutDir = path.join(outputDir, 'dotlottie-gif-out');

        const [dotRes, tgsRes, gifRes] = await Promise.all([
          runCli([
            dotLottieInput,
            '10',
            dotOutDir,
            '--format',
            'mp4',
            '--force',
          ]),
          runCli([tgsInput, '10', tgsOutDir, '--format', 'mp4', '--force']),
          // Verify transparent GIF + --bg-color color-keyed compositing works under LottieCLIStrategy strict CSP (no unsafe-eval)
          runCli([
            dotLottieInput,
            '10',
            gifOutDir,
            '--format',
            'gif',
            '--transparent',
            '--bg-color',
            '#ffffff',
            '--force',
          ]),
        ]);

        assert.strictEqual(dotRes.status, 0, dotRes.stderr);
        const dotOutFile = path.join(dotOutDir, 'lottie-dot.mp4');
        assert.ok(fs.existsSync(dotOutFile));
        const dotMeta = getProbeMetadata(dotOutFile);
        assert.match(dotMeta['TAG:comment'], /^Converted from dotLottie by/);
        const dotFrameEnd = path.join(dotOutDir, 'frame-end.png');
        extractFrame(dotOutFile, dotFrameEnd, 0.8);
        const dotPx = getPixelRGBA(dotFrameEnd, 130, 100);
        assert.ok(dotPx.b > 180 && dotPx.b > dotPx.r + 80);

        assert.strictEqual(tgsRes.status, 0, tgsRes.stderr);
        const tgsOutFile = path.join(tgsOutDir, 'lottie-dot.mp4');
        assert.ok(fs.existsSync(tgsOutFile));
        const tgsMeta = getProbeMetadata(tgsOutFile);
        assert.match(tgsMeta['TAG:comment'], /^Converted from TGS by/);

        assert.strictEqual(gifRes.status, 0, gifRes.stderr);
        assert.ok(fs.existsSync(path.join(gifOutDir, 'lottie-dot.gif')));
      });

      test('should render transparent MOV with ProRes 4444 alpha and opaque MOV with libx264 yuv420p', async () => {
        const { inputFile } = getIsolatedPaths(
          'mov-base',
          'transparent-loop-test'
        );
        const transDir = path.join(outputDir, 'mov-transparent');
        const opaqueDir = path.join(outputDir, 'mov-opaque');

        const [transRes, opaqueRes] = await Promise.all([
          runCli([
            inputFile,
            '10',
            transDir,
            '-d',
            '0.5',
            '--format',
            'mov',
            '--transparent',
            '--force',
          ]),
          runCli([
            inputFile,
            '10',
            opaqueDir,
            '-d',
            '0.5',
            '--format',
            'mov',
            '--bg-color',
            '#ff0000',
            '--force',
          ]),
        ]);

        assert.strictEqual(transRes.status, 0, transRes.stderr);
        const transFile = path.join(transDir, 'transparent-loop-test.mov');
        assert.ok(fs.existsSync(transFile));

        const transMeta = getProbeMetadata(transFile);
        assert.strictEqual(transMeta.codec_name, 'prores');
        assert.match(transMeta.pix_fmt, /^yuva444p(10|12)le$/);
        assert.strictEqual(hasAlphaStream(transFile), true);

        const transFrame = path.join(transDir, 'frame.png');
        extractFrame(transFile, transFrame);
        assert.strictEqual(isPixelTransparent(transFrame, 10, 10), true);

        assert.strictEqual(opaqueRes.status, 0, opaqueRes.stderr);
        const opaqueFile = path.join(opaqueDir, 'transparent-loop-test.mov');
        assert.ok(fs.existsSync(opaqueFile));

        const opaqueMeta = getProbeMetadata(opaqueFile);
        assert.strictEqual(opaqueMeta.codec_name, 'h264');
        assert.strictEqual(opaqueMeta.pix_fmt, 'yuv420p');
        assert.strictEqual(hasAlphaStream(opaqueFile), false);

        const opaqueFrame = path.join(opaqueDir, 'frame.png');
        extractFrame(opaqueFile, opaqueFrame);
        const px = getPixelRGBA(opaqueFrame, 10, 10);
        assert.ok(px.r > 240 && px.g < 15 && px.b < 15 && px.a === 255);
      });

      test('should normalize odd SVG viewBox dimensions with zero attributes to even MP4 yuv420p dimensions', async () => {
        const {
          inputFile: oddSvgPath,
          outDir: oddOutDir,
          outputFile: mp4File,
        } = getIsolatedPaths('odd-viewbox-out', 'odd-viewbox', '.mp4');

        const res = await runCli([
          oddSvgPath,
          '10',
          oddOutDir,
          '-d',
          '0.3',
          '--format',
          'mp4',
          '--force',
        ]);
        assert.strictEqual(res.status, 0, res.stderr);
        assert.ok(fs.existsSync(mp4File));
        const meta = getProbeMetadata(mp4File);
        assert.strictEqual(meta.width, '100');
        assert.strictEqual(meta.height, '100');
      });

      test('should preserve nested <svg> size inside <foreignObject> and avoid stretching root rules', async () => {
        const {
          inputFile: nestedSvgPath,
          outDir: nestedOutDir,
          outputFile: outFile,
        } = getIsolatedPaths('nested-fo-out', 'nested-foreignobject', '.apng');

        const res = await runCli([
          nestedSvgPath,
          '10',
          nestedOutDir,
          '-d',
          '0.5',
          '--format',
          'apng',
          '--force',
        ]);
        assert.strictEqual(res.status, 0, res.stderr);
        assert.ok(fs.existsSync(outFile));

        const startFrame = path.join(nestedOutDir, 'start.png');
        extractFrame(outFile, startFrame, 0);

        // Inside the 30x30 nested SVG (at 25, 25): red at t=0
        const inside = getPixelRGBA(startFrame, 25, 25);
        assert.ok(inside.r > 200 && inside.g < 50 && inside.b < 50);

        // Outside the 30x30 nested SVG (at 90, 90) but inside foreignObject: must stay blue background
        const outside = getPixelRGBA(startFrame, 90, 90);
        assert.ok(outside.b > 200 && outside.r < 50 && outside.g < 50);

        // Midpoint/end check: nested SVG animates fill red -> green while outer stays blue
        const endFrame = path.join(nestedOutDir, 'end.png');
        extractFrame(outFile, endFrame, 0.4);
        const insideEnd = getPixelRGBA(endFrame, 25, 25);
        assert.ok(insideEnd.g > insideEnd.r);
        const outsideEnd = getPixelRGBA(endFrame, 90, 90);
        assert.ok(outsideEnd.b > 200 && outsideEnd.r < 50 && outsideEnd.g < 50);
      });

      test('should auto-detect duration from nested @media/@supports CSS rules using var(--dur)', async () => {
        const { inputFile: cssSvgPath, outDir: cssOutDir } = getIsolatedPaths(
          'nested-css-var-out',
          'nested-css-var',
          '.apng'
        );

        const res = await runCli([
          cssSvgPath,
          '10',
          cssOutDir,
          '--format',
          'apng',
          '--json',
          '--force',
        ]);
        assert.strictEqual(res.status, 0, res.stderr);
        const parsed = JSON.parse(res.stdout.trim());
        assert.strictEqual(parsed.duration, 1.2);
        assert.ok(fs.existsSync(parsed.outputFile));
      });

      test('should block infinite JS loops, onload handlers, meta-refresh, and DOCTYPE leakage under strict CLI SVG CSP', async () => {
        const { outDir, outputFile } = await renderFixtureToApng(
          'svg-csp-hardening-out',
          'svg-csp-hardening',
          { duration: '0.2' }
        );
        const pixel = sampleApngPixel(
          outDir,
          outputFile,
          'frame.png',
          0,
          50,
          50
        );
        assert.ok(
          pixel.g > 200 && pixel.r < 50 && pixel.b < 50,
          `Expected green pixel (scripts & meta-refresh blocked), got ${JSON.stringify(pixel)}`
        );
      });

      test('should block SVG scripts by default and execute them only when --allow-scripts is passed locally', async () => {
        const defaultOut = await renderFixtureToApng(
          'svg-script-default-out',
          'svg-script-optin',
          { duration: '0.2' }
        );
        const defaultPixel = sampleApngPixel(
          defaultOut.outDir,
          defaultOut.outputFile,
          'frame.png',
          0,
          50,
          50
        );
        assert.ok(
          defaultPixel.r > 200 && defaultPixel.g < 50,
          `Expected red pixel when scripts disabled, got ${JSON.stringify(defaultPixel)}`
        );

        const optInOut = await renderFixtureToApng(
          'svg-script-optin-out',
          'svg-script-optin',
          { duration: '0.2', extraArgs: ['--allow-scripts'] }
        );
        const optInPixel = sampleApngPixel(
          optInOut.outDir,
          optInOut.outputFile,
          'frame.png',
          0,
          50,
          50
        );
        assert.ok(
          optInPixel.g > 200 && optInPixel.r < 50,
          `Expected green pixel when --allow-scripts is enabled, got ${JSON.stringify(optInPixel)}`
        );
      });

      test('should preserve CSS/SMIL frame seeking and data: @font-face rendering under strict script-src none CSP', async () => {
        const smilOut = await renderFixtureToApng(
          'smil-css-csp-out',
          'smil-css-resilience',
          { duration: '1' }
        );
        assert.ok(
          sampleApngPixel(
            smilOut.outDir,
            smilOut.outputFile,
            'start.png',
            0,
            30,
            30
          ).r > 200
        );
        assert.ok(
          sampleApngPixel(
            smilOut.outDir,
            smilOut.outputFile,
            'end.png',
            0.9,
            170,
            30
          ).r > 200
        );
        assert.ok(
          sampleApngPixel(
            smilOut.outDir,
            smilOut.outputFile,
            'start.png',
            0,
            30,
            75
          ).g > 200
        );
        assert.ok(
          sampleApngPixel(
            smilOut.outDir,
            smilOut.outputFile,
            'end.png',
            0.9,
            170,
            75
          ).g > 200
        );

        await renderFixtureToApng('font-face-csp-out', 'font-face-preserve', {
          duration: '0.5',
        });
      });

      test('should support explicit --no-sandbox flag and clean up partial output on SIGTERM and SIGINT', async () => {
        const noSandboxOut = await renderFixtureToApng(
          'no-sandbox-flag-out',
          'loop-test',
          { duration: '0.2', extraArgs: ['--no-sandbox'] }
        );
        assert.ok(fs.existsSync(noSandboxOut.outputFile));

        const assertSignalCleansUp = async (
          signal: 'SIGTERM' | 'SIGINT',
          caseName: string
        ) => {
          const { inputFile, outDir, outputFile } = getIsolatedPaths(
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
});
