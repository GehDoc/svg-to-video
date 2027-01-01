import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  CLI_CONCURRENCY,
  cleanSuiteOutputDir,
  expectAttributionComment,
  getSuiteOutputDir,
  renderAndProbe,
  renderFixture,
  sampleFramePixels,
  sampleRenderedPixel,
} from './helpers/cli.js';

const suiteOutDir = getSuiteOutputDir('cli-inputs');

describe(
  'CLI Multi-Format Inputs & Complex DOM Rendering',
  { concurrency: CLI_CONCURRENCY },
  () => {
    before(() => {
      fs.mkdirSync(suiteOutDir, { recursive: true });
    });

    after(() => {
      cleanSuiteOutputDir(suiteOutDir);
    });

    test('should convert Lottie (.json) to MP4 with auto-detected duration, scaled viewport, and Lottie attribution', async () => {
      const { outDir, outputFile, metadata } = await renderAndProbe({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'lottie-mp4',
        fixture: 'lottie-dot.json',
        fps: '10',
        format: 'mp4',
        extraArgs: ['--scale', '2', '--metadata', 'title=Lottie Dot'],
      });
      assert.strictEqual(Number(metadata.width), 400);
      assert.strictEqual(Number(metadata.height), 400);
      assert.strictEqual(metadata['TAG:title'], 'Lottie Dot');
      expectAttributionComment(metadata, 'Lottie JSON');

      // Verify actual rendered non-blank pixels & progression: dot expands from radius 40 -> 80 over 1s
      const startFrame = sampleFramePixels(
        outDir,
        outputFile,
        'lottie-dot-frame-start.png',
        0
      );
      const center = startFrame.at(200, 200);
      assert.ok(
        center.b > 180 && center.b > center.r + 80,
        `Expected blue dot pixel at center (200,200), got rgba(${center.r},${center.g},${center.b},${center.a})`
      );
      const outerStart = startFrame.at(260, 200);
      assert.ok(
        outerStart.b - outerStart.r < 30,
        `Expected (260,200) to be neutral background at t=0, got rgba(${outerStart.r},${outerStart.g},${outerStart.b},${outerStart.a})`
      );

      const outerLater = sampleRenderedPixel(
        outDir,
        outputFile,
        'lottie-dot-frame-end.png',
        260,
        200,
        0.8
      );
      assert.ok(
        outerLater.b > 180 && outerLater.b > outerLater.r + 80,
        `Expected expanding dot to cover (260,200) by t=0.8s, got rgba(${outerLater.r},${outerLater.g},${outerLater.b},${outerLater.a})`
      );
    });

    test('should convert dotLottie (.lottie) and Telegram sticker (.tgs) to MP4 with distinct format attribution and progression', async () => {
      const [dot, tgs] = await Promise.all([
        renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'dotlottie-out',
          fixture: 'lottie-dot.lottie',
          fps: '10',
          format: 'mp4',
        }),
        renderAndProbe({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'tgs-out',
          fixture: 'lottie-dot.tgs',
          fps: '10',
          format: 'mp4',
        }),
        // Verify transparent GIF + --bg-color color-keyed compositing works under LottieCLIStrategy strict CSP (no unsafe-eval)
        renderFixture({
          baseOutDir: suiteOutDir,
          force: true,
          caseName: 'dotlottie-gif-out',
          fixture: 'lottie-dot.lottie',
          fps: '10',
          format: 'gif',
          extraArgs: ['--transparent', '--bg-color', '#ffffff'],
        }),
      ]);

      expectAttributionComment(dot.metadata, 'dotLottie');
      const dotPx = sampleRenderedPixel(
        dot.outDir,
        dot.outputFile,
        'frame-end.png',
        130,
        100,
        0.8
      );
      assert.ok(dotPx.b > 180 && dotPx.b > dotPx.r + 80);

      expectAttributionComment(tgs.metadata, 'TGS');
    });

    test('should preserve nested <svg> size inside <foreignObject> and avoid stretching root rules', async () => {
      const { outDir, outputFile } = await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'nested-fo-out',
        fixture: 'nested-foreignobject.svg',
        fps: '10',
        duration: '0.5',
        format: 'apng',
      });

      const startFrame = sampleFramePixels(outDir, outputFile, 'start.png', 0);
      // Inside the 30x30 nested SVG (at 25, 25): red at t=0
      const inside = startFrame.at(25, 25);
      assert.ok(inside.r > 200 && inside.g < 50 && inside.b < 50);
      // Outside the 30x30 nested SVG (at 90, 90) but inside foreignObject: must stay blue background
      const outside = startFrame.at(90, 90);
      assert.ok(outside.b > 200 && outside.r < 50 && outside.g < 50);

      // Midpoint/end check: nested SVG animates fill red -> green while outer stays blue
      const endFrame = sampleFramePixels(outDir, outputFile, 'end.png', 0.4);
      const insideEnd = endFrame.at(25, 25);
      assert.ok(insideEnd.g > insideEnd.r);
      const outsideEnd = endFrame.at(90, 90);
      assert.ok(outsideEnd.b > 200 && outsideEnd.r < 50 && outsideEnd.g < 50);
    });
  }
);
