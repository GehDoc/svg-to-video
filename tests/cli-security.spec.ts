import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  CLI_CONCURRENCY,
  assertCliFailure,
  cleanSuiteOutputDir,
  getSuiteOutputDir,
  renderFixture,
  sampleFramePixels,
  sampleRenderedPixel,
} from './helpers/cli.js';

const suiteOutDir = getSuiteOutputDir('cli-security');

describe(
  'CLI Security, SSRF Guardrails & SVG CSP Sandboxing',
  { concurrency: CLI_CONCURRENCY },
  () => {
    before(() => {
      fs.mkdirSync(suiteOutDir, { recursive: true });
    });

    after(() => {
      cleanSuiteOutputDir(suiteOutDir);
    });

    test('should reject Lottie (.json) files with external asset URLs (SSRF guardrail)', async () => {
      await assertCliFailure({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'lottie-ssrf',
        fixture: 'lottie-ssrf-external.json',
        fps: '10',
        expectedStatus: 1,
        expectedStderr: /blocked for security reasons/i,
      });
    });

    test('should block infinite JS loops, onload handlers, meta-refresh, and DOCTYPE leakage under strict CLI SVG CSP', async () => {
      const { outDir, outputFile } = await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'svg-csp-hardening-out',
        fixture: 'svg-csp-hardening.svg',
        fps: '10',
        duration: '0.2',
        format: 'apng',
      });
      const pixel = sampleRenderedPixel(
        outDir,
        outputFile,
        'frame.png',
        50,
        50,
        0
      );
      assert.ok(
        pixel.g > 200 && pixel.r < 50 && pixel.b < 50,
        `Expected green pixel (scripts & meta-refresh blocked), got ${JSON.stringify(pixel)}`
      );
    });

    test('should block SVG scripts by default and execute them only when --allow-scripts is passed locally', async () => {
      const defaultOut = await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'svg-script-default-out',
        fixture: 'svg-script-optin.svg',
        fps: '10',
        duration: '0.2',
        format: 'apng',
      });
      const defaultPixel = sampleRenderedPixel(
        defaultOut.outDir,
        defaultOut.outputFile,
        'frame.png',
        50,
        50,
        0
      );
      assert.ok(
        defaultPixel.r > 200 && defaultPixel.g < 50,
        `Expected red pixel when scripts disabled, got ${JSON.stringify(defaultPixel)}`
      );

      const optInOut = await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'svg-script-optin-out',
        fixture: 'svg-script-optin.svg',
        fps: '10',
        duration: '0.2',
        format: 'apng',
        extraArgs: ['--allow-scripts'],
      });
      const optInPixel = sampleRenderedPixel(
        optInOut.outDir,
        optInOut.outputFile,
        'frame.png',
        50,
        50,
        0
      );
      assert.ok(
        optInPixel.g > 200 && optInPixel.r < 50,
        `Expected green pixel when --allow-scripts is enabled, got ${JSON.stringify(optInPixel)}`
      );
    });

    test('should preserve CSS/SMIL frame seeking and data: @font-face rendering under strict script-src none CSP', async () => {
      const smilOut = await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'smil-css-csp-out',
        fixture: 'smil-css-resilience.svg',
        fps: '10',
        duration: '1',
        format: 'apng',
      });
      const startFrame = sampleFramePixels(
        smilOut.outDir,
        smilOut.outputFile,
        'start.png',
        0
      );
      assert.ok(startFrame.at(30, 30).r > 200);
      assert.ok(startFrame.at(30, 75).g > 200);

      const endFrame = sampleFramePixels(
        smilOut.outDir,
        smilOut.outputFile,
        'end.png',
        0.9
      );
      assert.ok(endFrame.at(170, 30).r > 200);
      assert.ok(endFrame.at(170, 75).g > 200);

      await renderFixture({
        baseOutDir: suiteOutDir,
        force: true,
        caseName: 'font-face-csp-out',
        fixture: 'font-face-preserve.svg',
        fps: '10',
        duration: '0.5',
        format: 'apng',
      });
    });
  }
);
