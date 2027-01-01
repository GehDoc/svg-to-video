import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  getFrameCount,
  hasAlphaStream,
  isPixelTransparent,
} from './helpers/e2e.js';
import {
  CLI_CONCURRENCY,
  LOG_RENDERING_FRAME,
  LOG_STARTING_CONVERSION,
  assertCliFailure,
  cleanSuiteOutputDir,
  expectAttributionComment,
  getSuiteOutputDir,
  renderAndProbe,
  sampleFramePixels,
  sampleRenderedPixel,
} from './helpers/cli.js';

const suiteOutDir = getSuiteOutputDir('cli-formats');

describe(
  'CLI Output Formats, Metadata & Quality Controls',
  { concurrency: 1 },
  () => {
    before(() => {
      fs.mkdirSync(suiteOutDir, { recursive: true });
    });

    after(() => {
      cleanSuiteOutputDir(suiteOutDir);
    });

    describe('WebM', { concurrency: CLI_CONCURRENCY }, () => {
      test('should render font-test.svg into a valid webm file by default and output standard progress logs', async () => {
        const { result, metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'default-webm',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '1',
        });
        assert.strictEqual(
          result.stdout.includes(LOG_STARTING_CONVERSION),
          true
        );
        assert.strictEqual(result.stdout.includes(LOG_RENDERING_FRAME), true);
        assert.strictEqual(metadata.width, '500');
        assert.strictEqual(metadata.height, '300');
        assert.ok(parseFloat(metadata.duration) >= 1.0);
        assert.strictEqual(metadata['TAG:title'], undefined);
        expectAttributionComment(metadata, 'SVG');
      });

      test('should render transparent-test.svg with transparent background and alpha channel', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'transparent-webm',
          fixture: 'transparent-test.svg',
          fps: '6',
          duration: '2',
          extraArgs: ['--transparent'],
        });
        assert.strictEqual(metadata.width, '500');
        assert.strictEqual(metadata.height, '300');
        assert.ok(parseFloat(metadata.duration) >= 2.0);
        assert.strictEqual(metadata['TAG:alpha_mode'], '1');
      });

      test('should pass validation and encode with custom bitrate and crf', async () => {
        const { result } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'bitrate-crf',
          fixture: 'loop-test.svg',
          fps: '6',
          duration: '0.5',
          extraArgs: ['--bitrate', '2M', '--crf', '22'],
        });
        assert.ok(result.stdout.includes('Bitrate: 2M'));
        assert.ok(result.stdout.includes('CRF: 22'));
      });
    });

    describe('MP4', { concurrency: CLI_CONCURRENCY }, () => {
      test('should render transparent-test.svg with explicit background color (blue)', async () => {
        const { outDir, outputFile } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'bg-blue',
          fixture: 'transparent-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: ['--bg-color', '#0000FF'],
        });
        const pixel = sampleRenderedPixel(
          outDir,
          outputFile,
          'transparent-test.png',
          0,
          0
        );
        assert.ok(
          pixel.b > 240 && pixel.r < 15 && pixel.g < 15,
          `Expected blue, got ${JSON.stringify(pixel)}`
        );
      });

      test('should render font-test.svg with custom metadata', async () => {
        const { outputFile, metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'metadata-mp4',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'mp4',
          extraArgs: [
            '--metadata',
            'title=Custom Title',
            'comment=Test Comment',
          ],
        });
        assert.strictEqual(metadata.codec_name, 'h264');
        assert.strictEqual(metadata.pix_fmt, 'yuv420p');
        assert.strictEqual(hasAlphaStream(outputFile), false);
        assert.ok(fs.statSync(outputFile).size > 0);
        assert.strictEqual(metadata['TAG:title'], 'Custom Title');
        expectAttributionComment(metadata, 'SVG', 'Test Comment');
      });

      test('should encode MP4 with h264/yuv420p metadata and extend duration with --hold (duration + hold)', async () => {
        const { outputFile, metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'mp4-hold',
          fixture: 'odd-viewbox.svg',
          fps: '10',
          duration: '0.2',
          format: 'mp4',
          extraArgs: ['--hold', '0.3'],
        });
        assert.strictEqual(metadata.codec_name, 'h264');
        assert.strictEqual(metadata.pix_fmt, 'yuv420p');
        assert.strictEqual(hasAlphaStream(outputFile), false);
        assert.ok(fs.statSync(outputFile).size > 0);
        assert.strictEqual(getFrameCount(outputFile), 5);
        const probedDuration = parseFloat(metadata.duration);
        assert.ok(
          Math.abs(probedDuration - 0.5) < 0.08,
          `Expected duration ~0.5s (0.2s + 0.3s hold), got ${metadata.duration}`
        );
      });
    });

    describe('MOV', { concurrency: CLI_CONCURRENCY }, () => {
      test('should render transparent MOV with ProRes 4444 alpha and opaque MOV with libx264 yuv420p', async () => {
        const [trans, opaque] = await Promise.all([
          renderAndProbe({
            baseOutDir: suiteOutDir,
            force: true,
            caseName: 'mov-transparent',
            fixture: 'transparent-loop-test.svg',
            fps: '10',
            duration: '0.5',
            format: 'mov',
            extraArgs: ['--transparent'],
          }),
          renderAndProbe({
            baseOutDir: suiteOutDir,
            force: true,
            caseName: 'mov-opaque',
            fixture: 'transparent-loop-test.svg',
            fps: '10',
            duration: '0.5',
            format: 'mov',
            extraArgs: ['--bg-color', '#ff0000'],
          }),
        ]);

        assert.strictEqual(trans.metadata.codec_name, 'prores');
        assert.match(trans.metadata.pix_fmt, /^yuva444p(10|12)le$/);
        assert.strictEqual(hasAlphaStream(trans.outputFile), true);
        const transFrame = sampleFramePixels(
          trans.outDir,
          trans.outputFile,
          'frame.png'
        );
        assert.strictEqual(
          isPixelTransparent(transFrame.framePath, 10, 10),
          true
        );

        assert.strictEqual(opaque.metadata.codec_name, 'h264');
        assert.strictEqual(opaque.metadata.pix_fmt, 'yuv420p');
        assert.strictEqual(hasAlphaStream(opaque.outputFile), false);
        const px = sampleRenderedPixel(
          opaque.outDir,
          opaque.outputFile,
          'frame.png',
          10,
          10
        );
        assert.ok(px.r > 240 && px.g < 15 && px.b < 15 && px.a === 255);
      });
    });

    describe('Animated GIF', { concurrency: CLI_CONCURRENCY }, () => {
      test('should render font-test.svg to animated GIF with custom metadata', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'metadata-gif',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'gif',
          extraArgs: ['--metadata', 'title=GIF Title', 'comment=GIF Comment'],
        });
        assert.strictEqual(metadata['TAG:title'], 'GIF Title');
        expectAttributionComment(metadata, 'SVG', 'GIF Comment');
      });

      test('should render transparent-test.svg to transparent animated GIF', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'transparent-gif',
          fixture: 'transparent-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'gif',
          extraArgs: ['--transparent'],
        });
        assert.strictEqual(metadata.width, '500');
        assert.strictEqual(metadata.height, '300');
      });

      test('should render transparent-loop-test.svg to transparent animated GIF with color keying', async () => {
        const { outDir, outputFile } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'color-key-gif',
          fixture: 'transparent-loop-test.svg',
          fps: '12',
          duration: '1',
          format: 'gif',
          extraArgs: ['--transparent', '--bg-color', '#FF0000'],
        });

        const startFrame = sampleFramePixels(
          outDir,
          outputFile,
          'transparent-loop-test-frame.png'
        );
        assert.strictEqual(
          startFrame.at(10, 10).a,
          0,
          'Outer pixel should be transparent'
        );
        const centerPixel = startFrame.at(50, 50);
        assert.strictEqual(centerPixel.a, 255, 'Center pixel should be opaque');
        assert.strictEqual(
          startFrame.at(185, 50).a,
          0,
          'Target position (185,50) should initially be transparent'
        );
        const edgePixel = startFrame.at(69, 50);
        assert.ok(
          edgePixel.r > centerPixel.r,
          `Edge pixel red (${edgePixel.r}) should be greater than center pixel red (${centerPixel.r}) due to red keying`
        );

        // Verify SMIL animation progresses over time (circle cx moves from 50 to ~185 by t=0.9s)
        const laterFrame = sampleFramePixels(
          outDir,
          outputFile,
          'transparent-loop-test-frame-later.png',
          0.9
        );
        assert.strictEqual(
          laterFrame.at(50, 50).a,
          0,
          'Initial center (50,50) should become transparent as circle moves right'
        );
        assert.strictEqual(
          laterFrame.at(185, 50).a,
          255,
          'Circle should reach (185,50) at t=0.9s'
        );
      });

      test('should default transparent GIF edge matting to #ffffff when --bg-color is omitted', async () => {
        const { outDir, outputFile } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'default-matte-gif',
          fixture: 'transparent-loop-test.svg',
          fps: '12',
          duration: '0.5',
          format: 'gif',
          extraArgs: ['--transparent'],
        });

        const frame = sampleFramePixels(
          outDir,
          outputFile,
          'transparent-loop-test-frame.png'
        );
        assert.strictEqual(
          frame.at(10, 10).a,
          0,
          'Outer pixel should be transparent'
        );
        const centerPixel = frame.at(50, 50);
        assert.strictEqual(centerPixel.a, 255, 'Center pixel should be opaque');
        const edgePixel = frame.at(69, 50);
        assert.strictEqual(
          edgePixel.a,
          255,
          'Inner edge pixel should be opaque'
        );
        assert.ok(
          edgePixel.r > centerPixel.r && edgePixel.g > centerPixel.g,
          `Edge pixel (${edgePixel.r},${edgePixel.g},${edgePixel.b}) should blend toward #ffffff compared to center (${centerPixel.r},${centerPixel.g},${centerPixel.b})`
        );
      });

      test('should support short 3-digit hex --bg-color (#f00) and reject non-hex or translucent matte colors for transparent GIF', async () => {
        const { outDir, outputFile } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'short-hex-matte-gif',
          fixture: 'transparent-loop-test.svg',
          fps: '12',
          duration: '0.5',
          format: 'gif',
          extraArgs: ['--transparent', '--bg-color', '#f00'],
        });

        const frame = sampleFramePixels(
          outDir,
          outputFile,
          'transparent-loop-test-frame.png'
        );
        assert.strictEqual(
          frame.at(10, 10).a,
          0,
          'Outer pixel should be transparent'
        );
        const centerPixel = frame.at(50, 50);
        const edgePixel = frame.at(69, 50);
        assert.ok(
          edgePixel.r > centerPixel.r,
          `Edge pixel r (${edgePixel.r}) should increase toward #f00 compared to center (${centerPixel.r})`
        );

        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'non-hex-matte-gif',
          fixture: 'transparent-loop-test.svg',
          fps: '12',
          duration: '0.5',
          format: 'gif',
          extraArgs: ['--transparent', '--bg-color', 'rgb(255, 0, 0)'],
          expectedStderr: /Invalid background color "rgb\(255, 0, 0\)"/,
        });

        await assertCliFailure({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'translucent-matte-gif',
          fixture: 'transparent-loop-test.svg',
          fps: '12',
          duration: '0.5',
          format: 'gif',
          extraArgs: ['--transparent', '--bg-color', '#ff000080'],
          expectedStderr:
            /Translucent background color "#ff000080" cannot be used with transparent format "gif"/,
        });
      });

      test('should encode GIF with quality parameter', async () => {
        const { result } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'gif-quality',
          fixture: 'loop-test.svg',
          fps: '6',
          duration: '0.5',
          format: 'gif',
          extraArgs: ['--quality', '60'],
        });
        assert.ok(result.stdout.includes('Quality: 60'));
      });

      test('should encode GIF with --no-loop flag', async () => {
        const { result } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'gif-no-loop',
          fixture: 'loop-test.svg',
          fps: '6',
          duration: '0.5',
          format: 'gif',
          extraArgs: ['--no-loop'],
        });
        assert.ok(result.stdout.includes('Loop: disabled'));
      });
    });

    describe('Animated PNG (aPNG)', { concurrency: CLI_CONCURRENCY }, () => {
      test('should render font-test.svg to animated PNG (aPNG) with custom metadata', async () => {
        const { metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'metadata-apng',
          fixture: 'font-test.svg',
          fps: '10',
          duration: '0.3',
          format: 'apng',
          extraArgs: ['--metadata', 'title=aPNG Title', 'comment=aPNG Comment'],
        });
        assert.strictEqual(metadata['TAG:title'], 'aPNG Title');
        expectAttributionComment(metadata, 'SVG', 'aPNG Comment');
      });

      test('should encode aPNG with --loop parameter', async () => {
        const { result } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'apng-loop',
          fixture: 'loop-test.svg',
          fps: '6',
          duration: '0.5',
          format: 'apng',
          extraArgs: ['--loop', '1'],
        });
        assert.ok(result.stdout.includes('Loop: 1'));
      });
    });

    describe('Animated WebP', { concurrency: CLI_CONCURRENCY }, () => {
      test('should render transparent-loop-test.svg to transparent animated WebP with metadata, loop control, and alpha', async () => {
        const { outDir, outputFile, metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'webp-transparent',
          fixture: 'transparent-loop-test.svg',
          fps: '10',
          duration: '0.5',
          format: 'webp',
          extraArgs: [
            '--transparent',
            '--quality',
            '85',
            '--no-loop',
            '--metadata',
            'title=WebP Title',
            'comment=WebP Comment',
          ],
        });
        assert.strictEqual(getFrameCount(outputFile), 5);
        assert.strictEqual(hasAlphaStream(outputFile), true);
        assert.strictEqual(metadata.loop, '1');
        assert.strictEqual(metadata['TAG:title'], 'WebP Title');
        expectAttributionComment(metadata, 'SVG', 'WebP Comment');

        const frame = sampleFramePixels(
          outDir,
          outputFile,
          'transparent-loop-test-webp-frame.png'
        );
        assert.strictEqual(
          frame.at(10, 10).a,
          0,
          'Outer pixel should be transparent in animated WebP'
        );
        assert.ok(
          frame.at(50, 50).a > 240,
          'Center pixel should be opaque in animated WebP'
        );
      });

      test('should render transparent-loop-test.svg to lossless animated WebP (--quality 100)', async () => {
        const { outputFile, metadata } = await renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'webp-lossless',
          fixture: 'transparent-loop-test.svg',
          fps: '10',
          duration: '0.5',
          format: 'webp',
          extraArgs: ['--transparent', '--quality', '100'],
        });
        assert.strictEqual(getFrameCount(outputFile), 5);
        assert.strictEqual(hasAlphaStream(outputFile), true);
        assert.strictEqual(metadata.loop, '0');
      });
    });
  }
);
