import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getProbeMetadata,
  SUCCESS_TIMEOUT,
  ensureOutputDir,
} from '../../tests/helpers/e2e.js';
import { getTestOutputPath, gotoIsolated } from './helpers/web-e2e.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Ensure output dir for E2E verification
ensureOutputDir();

test.describe('SVG to Video Golden Path', () => {
  test('should successfully render an SVG into an MP4', async ({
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
    expect(suggestedName).toBe('font-test.mp4');

    // Verify metadata of the downloaded file
    const downloadPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(downloadPath);

    const data = getProbeMetadata(downloadPath);
    expect(data['TAG:title']).toBeUndefined();
    expect(data['TAG:comment']).toMatch(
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
      name: /Export MP4/i,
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
    expect(suggestedName).toBe('font-test.mp4');

    // Verify metadata of the downloaded file
    const downloadPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(downloadPath);

    const data = getProbeMetadata(downloadPath);
    expect(data['TAG:title']).toBe('Web Title');
    expect(data['TAG:comment']).toMatch(
      /^Web Comment \| Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
    );
  });

  test('should render a Lottie (.json) file into MP4 with native FPS, disabled capture method, and Lottie attribution', async ({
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
    const exportButton = page.getByRole('button', { name: /Export MP4/i });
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
    expect(suggestedName).toBe('lottie-dot.mp4');

    const downloadPath = getTestOutputPath(testInfo, suggestedName);
    await download.saveAs(downloadPath);

    const data = getProbeMetadata(downloadPath);
    expect(data['TAG:title']).toBe('Lottie Web');
    expect(data['TAG:comment']).toMatch(
      /^Converted from Lottie JSON by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$/
    );
  });
});
