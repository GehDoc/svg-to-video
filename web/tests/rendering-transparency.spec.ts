import { test, expect } from '@playwright/test';
import {
  hasAlphaStream,
  isPixelTransparent,
  extractFrame,
  getFixturePath,
  getPixelRGBA,
  getFrameCount,
  getVideoColorSpaceMetadata,
  ensureOutputDir,
} from '../../tests/helpers/e2e.js';
import { parseWebpInfo } from '../../shared/webpMuxer.js';
import {
  getTestOutputPath,
  exportStudioVideo,
  gotoIsolated,
} from './helpers/web-e2e.js';

const TEST_DURATION = '0.5';
const TEST_FPS = '10';
const TEST_BG_COLOR = '#ff0000';

// Ensure output dir for E2E verification
ensureOutputDir();

test.describe('Rendering Pipeline: Transparency & Backgrounds', () => {
  test('should successfully render an SVG into an MP4 (opaque with background backfilling)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'mp4',
      isTransparent: false,
      backgroundColor: TEST_BG_COLOR,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.mp4');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);
    expect(getVideoColorSpaceMetadata(outputPath)).toEqual({
      color_space: 'bt709',
      color_primaries: 'bt709',
      color_transfer: 'iec61966-2-1',
      color_range: 'pc',
    });
    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    const pixel = getPixelRGBA(framePath, 10, 10);

    expect(pixel.r).toBeGreaterThan(240);
    expect(pixel.g).toBeLessThan(15);
    expect(pixel.b).toBeLessThan(15);
    expect(pixel.a).toBe(255);
  });

  test('should successfully render an SVG into a WebM with transparency and zero CSP violations', async ({
    page,
  }, testInfo) => {
    const cspErrors: string[] = [];
    page.on('console', (msg) => {
      if (
        msg.type() === 'error' &&
        /Content Security Policy|securitypolicyviolation/i.test(msg.text())
      ) {
        cspErrors.push(msg.text());
      }
    });
    await page.addInitScript(() => {
      const target = window as unknown as { __cspViolations?: string[] };
      target.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        target.__cspViolations?.push(
          `${event.violatedDirective}:${event.blockedURI}`
        );
      });
    });

    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'webm',
      isTransparent: true,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.webm');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    expect(isPixelTransparent(framePath, 10, 10)).toBe(true);
    expect(hasAlphaStream(outputPath)).toBe(true);
    expect(getVideoColorSpaceMetadata(outputPath)).toEqual({
      color_space: 'bt709',
      color_primaries: 'bt709',
      color_transfer: 'iec61966-2-1',
      color_range: 'pc',
    });

    const cspViolations = await page.evaluate(
      () =>
        (window as unknown as { __cspViolations?: string[] }).__cspViolations ??
        []
    );
    expect(cspViolations).toEqual([]);
    expect(cspErrors).toEqual([]);
  });

  test('should successfully render an SVG into a WebM (opaque with background backfilling)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'webm',
      isTransparent: false,
      backgroundColor: TEST_BG_COLOR,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.webm');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(getVideoColorSpaceMetadata(outputPath)).toEqual({
      color_space: 'bt709',
      color_primaries: 'bt709',
      color_transfer: 'iec61966-2-1',
      color_range: 'pc',
    });

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    const pixel = getPixelRGBA(framePath, 10, 10);

    expect(pixel.r).toBeGreaterThan(240);
    expect(pixel.g).toBeLessThan(15);
    expect(pixel.b).toBeLessThan(15);
    expect(pixel.a).toBe(255);
  });

  test('should successfully render an SVG into an aPNG with transparency', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'apng',
      isTransparent: true,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.png');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);
    expect(hasAlphaStream(outputPath)).toBe(true);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    expect(isPixelTransparent(framePath, 10, 10)).toBe(true);
  });

  test('should successfully render an SVG into an aPNG (opaque with background backfilling)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'apng',
      isTransparent: false,
      backgroundColor: TEST_BG_COLOR,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.png');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    const pixel = getPixelRGBA(framePath, 10, 10);

    expect(pixel.r).toBeGreaterThan(240);
    expect(pixel.g).toBeLessThan(15);
    expect(pixel.b).toBeLessThan(15);
    expect(pixel.a).toBe(255);
  });

  test('should successfully render an SVG into a transparent GIF (GIF89a)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'gif',
      isTransparent: true,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.gif');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    expect(isPixelTransparent(framePath, 10, 10)).toBe(true);
  });

  test('should successfully render an SVG into an opaque GIF (with background backfilling)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'gif',
      isTransparent: false,
      backgroundColor: TEST_BG_COLOR,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.gif');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    const pixel = getPixelRGBA(framePath, 10, 10);

    expect(pixel.r).toBeGreaterThan(240);
    expect(pixel.g).toBeLessThan(15);
    expect(pixel.b).toBeLessThan(15);
    expect(pixel.a).toBe(255);
  });

  test('should successfully render an SVG into an animated transparent WebP and decode via ImageDecoder', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'webp',
      isTransparent: true,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.webp');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);
    expect(hasAlphaStream(outputPath)).toBe(true);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    expect(isPixelTransparent(framePath, 10, 10)).toBe(true);

    // Verify end-to-end decoding of first, final, and loop-restart frames via Chromium's ImageDecoder.
    // Checking fLast and fLoopBack proves delta-cropped ANMF frames (`DISPOSE_NONE | NO_BLEND`)
    // overwrite the circle's prior position (50, 50) without ghosting, render its progressed
    // position (t = 0.4s -> cx = 110), and cleanly reset the full canvas on loop restart.
    const fs = await import('node:fs');
    const webpBytes = fs.readFileSync(outputPath);
    const webpInfo = parseWebpInfo(webpBytes);
    expect(webpInfo.width).toBe(400);
    expect(webpInfo.height).toBe(100);
    expect(webpInfo.frames?.[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      disposeToBackground: false,
      blend: false,
    });
    expect(
      webpInfo.frames
        ?.slice(1)
        .some((f) => f.width < 400 || f.height < 100 || f.x > 0 || f.y > 0)
    ).toBe(true);

    const webpBase64 = webpBytes.toString('base64');
    const decoded = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const decoder = new ImageDecoder({ data: bytes, type: 'image/webp' });
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack!;

      const sampleFrame = (frame: VideoFrame) => {
        const canvas = new OffscreenCanvas(
          frame.displayWidth,
          frame.displayHeight
        );
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(frame, 0, 0);
        return {
          outer: Array.from(ctx.getImageData(10, 10, 1, 1).data),
          startCenter: Array.from(ctx.getImageData(50, 50, 1, 1).data),
          progressedCenter: Array.from(ctx.getImageData(110, 50, 1, 1).data),
        };
      };

      const f0 = await decoder.decode({ frameIndex: 0 });
      const fLast = await decoder.decode({ frameIndex: track.frameCount - 1 });
      const fLoopRestart = await decoder.decode({ frameIndex: 0 });
      const first = sampleFrame(f0.image);
      const last = sampleFrame(fLast.image);
      const loopRestart = sampleFrame(fLoopRestart.image);
      f0.image.close();
      fLast.image.close();
      fLoopRestart.image.close();
      decoder.close();
      return { frameCount: track.frameCount, first, last, loopRestart };
    }, webpBase64);

    expect(decoded.frameCount).toBe(5);
    expect(decoded.first.outer[3]).toBeLessThanOrEqual(5);
    expect(decoded.first.startCenter[3]).toBeGreaterThan(240);
    expect(decoded.last.outer[3]).toBeLessThanOrEqual(5);
    expect(decoded.last.startCenter[3]).toBeLessThanOrEqual(5);
    expect(decoded.last.progressedCenter[3]).toBeGreaterThan(240);
    expect(decoded.loopRestart.startCenter[3]).toBeGreaterThan(240);
    expect(decoded.loopRestart.progressedCenter[3]).toBeLessThanOrEqual(5);
  });

  test('should successfully render an SVG into an opaque WebP (with background backfilling)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'webp',
      isTransparent: false,
      backgroundColor: TEST_BG_COLOR,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.webp');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(getFrameCount(outputPath)).toBe(5);

    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    const pixel = getPixelRGBA(framePath, 10, 10);

    expect(pixel.r).toBeGreaterThan(240);
    expect(pixel.g).toBeLessThan(15);
    expect(pixel.b).toBeLessThan(15);
    expect(pixel.a).toBe(255);
  });

  test('should disable transparency and group MOV under Standard when switching from WebM', async ({
    page,
  }) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible();
    await expect(loadingPanel).toBeHidden();

    await page.setInputFiles('input[type="file"]', svgPath);

    await page.selectOption('#format', 'webm');
    await page.check('#transparent');
    await expect(page.locator('#transparent')).toBeChecked();

    const movOptionGroup = await page
      .locator('#format option[value="mov"]')
      .evaluate((opt) => opt.parentElement?.getAttribute('label'));
    expect(movOptionGroup).toBe('Standard');

    await page.selectOption('#format', 'mov');
    await expect(page.locator('#transparent')).toBeDisabled();
    await expect(page.locator('#transparent')).not.toBeChecked();
    await expect(
      page.getByText(
        /Transparency only supported for formats with alpha channel support\./i
      )
    ).toBeVisible();
  });

  test('should successfully render an SVG into a MOV (opaque with background backfilling)', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const download = await exportStudioVideo(page, svgPath, {
      format: 'mov',
      isTransparent: false,
      backgroundColor: TEST_BG_COLOR,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.mov');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);

    expect(hasAlphaStream(outputPath)).toBe(false);
    expect(getVideoColorSpaceMetadata(outputPath)).toMatchObject({
      color_space: 'bt709',
      color_primaries: 'bt709',
      color_transfer: 'iec61966-2-1',
    });
    const framePath = getTestOutputPath(testInfo, 'frame.png');
    extractFrame(outputPath, framePath);
    const pixel = getPixelRGBA(framePath, 10, 10);

    expect(pixel.r).toBeGreaterThan(240);
    expect(pixel.g).toBeLessThan(15);
    expect(pixel.b).toBeLessThan(15);
    expect(pixel.a).toBe(255);
  });

  test('should allow selecting quality presets uniformly across formats and export successfully', async ({
    page,
  }, testInfo) => {
    await gotoIsolated(page);

    const svgPath = getFixturePath('transparent-loop-test.svg');

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible();
    await expect(loadingPanel).toBeHidden();

    await page.setInputFiles('input[type="file"]', svgPath);

    const qualitySelect = page.locator('#quality');
    await expect(qualitySelect).toHaveValue('high');
    for (const fmt of ['webm', 'mp4', 'webp', 'gif', 'apng']) {
      await page.selectOption('#format', fmt);
      await expect(qualitySelect).toBeEnabled();
    }

    await gotoIsolated(page);
    const download = await exportStudioVideo(page, svgPath, {
      format: 'apng',
      quality: 'very-high',
      isTransparent: true,
      duration: TEST_DURATION,
      fps: TEST_FPS,
    });

    const suggestedName = download.suggestedFilename();
    expect(suggestedName).toBe('transparent-loop-test.png');

    const outputPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(outputPath);
    expect(hasAlphaStream(outputPath)).toBe(true);
    expect(getFrameCount(outputPath)).toBeGreaterThanOrEqual(4);
  });
});
