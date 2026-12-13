import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractFrame,
  getPixelRGBA,
  getProbeMetadata,
  SUCCESS_TIMEOUT,
  ensureOutputDir,
} from '../../tests/helpers/e2e.js';
import { getTestOutputPath, gotoIsolated } from './helpers/web-e2e.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const findTag = (metadata: Record<string, string>, tagName: string) => {
  const lowerTag = tagName.toLowerCase();
  for (const [key, value] of Object.entries(metadata)) {
    const cleanKey = key.replace(/^TAG:/, '').toLowerCase();
    if (cleanKey === lowerTag || cleanKey.endsWith('/' + lowerTag)) {
      return value;
    }
  }
  return undefined;
};

// Ensure output dir for E2E verification
ensureOutputDir();

test.describe('SVG to Video Golden Path', () => {
  test('should successfully render an SVG into a WebM by default', async ({
    page,
  }, testInfo) => {
    // 1. Load the page
    await gotoIsolated(page);

    // Explicitly wait for the loading overlay to go away
    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    // 2. Upload the fixture SVG
    const svgPath = path.resolve(
      __dirname,
      '../../tests/fixtures/font-test.svg'
    );
    await page.setInputFiles('input[type="file"]', svgPath);

    // 3. Configure (use defaults: 1s, 24fps)
    await page.fill('#duration', '1');
    await page.fill('#fps', '24');

    // Assert that the source dimensions are correctly detected
    await expect(page.locator('.meta-item:has-text("Source")')).toContainText(
      '500x300'
    );

    // 4. Trigger Render
    const exportButton = page.getByRole('button', {
      name: /Export/i,
    });
    await exportButton.click();

    // 5. Wait for completion (Success Card appears)
    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    // 6. Verify Result (Download button exists)
    const downloadButton = successCard.getByRole('button', {
      name: 'Download',
      exact: true,
    });
    await expect(downloadButton).toBeVisible();

    // Start waiting for download before clicking
    const downloadPromise = page.waitForEvent('download');
    await downloadButton.click();
    const download = await downloadPromise;

    // Verify download filename
    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('font-test.webm');

    // Verify metadata of the downloaded file
    const downloadPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(downloadPath);

    const data = getProbeMetadata(downloadPath);
    expect(findTag(data, 'title')).toBeUndefined();
    expect(findTag(data, 'comment') || findTag(data, 'description')).toMatch(
      /^Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
    );

    // Verify video element is present
    const video = page.getByTestId('video-preview');
    await expect(video).toBeVisible();
    const videoSrc = await video.getAttribute('src');
    expect(videoSrc).toContain('blob:');

    // 7. Dismiss modal and check Studio return
    const backButton = successCard.getByRole('button', {
      name: 'Back to Studio',
    });
    await backButton.click();
    await expect(successCard).toBeHidden();

    // 8. Assert Studio controls are active again
    const exportButtonAgain = page.getByRole('button', {
      name: /Export/i,
    });
    await expect(exportButtonAgain).toBeEnabled();
  });

  test('should successfully render an SVG with custom metadata', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    // Explicitly wait for the loading overlay to go away
    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const svgPath = path.resolve(
      __dirname,
      '../../tests/fixtures/font-test.svg'
    );
    await page.setInputFiles('input[type="file"]', svgPath);

    // Enter metadata
    await page.fill('#meta-title', 'Web Title');
    await page.fill('#meta-comment', 'Web Comment');

    await page.fill('#duration', '1');
    await page.fill('#fps', '10');

    const exportButton = page.getByRole('button', {
      name: /Export WebM/i,
    });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const downloadButton = successCard.getByRole('button', {
      name: 'Download',
      exact: true,
    });
    const downloadPromise = page.waitForEvent('download');
    await downloadButton.click();
    const download = await downloadPromise;

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('font-test.webm');

    // Verify metadata of the downloaded file
    const downloadPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(downloadPath);

    const data = getProbeMetadata(downloadPath);
    expect(findTag(data, 'title')).toBe('Web Title');
    expect(findTag(data, 'comment') || findTag(data, 'description')).toMatch(
      /^Web Comment \| Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
    );
  });

  test('should render a Lottie (.json) file into WebM by default with native FPS, disabled capture method, and Lottie attribution', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const lottiePath = path.resolve(
      __dirname,
      '../../tests/fixtures/lottie-dot.json'
    );
    await page.setInputFiles('input[type="file"]', lottiePath);

    await expect(page.getByTestId('lottie-renderer')).toBeVisible();
    await expect(page.getByLabel(/Capture Method/i)).toBeDisabled();
    await expect(page.locator('#fps')).toHaveValue('20');
    await expect(page.locator('#duration')).toHaveValue('1');

    await page.fill('#meta-title', 'Lottie Web');
    const exportButton = page.getByRole('button', { name: /Export WebM/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('lottie-dot.webm');

    const downloadPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(downloadPath);

    const data = getProbeMetadata(downloadPath);
    expect(findTag(data, 'title')).toBe('Lottie Web');
    expect(findTag(data, 'comment') || findTag(data, 'description')).toMatch(
      /^Converted from Lottie JSON by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
    );

    const framePath = getTestOutputPath(testInfo, 'lottie-dot-frame-start.png');
    extractFrame(downloadPath, framePath, 0);
    const center = getPixelRGBA(framePath, 100, 100);
    expect(center.b).toBeGreaterThan(180);
    expect(center.b).toBeGreaterThan(center.r + 80);
    const outerStart = getPixelRGBA(framePath, 132, 100);
    expect(outerStart.b - outerStart.r).toBeLessThan(30);

    const laterFramePath = getTestOutputPath(
      testInfo,
      'lottie-dot-frame-later.png'
    );
    extractFrame(downloadPath, laterFramePath, 0.8);
    const outerLater = getPixelRGBA(laterFramePath, 132, 100);
    expect(outerLater.b).toBeGreaterThan(180);
    expect(outerLater.b).toBeGreaterThan(outerLater.r + 80);
  });

  test('should render the Orbit Rings Lottie sample card, live preview, and animated GIF export with non-blank pixels', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const carouselTrack = page.getByTestId('sample-carousel-track');
    const allCards = carouselTrack.locator('.sample-card');
    await expect(allCards).toHaveCount(5);

    // Orbit Rings Lottie sample sits in 2nd position and displays transparent checkerboard
    await expect(allCards.nth(1)).toContainText('Orbit Rings');
    const cardTops = await allCards.evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top))
    );
    expect(new Set(cardTops).size).toBe(1);

    const orbitCard = allCards.nth(1);
    await expect(orbitCard).toBeVisible();
    const orbitPreview = orbitCard.locator('.sample-preview');
    await expect(orbitPreview).toHaveClass(/sample-preview--transparent/);
    await expect(orbitPreview).toHaveCSS(
      'background-image',
      /repeating-conic-gradient/
    );
    const cardCanvas = orbitCard.locator('canvas');
    await expect(cardCanvas).toBeVisible();

    // Verify carousel Next button reveals the 5th sample cleanly on one row
    const nextBtn = page.getByRole('button', { name: /Next samples/i });
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await expect
      .poll(() => carouselTrack.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: /Previous samples/i }).click();
    await expect
      .poll(() => carouselTrack.evaluate((el) => el.scrollLeft))
      .toBe(0);

    const getCanvasDigest = async (locator: typeof cardCanvas) =>
      locator.evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext('2d');
        if (!ctx) return { nonZero: 0, hash: 0 };
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let nonZero = 0;
        let hash = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 0) {
            nonZero += 1;
            hash =
              (hash * 31 +
                pixels[i] +
                pixels[i + 1] +
                pixels[i + 2] +
                (i % 97)) >>>
              0;
          }
        }
        return { nonZero, hash };
      });

    await expect
      .poll(async () => (await getCanvasDigest(cardCanvas)).nonZero, {
        timeout: 10000,
      })
      .toBeGreaterThan(1000);

    const cardStaticDigest = await getCanvasDigest(cardCanvas);
    await orbitCard.hover();
    await expect
      .poll(async () => (await getCanvasDigest(cardCanvas)).hash, {
        timeout: 5000,
      })
      .not.toBe(cardStaticDigest.hash);

    // Move mouse away: sample card must pause on its current frame, not reset to frame 0
    await page.mouse.move(0, 0);
    await page.waitForTimeout(150);
    const pausedDigest = await getCanvasDigest(cardCanvas);
    expect(pausedDigest.hash).not.toBe(cardStaticDigest.hash);
    await page.waitForTimeout(250);
    const pausedLaterDigest = await getCanvasDigest(cardCanvas);
    expect(pausedLaterDigest.hash).toBe(pausedDigest.hash);

    await orbitCard.locator('button.sample-btn').click();

    const previewCanvas = page.locator(
      '[data-testid="lottie-renderer"] canvas'
    );
    await expect(previewCanvas).toBeVisible();

    await expect
      .poll(async () => (await getCanvasDigest(previewCanvas)).nonZero, {
        timeout: 10000,
      })
      .toBeGreaterThan(1000);

    // Studio preview should stay paused on frame 0 until deterministic frame-by-frame export capture
    const firstDigest = await getCanvasDigest(previewCanvas);
    await page.waitForTimeout(350);
    const heldDigest = await getCanvasDigest(previewCanvas);
    expect(heldDigest.hash).toBe(firstDigest.hash);

    await page.selectOption('#format', 'gif');
    await page.fill('#duration', '1');
    const exportButton = page.getByRole('button', { name: /Export GIF/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('orbit-rings.gif');

    const gifPath = getTestOutputPath(testInfo, 'orbit-rings.gif');
    await download.saveAs(gifPath);

    const framePath = getTestOutputPath(
      testInfo,
      'orbit-rings-frame-start.png'
    );
    extractFrame(gifPath, framePath, 0);
    const center = getPixelRGBA(framePath, 200, 200);
    expect(center.b).toBeGreaterThan(180);
    expect(center.b).toBeGreaterThan(center.r + 80);
    // Core Pulse starts at scale 80% (radius 44px), so (250, 200) is uncovered at t=0
    const pulseEdgeStart = getPixelRGBA(framePath, 250, 200);
    expect(pulseEdgeStart.b - pulseEdgeStart.r).toBeLessThan(30);

    const laterFramePath = getTestOutputPath(
      testInfo,
      'orbit-rings-frame-later.png'
    );
    extractFrame(gifPath, laterFramePath, 0.75);
    // By t=0.75s Core Pulse expands past 50px radius to cover (250, 200) in indigo
    const pulseEdgeLater = getPixelRGBA(laterFramePath, 250, 200);
    expect(pulseEdgeLater.b).toBeGreaterThan(180);
    expect(pulseEdgeLater.b).toBeGreaterThan(pulseEdgeLater.r + 80);
  });

  test('should render animated SVG progression across frames in Web Studio', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const svgPath = path.resolve(
      __dirname,
      '../../tests/fixtures/transparent-loop-test.svg'
    );
    await page.setInputFiles('input[type="file"]', svgPath);

    await page.selectOption('#format', 'gif');
    await page.fill('#duration', '1');
    await page.fill('#fps', '10');
    const exportButton = page.getByRole('button', { name: /Export GIF/i });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const downloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const download = await downloadPromise;

    const gifPath = getTestOutputPath(testInfo, 'transparent-loop-test.gif');
    await download.saveAs(gifPath);

    const frameStart = getTestOutputPath(testInfo, 'svg-loop-start.png');
    const frameLater = getTestOutputPath(testInfo, 'svg-loop-later.png');
    extractFrame(gifPath, frameStart, 0);
    extractFrame(gifPath, frameLater, 0.9);

    // Circle moves right from cx=50 at t=0 to cx=185 at t=0.9s
    const startCenter = getPixelRGBA(frameStart, 50, 50);
    expect(startCenter.b).toBeGreaterThan(180);
    expect(startCenter.b).toBeGreaterThan(startCenter.r + 80);
    const startTarget = getPixelRGBA(frameStart, 185, 50);
    expect(startTarget.b - startTarget.r).toBeLessThan(30);

    const laterTarget = getPixelRGBA(frameLater, 185, 50);
    expect(laterTarget.b).toBeGreaterThan(180);
    expect(laterTarget.b).toBeGreaterThan(laterTarget.r + 80);
    const laterOrigin = getPixelRGBA(frameLater, 50, 50);
    expect(laterOrigin.b - laterOrigin.r).toBeLessThan(30);
  });

  test('should preserve portrait aspect ratio for Lottie canvas on desktop monitor viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const portraitLottie = JSON.stringify({
      v: '5.7.4',
      nm: 'Portrait Dot',
      fr: 24,
      ip: 0,
      op: 24,
      w: 500,
      h: 1000,
      ddd: 0,
      assets: [],
      layers: [],
    });

    await page.setInputFiles('input[type="file"]', {
      name: 'portrait.json',
      mimeType: 'application/json',
      buffer: Buffer.from(portraitLottie),
    });

    const canvas = page.locator('[data-testid="lottie-renderer"] canvas');
    await expect(canvas).toBeVisible();
    await expect
      .poll(async () => {
        const box = await canvas.boundingBox();
        return box && box.width > 0 ? box.height / box.width : 0;
      })
      .toBeCloseTo(2, 1);
  });

  test('should upload, preview, and convert binary .lottie and .tgs files into WebM with format attribution', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const dotLottiePath = path.resolve(
      __dirname,
      '../../tests/fixtures/lottie-dot.lottie'
    );
    await page.setInputFiles('input[type="file"]', dotLottiePath);

    await expect(page.getByTestId('lottie-renderer')).toBeVisible();
    await expect(page.getByLabel(/Capture Method/i)).toBeDisabled();
    await expect(page.locator('#fps')).toHaveValue('20');
    await expect(page.locator('#duration')).toHaveValue('1');

    await page.getByRole('button', { name: /Export WebM/i }).click();
    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const dotDownloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const dotDownload = await dotDownloadPromise;
    expect(dotDownload.suggestedFilename()).toBe('lottie-dot.webm');
    const dotOut = getTestOutputPath(testInfo, 'from-dotlottie.webm');
    await dotDownload.saveAs(dotOut);
    const dotMeta = getProbeMetadata(dotOut);
    expect(
      findTag(dotMeta, 'comment') || findTag(dotMeta, 'description')
    ).toMatch(/^Converted from dotLottie by svg-to-video/);

    // Clear and upload Telegram .tgs file
    await successCard.getByRole('button', { name: /Back to Studio/i }).click();
    const tgsPath = path.resolve(
      __dirname,
      '../../tests/fixtures/lottie-dot.tgs'
    );
    await page.setInputFiles('input[type="file"]', tgsPath);

    await expect(page.getByTestId('lottie-renderer')).toBeVisible();
    await expect(page.locator('#fps')).toHaveValue('20');
    await page.getByRole('button', { name: /Export WebM/i }).click();
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    const tgsDownloadPromise = page.waitForEvent('download');
    await successCard
      .getByRole('button', { name: 'Download', exact: true })
      .click();
    const tgsDownload = await tgsDownloadPromise;
    expect(tgsDownload.suggestedFilename()).toBe('lottie-dot.webm');
    const tgsOut = getTestOutputPath(testInfo, 'from-tgs.webm');
    await tgsDownload.saveAs(tgsOut);
    const tgsMeta = getProbeMetadata(tgsOut);
    expect(
      findTag(tgsMeta, 'comment') || findTag(tgsMeta, 'description')
    ).toMatch(/^Converted from TGS by svg-to-video/);
  });
});
