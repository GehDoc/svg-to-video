import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  ensureOutputDir,
  extractFrame,
  getFrameCount,
  getPixelRGBA,
  getProbeMetadata,
} from '../../tests/helpers/e2e.js';
import { getTestOutputPath, gotoIsolated } from './helpers/web-e2e.js';
import { SUCCESS_TIMEOUT } from '../../tests/helpers/e2e.js';

ensureOutputDir();

const SMIL_CSS_TEST_SVG = `
<svg width="200" height="100" viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes slide-x {
      from { transform: translateX(0px); }
      to { transform: translateX(140px); }
    }
    #css-box {
      animation: slide-x 1s linear forwards;
    }
  </style>
  <rect width="200" height="100" fill="#000000" />
  <rect id="css-box" x="10" y="10" width="40" height="40" fill="#ff0000" />
  <circle id="smil-dot" cx="30" cy="75" r="15" fill="#00ff00">
    <animate attributeName="cx" from="30" to="170" dur="1s" fill="freeze" />
  </circle>
</svg>
`.trim();

test.describe('SVG Renderer Resilience', () => {
  test('renders high-fidelity CSS and SMIL frames when tab is hidden and iframe rAF never fires', async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      if (window.self !== window.top && window.location.protocol === 'blob:') {
        Object.defineProperty(document, 'hidden', {
          configurable: true,
          get: () => true,
        });
        window.requestAnimationFrame = () => 0;
      }
    });

    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    await page.setInputFiles('input[type="file"]', {
      name: 'bg-smil-css.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(SMIL_CSS_TEST_SVG, 'utf-8'),
    });

    await page.selectOption('#format', 'gif');
    await page.uncheck('#transparent');
    await page.selectOption('#capture-method', 'high-fidelity');
    await page.fill('#duration', '1');
    await page.fill('#fps', '10');

    const exportButton = page.getByRole('button', { name: /Export gif/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;

    const outputPath = getTestOutputPath(
      testInfo,
      download.suggestedFilename()
    );
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(10);

    const startFrame = getTestOutputPath(testInfo, 'start.png');
    extractFrame(outputPath, startFrame, 0);
    const startCssPixel = getPixelRGBA(startFrame, 30, 30);
    const startSmilPixel = getPixelRGBA(startFrame, 30, 75);
    expect(startCssPixel.r).toBeGreaterThan(200);
    expect(startCssPixel.g).toBeLessThan(50);
    expect(startSmilPixel.g).toBeGreaterThan(200);
    expect(startSmilPixel.r).toBeLessThan(50);

    const lateFrame = getTestOutputPath(testInfo, 'late.png');
    extractFrame(outputPath, lateFrame, 0.8);
    const lateStartCssPixel = getPixelRGBA(lateFrame, 30, 30);
    const lateMovedCssPixel = getPixelRGBA(lateFrame, 140, 30);
    const lateStartSmilPixel = getPixelRGBA(lateFrame, 30, 75);
    const lateMovedSmilPixel = getPixelRGBA(lateFrame, 142, 75);

    expect(lateStartCssPixel.r).toBeLessThan(50);
    expect(lateMovedCssPixel.r).toBeGreaterThan(200);
    expect(lateStartSmilPixel.g).toBeLessThan(50);
    expect(lateMovedSmilPixel.g).toBeGreaterThan(200);
  });

  test('falls back to CAPTURE_RESULT_PIXELS when ImageBitmap transfer throws DataCloneError', async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      if (window.self === window.top) {
        const types: string[] = [];
        (
          window as unknown as { __capturedMessageTypes?: string[] }
        ).__capturedMessageTypes = types;
        window.addEventListener('message', (event) => {
          const msgType = (event.data as { type?: unknown } | null)?.type;
          if (typeof msgType === 'string') {
            types.push(msgType);
          }
        });
      } else if (window.location.protocol === 'blob:') {
        // Return a non-Transferable stub from createImageBitmap inside the iframe so
        // window.parent.postMessage(..., [bitmap]) genuinely throws DataCloneError.
        let iframeBitmapCalls = 0;
        Object.defineProperty(window, '__iframeBitmapCalls', {
          configurable: true,
          get: () => iframeBitmapCalls,
        });
        Object.defineProperty(window, 'createImageBitmap', {
          configurable: true,
          value: async () => {
            iframeBitmapCalls += 1;
            window.parent.postMessage({ type: '__PROBE_BITMAP_CALL' }, '*');
            return {
              width: 200,
              height: 100,
              close: () => {},
            };
          },
        });
      }
    });

    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    await page.setInputFiles('input[type="file"]', {
      name: 'dataclone-fallback.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(SMIL_CSS_TEST_SVG, 'utf-8'),
    });

    await page.selectOption('#format', 'gif');
    await page.uncheck('#transparent');
    await page.selectOption('#capture-method', 'high-fidelity');
    await page.fill('#duration', '0.5');
    await page.fill('#fps', '10');

    const exportButton = page.getByRole('button', { name: /Export gif/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const capturedTypes = await page.evaluate(
      () =>
        (window as unknown as { __capturedMessageTypes?: string[] })
          .__capturedMessageTypes ?? []
    );
    expect(capturedTypes).toContain('CAPTURE_RESULT_PIXELS');
    expect(capturedTypes).not.toContain('CAPTURE_RESULT');
    // preferPixelTransfer latches after frame 1's DataCloneError so frames 2..5 skip createImageBitmap
    expect(
      capturedTypes.filter((t) => t === '__PROBE_BITMAP_CALL')
    ).toHaveLength(1);

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;

    const outputPath = getTestOutputPath(
      testInfo,
      download.suggestedFilename()
    );
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);

    const startFrame = getTestOutputPath(testInfo, 'fallback-start.png');
    extractFrame(outputPath, startFrame, 0);
    const startCssPixel = getPixelRGBA(startFrame, 30, 30);
    expect(startCssPixel.r).toBeGreaterThan(200);
    expect(startCssPixel.g).toBeLessThan(50);
  });

  test('recovers via forcePixels when iframe delivers a 0x0 ImageBitmap across CAPTURE_RESULT', async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      if (window.self === window.top) {
        const types: string[] = [];
        (
          window as unknown as { __capturedMessageTypes?: string[] }
        ).__capturedMessageTypes = types;
        window.addEventListener('message', (event) => {
          const msgType = (event.data as { type?: unknown } | null)?.type;
          if (typeof msgType === 'string') {
            types.push(msgType);
          }
        });
      } else if (window.location.protocol === 'blob:') {
        // Simulate a browser delivering a 0x0 / closed ImageBitmap on first createImageBitmap(canvas)
        const origCreateImageBitmap = window.createImageBitmap.bind(window);
        Object.defineProperty(window, 'createImageBitmap', {
          configurable: true,
          value: async (source: ImageBitmapSource) => {
            if (source instanceof HTMLCanvasElement) {
              const bmp = await origCreateImageBitmap(source);
              bmp.close(); // Closing makes width === 0, height === 0 while staying a real ImageBitmap
              return bmp;
            }
            return origCreateImageBitmap(source);
          },
        });
      }
    });

    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    await page.setInputFiles('input[type="file"]', {
      name: 'zero-bitmap-recovery.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(SMIL_CSS_TEST_SVG, 'utf-8'),
    });

    await page.selectOption('#format', 'gif');
    await page.uncheck('#transparent');
    await page.selectOption('#capture-method', 'high-fidelity');
    await page.fill('#duration', '0.5');
    await page.fill('#fps', '10');

    const exportButton = page.getByRole('button', { name: /Export gif/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const capturedTypes = await page.evaluate(
      () =>
        (window as unknown as { __capturedMessageTypes?: string[] })
          .__capturedMessageTypes ?? []
    );
    expect(capturedTypes).toContain('CAPTURE_RESULT_PIXELS');

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;

    const outputPath = getTestOutputPath(
      testInfo,
      download.suggestedFilename()
    );
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);
  });

  test('exports Rocket Launch SVG with percentage dimensions at exact 400x400 aspect ratio on mobile viewport and forced 300x150 iframe box', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    await page
      .locator('.sample-card', {
        has: page.getByRole('heading', { name: 'Rocket Launch', exact: true }),
      })
      .getByRole('button', { name: /Try This Sample/i })
      .click();

    const monitorIframe = page.locator('iframe.monitor-surface');
    await expect(monitorIframe).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    // Verify Restore B preserves 1:1 Live Monitor preview proportions on mobile before override
    await expect
      .poll(async () => {
        const box = await monitorIframe.boundingBox();
        return box && box.width >= 200 ? Math.abs(box.width - box.height) : 999;
      })
      .toBeLessThanOrEqual(2);

    // Force preview iframe to 300x150 before export to prove CAPTURE ignores preview box deformation
    await page.addStyleTag({
      content:
        '.rendering-view .monitor-viewport iframe.monitor-surface { width: 300px; height: 150px; aspect-ratio: auto; }',
    });

    await expect
      .poll(async () => {
        const box = await monitorIframe.boundingBox();
        return box ? `${Math.round(box.width)}x${Math.round(box.height)}` : '';
      })
      .toBe('300x150');

    await page.selectOption('#format', 'gif');
    await page.fill('#duration', '0.5');
    await page.fill('#fps', '10');

    const exportButton = page.getByRole('button', { name: /Export gif/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;

    const outputPath = getTestOutputPath(
      testInfo,
      download.suggestedFilename()
    );
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);
    const meta = getProbeMetadata(outputPath);
    expect(meta.width).toBe('400');
    expect(meta.height).toBe('400');

    const startFrame = getTestOutputPath(testInfo, 'rocket-start.png');
    extractFrame(outputPath, startFrame, 0);

    // Background corner stays white; stars at (320, 120) and (100, 300) sit at true un-squished coordinates
    const bgCorner = getPixelRGBA(startFrame, 20, 20);
    expect(bgCorner.r).toBeGreaterThan(240);
    expect(bgCorner.g).toBeGreaterThan(240);
    expect(bgCorner.b).toBeGreaterThan(240);

    const star2 = getPixelRGBA(startFrame, 320, 120);
    expect(star2.r).toBeLessThan(220);

    const star3 = getPixelRGBA(startFrame, 100, 300);
    expect(star3.r).toBeLessThan(220);
  });

  test('enforces standalone meta CSP inside blob SVG renderer iframe (blocks inline scripts and unsafe SVG vectors)', async ({
    page,
  }) => {
    const unsafeFixturePath = path.resolve(
      process.cwd(),
      '../tests/fixtures/sample-preview-unsafe.svg'
    );
    const unsafeSvgBuffer = fs.readFileSync(unsafeFixturePath);

    const cspViolations: string[] = [];
    page.on('console', (msg) => {
      if (
        msg.type() === 'error' &&
        msg.text().includes('Content Security Policy')
      ) {
        cspViolations.push(msg.text());
      }
    });

    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    await page.setInputFiles('input[type="file"]', {
      name: 'unsafe.svg',
      mimeType: 'image/svg+xml',
      buffer: unsafeSvgBuffer,
    });

    const monitorIframe = page.locator('iframe.monitor-surface');
    await expect(monitorIframe).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const frame = page.frameLocator('iframe.monitor-surface');
    await expect(frame.locator('#svg-container svg')).toBeVisible({
      timeout: SUCCESS_TIMEOUT,
    });

    // Standalone meta CSP is present inside iframe with per-mount nonce and no 'unsafe-inline'
    const iframeCsp = await frame
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    expect(iframeCsp).toContain("default-src 'none'");
    expect(iframeCsp).toMatch(/script-src 'nonce-[a-z0-9]+'/);
    expect(iframeCsp).not.toContain("script-src 'unsafe-inline'");

    // Inline onload / script flags inside the iframe must never execute
    const xssRan = await frame.locator('body').evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      return Boolean(w.__xss || w.__xssScript || w.__xssHtml || w.__xssSmil);
    });
    expect(xssRan).toBe(false);
    expect(cspViolations.length).toBeGreaterThan(0);
  });
});
