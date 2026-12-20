import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import {
  ensureOutputDir,
  extractFrame,
  getFrameCount,
  getPixelRGBA,
  SUCCESS_TIMEOUT,
} from '../../tests/helpers/e2e.js';
import { getTestOutputPath, gotoIsolated } from './helpers/web-e2e.js';

ensureOutputDir();

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../tests/fixtures'
);

async function renderFixtureToPngFrames(
  page: Page,
  testInfo: TestInfo,
  name: string,
  opts: {
    captureMethod: 'optimal' | 'high-fidelity';
    duration?: string;
    fps?: string;
    expectWarningSubstring?: string;
  }
): Promise<{ startFrame: string; midFrame: string }> {
  await gotoIsolated(page);

  const loadingPanel = page.locator('.seo-fallback');
  await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
  await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

  await page.setInputFiles(
    'input[type="file"]',
    path.join(FIXTURES_DIR, `${name}.svg`)
  );

  if (opts.expectWarningSubstring) {
    const notice = page.locator('.source-warnings');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(opts.expectWarningSubstring);
  }

  await page.selectOption('#format', 'gif');
  await page.uncheck('#transparent');
  await page.selectOption('#capture-method', opts.captureMethod);
  await page.fill('#duration', opts.duration ?? '1');
  await page.fill('#fps', opts.fps ?? '10');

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

  const outputPath = getTestOutputPath(testInfo, `${name}.gif`);
  await download.saveAs(outputPath);

  expect(getFrameCount(outputPath)).toBe(10);

  const startFrame = getTestOutputPath(testInfo, `${name}-start.png`);
  const midFrame = getTestOutputPath(testInfo, `${name}-mid.png`);
  extractFrame(outputPath, startFrame, 0);
  extractFrame(outputPath, midFrame, 0.5);
  return { startFrame, midFrame };
}

test.describe('SVG Bake & Clean Fidelity (Issue #327)', () => {
  test('optimal mode captures individual CSS transforms, transform-box, vector-effect, paint-order, and markers', async ({
    page,
  }, testInfo) => {
    const { startFrame, midFrame } = await renderFixtureToPngFrames(
      page,
      testInfo,
      'optimal-props',
      { captureMethod: 'optimal' }
    );

    // Individual translate moves red box from x=25 to x~75 at t=0.5s
    expect(getPixelRGBA(startFrame, 25, 25).r).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 75, 25).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 25, 25).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 75, 25).r).toBeGreaterThan(200);

    // transform-box: fill-box rotates bar around its own center (130, 80) so (130, 66) turns green at t=0.5s (90deg)
    expect(getPixelRGBA(startFrame, 130, 66).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 130, 66).g).toBeGreaterThan(200);

    // marker-end renders blue circle at line endpoint (70, 80)
    expect(getPixelRGBA(startFrame, 70, 74).b).toBeGreaterThan(200);

    // paint-order: stroke fill keeps red fill visible inside thick green stroke at (25, 100)
    const paintPx = getPixelRGBA(startFrame, 25, 100);
    expect(paintPx.r).toBeGreaterThan(200);
    expect(paintPx.g).toBeLessThan(50);

    // vector-effect: non-scaling-stroke keeps 10x-scaled line 2px thin at y=100 instead of 20px thick
    expect(getPixelRGBA(startFrame, 175, 100).b).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 175, 95).b).toBeLessThan(50);
  });

  test('preserves sanitized @font-face base64 fonts across Bake & Clean frames', async ({
    page,
  }, testInfo) => {
    const { startFrame, midFrame } = await renderFixtureToPngFrames(
      page,
      testInfo,
      'font-face-preserve',
      { captureMethod: 'optimal' }
    );

    // SolidBlock 'A' at t=0 fills (10..90, 20..100) -> top-left (15, 25) & top-right (85, 25) are solid green
    expect(getPixelRGBA(startFrame, 15, 25).g).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 85, 25).g).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 135, 25).g).toBeLessThan(50);

    // At t=0.5s, x=60 fills (60..140, 20..100) -> (15, 25) is black, (135, 25) is solid green
    expect(getPixelRGBA(midFrame, 15, 25).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 135, 25).g).toBeGreaterThan(200);
  });

  test('snapshots non-CSS SMIL animVal attributes & animateMotion, and shows non-blocking warning for unsupported SMIL', async ({
    page,
  }, testInfo) => {
    const { startFrame, midFrame } = await renderFixtureToPngFrames(
      page,
      testInfo,
      'smil-animval',
      {
        captureMethod: 'optimal',
        expectWarningSubstring: 'animateColor',
      }
    );

    // 1. polygon points expands past x=75 by t=0.5s
    expect(getPixelRGBA(startFrame, 75, 22).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 75, 22).r).toBeGreaterThan(200);

    // 2. path d extends past x=75 by t=0.5s
    expect(getPixelRGBA(startFrame, 75, 55).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 75, 55).g).toBeGreaterThan(200);

    // 3. gradientTransform (90deg) + stop offset shift rotates/pushes red stop across (70, 96)
    const gStartLeft = getPixelRGBA(startFrame, 20, 88);
    const gMidLeft = getPixelRGBA(midFrame, 20, 88);
    expect(gStartLeft.r).toBeGreaterThan(180);
    expect(gMidLeft.r).toBeGreaterThan(180);
    const gStartBottom = getPixelRGBA(startFrame, 70, 96);
    const gMidBottom = getPixelRGBA(midFrame, 70, 96);
    expect(Math.abs(gMidBottom.r - gStartBottom.r)).toBeGreaterThan(40);

    // 4. feGaussianBlur stdDeviation spills yellow outside crisp box edge at (154, 30)
    expect(getPixelRGBA(startFrame, 154, 30).r).toBeLessThan(20);
    expect(getPixelRGBA(midFrame, 154, 30).r).toBeGreaterThan(20);

    // 5. animateMotion inside translated <g> moves cyan dot from (20, 125) to (100, 125)
    expect(getPixelRGBA(startFrame, 20, 125).g).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 100, 125).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 20, 125).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 100, 125).g).toBeGreaterThan(200);

    // 6. textPath startOffset shifts magenta block rightward
    expect(getPixelRGBA(startFrame, 25, 198).r).toBeGreaterThan(150);
    expect(getPixelRGBA(midFrame, 25, 198).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 110, 198).r).toBeGreaterThan(150);
  });

  test('snapshots SMIL viewBox animation across frames', async ({
    page,
  }, testInfo) => {
    const { startFrame, midFrame } = await renderFixtureToPngFrames(
      page,
      testInfo,
      'smil-viewbox',
      { captureMethod: 'optimal' }
    );

    // At t=0 viewBox is 0 0 200 100 -> green rect covers x=0..50, so (60, 25) is black
    expect(getPixelRGBA(startFrame, 60, 25).g).toBeLessThan(50);
    // At t=0.5s viewBox is 0 0 150 75 -> green rect scales to x=0..66.7, so (60, 25) is green
    expect(getPixelRGBA(midFrame, 60, 25).g).toBeGreaterThan(200);
  });
});
