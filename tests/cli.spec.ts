import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  CLI_CONCURRENCY,
  LOG_RENDERING_FRAME,
  LOG_STARTING_CONVERSION,
  assertCliFailure,
  cleanSuiteOutputDir,
  getIsolatedCliPaths,
  getSuiteOutputDir,
  renderAndProbe,
  renderFixture,
  runCli,
} from './helpers/cli.js';

const suiteOutDir = getSuiteOutputDir('cli');

describe('CLI Core, Validation & Dimensions', { concurrency: 1 }, () => {
  before(() => {
    fs.mkdirSync(suiteOutDir, { recursive: true });
  });

  after(() => {
    cleanSuiteOutputDir(suiteOutDir);
  });

  describe('Version & Help', { concurrency: CLI_CONCURRENCY }, () => {
    test('should output version', async () => {
      const result = await runCli(['--version']);
      assert.strictEqual(result.status, 0, result.stderr);
      assert.match(result.stdout, /\d+\.\d+\.\d+/);
    });
  });

  describe(
    'Machine Output (--quiet, --json)',
    { concurrency: CLI_CONCURRENCY },
    () => {
      test('should suppress progress logs when --quiet is passed', async () => {
        const { result } = await renderFixture({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'quiet',
          fixture: 'loop-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--quiet'],
        });
        assert.strictEqual(result.stdout.includes(LOG_RENDERING_FRAME), false);
        assert.strictEqual(
          result.stdout.includes(LOG_STARTING_CONVERSION),
          false
        );
      });

      test('should output clean JSON when --json is passed', async () => {
        const { result, outputFile } = await renderFixture({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'json',
          fixture: 'loop-test.svg',
          fps: '10',
          duration: '0.5',
          format: 'mp4',
          extraArgs: ['--json'],
        });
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
      await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'auto-duration',
        fixture: 'loop-test.svg',
        fps: '5',
        format: 'mp4',
      });
    });

    test('should auto-detect duration from nested @media/@supports CSS rules using var(--dur)', async () => {
      const { result } = await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'nested-css-var-out',
        fixture: 'nested-css-var.svg',
        fps: '10',
        format: 'apng',
        extraArgs: ['--json'],
      });
      const parsed = JSON.parse(result.stdout.trim());
      assert.strictEqual(parsed.duration, 1.2);
      assert.ok(fs.existsSync(parsed.outputFile));
    });

    test('should fail if no duration is provided and cannot detect', async () => {
      await assertCliFailure({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'no-duration',
        fixture: 'font-test.svg',
        fps: '10',
        expectedStatus: 1,
        expectedStderr: /Could not detect duration/,
      });
    });
  });

  describe(
    'Resolution, Scaling & Frame Files',
    { concurrency: CLI_CONCURRENCY },
    () => {
      test('should render font-test.svg with explicit 1080p proportional resolution', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'res-1080p',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--resolution', '1080p'],
        });
        assert.strictEqual(metadata.width, '1800');
        assert.strictEqual(metadata.height, '1080');
      });

      test('should render font-test.svg with explicit 1920x1080 custom resolution', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'res-1920x1080',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--resolution', '1920x1080'],
        });
        assert.strictEqual(metadata.width, '1920');
        assert.strictEqual(metadata.height, '1080');
      });

      test('should render font-test.svg with custom formatted resolution (1080x1080)', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'res-1080x1080',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--resolution', '1080x1080'],
        });
        assert.strictEqual(metadata.width, '1080');
        assert.strictEqual(metadata.height, '1080');
      });

      test('should render font-test.svg with vertical resolution (1080x1920)', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'res-1080x1920',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--resolution', '1080x1920'],
        });
        assert.strictEqual(metadata.width, '1080');
        assert.strictEqual(metadata.height, '1920');
      });

      test('should render font-test.svg with explicit scale factor', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'scale-2',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--scale', '2.0', '--resolution', 'original'],
        });
        assert.strictEqual(metadata.width, '1000');
        assert.strictEqual(metadata.height, '600');
      });

      test('should normalize odd SVG viewBox dimensions with zero attributes to even MP4 yuv420p dimensions', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'odd-viewbox-out',
          fixture: 'odd-viewbox.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
        });
        assert.strictEqual(metadata.width, '100');
        assert.strictEqual(metadata.height, '100');
      });

      test('should not write intermediate PNG frame files to disk by default', async () => {
        const { outDir } = await renderFixture({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'no-keep-test',
          fixture: 'font-test.svg',
          fps: '6',
          duration: '0.5',
          format: 'mp4',
        });
        const pngFiles = fs
          .readdirSync(outDir)
          .filter((f) => f.endsWith('.png'));
        assert.strictEqual(
          pngFiles.length,
          0,
          `Expected 0 PNG frame files on disk, but found: ${pngFiles.join(', ')}`
        );
      });

      test('should write intermediate PNG frame files to disk when --keep-frames is passed', async () => {
        const { outDir } = await renderFixture({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'keep-test',
          fixture: 'font-test.svg',
          fps: '6',
          duration: '0.5',
          format: 'mp4',
          extraArgs: ['--keep-frames'],
        });
        const pngFiles = fs
          .readdirSync(outDir)
          .filter((f) => /^\d+\.png$/.test(f))
          .sort();
        assert.deepStrictEqual(pngFiles, ['1.png', '2.png', '3.png']);
      });

      test('should prevent overwriting existing output unless -f or --force is passed', async () => {
        const { outDir, outputFile } = getIsolatedCliPaths(
          suiteOutDir,
          'overwrite-guard',
          'odd-viewbox.svg',
          '.mp4'
        );
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(outputFile, 'existing-sentinel');

        await assertCliFailure({
          baseOutDir: suiteOutDir,
          caseName: 'overwrite-guard',
          fixture: 'odd-viewbox.svg',
          fps: '10',
          duration: '0.1',
          format: 'mp4',
          force: false,
          expectedStatus: 1,
          expectedStderr:
            /already exists\. Use the --force \(-f\) flag to overwrite it/,
        });
        assert.strictEqual(
          fs.readFileSync(outputFile, 'utf-8'),
          'existing-sentinel'
        );

        const shortFlag = await renderAndProbe({
          baseOutDir: suiteOutDir,
          caseName: 'overwrite-guard',
          fixture: 'odd-viewbox.svg',
          fps: '10',
          duration: '0.1',
          format: 'mp4',
          force: false,
          extraArgs: ['-f'],
        });
        assert.strictEqual(shortFlag.metadata.codec_name, 'h264');

        const longFlag = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'overwrite-guard',
          fixture: 'odd-viewbox.svg',
          fps: '10',
          duration: '0.1',
          format: 'mp4',
        });
        assert.strictEqual(longFlag.metadata.codec_name, 'h264');
      });
    }
  );

  describe(
    'CLI Flag & Option Validation',
    { concurrency: CLI_CONCURRENCY },
    () => {
      test('should fail when inputPath does not exist', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'missing-input',
          fixture: 'non-existent-input.svg',
          fps: '10',
          duration: '0.2',
          format: 'mp4',
          expectedStatus: 1,
          expectedStderr:
            /Input file ".*non-existent-input\.svg" does not exist\./,
        });
      });

      test('should fail when input SVG XML is malformed', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'malformed-svg',
          fixture: 'malformed-svg.svg',
          fps: '10',
          duration: '0.2',
          format: 'mp4',
          expectedStatus: 1,
          expectedStderr: /Invalid SVG XML syntax\./,
        });
      });

      test('should fail when an invalid format is specified', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'invalid-format',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          extraArgs: ['--format', 'invalidformat'],
          expectedStatus: 1,
          expectedStderr: /Invalid format "invalidformat"/,
        });
      });

      test('should fail when an invalid --ffmpeg-path is specified', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'invalid-ffmpeg',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          extraArgs: ['--ffmpeg-path', '/non/existent/ffmpeg/binary'],
          expectedStatus: 1,
          expectedStderr: /Configured FFmpeg path not found or not executable/,
        });
      });

      test('should fail when transparent is used with a format without alpha support (e.g. mp4)', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'invalid-transparent-mp4',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--transparent'],
          expectedStatus: 1,
          expectedStderr: /Format "mp4" does not support transparency/,
        });
      });

      test('should fail when resolution format is invalid', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'invalid-resolution',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          extraArgs: ['--resolution', 'invalid_res'],
          expectedStatus: 1,
          expectedStderr: /Invalid resolution option "invalid_res"/,
        });
      });

      test('should fail when given invalid bitrate', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'invalid-bitrate',
          fixture: 'loop-test.svg',
          fps: '6',
          duration: '0.5',
          extraArgs: ['--bitrate', 'invalid_bitrate'],
          expectedStderr: /Invalid bitrate format/,
        });
      });

      test('should fail when given out of bounds crf', async () => {
        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'invalid-crf',
          fixture: 'loop-test.svg',
          fps: '6',
          duration: '0.5',
          extraArgs: ['--crf', '99'],
          expectedStderr: /CRF value must be a number between 0 and 63/,
        });
      });
    }
  );
});
