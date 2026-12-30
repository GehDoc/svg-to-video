import { test, expect } from '@playwright/test';
import { getFixturePath, SUCCESS_TIMEOUT } from '../../tests/helpers/e2e.js';

test.describe('SVG to Video Web Smoke Test', () => {
  test('should load the page and show the correct title', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/SVG to Video/);
    await expect(page.locator('.header-title')).toContainText('SVG to Video');
  });

  test('should have a disabled render button by default', async ({ page }) => {
    await page.goto('/');
    const renderButton = page.getByRole('button', {
      name: /Export WebM|Processing/i,
    });
    await expect(renderButton).toBeDisabled();
    await expect(renderButton).toContainText('Export WEBM');
  });

  test('should display all 7 format pills and keep scroll cue visible within 1280x720 fold', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await expect(page.locator('.landing-view .format-pill')).toHaveCount(7);
    const scrollCue = page.locator('.studio-scroll-cue');
    await expect(scrollCue).toBeVisible();
    const box = await scrollCue.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(720);
  });

  test('should have configuration inputs', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('label[for="quality"]')).toBeVisible();
    await expect(page.locator('label[for="duration"]')).toBeVisible();
    await expect(page.locator('label[for="hold"]')).toBeVisible();
    await expect(page.locator('label[for="fps"]')).toBeVisible();
    await expect(page.locator('label[for="resolution"]')).toBeVisible();
  });

  test('should have a valid sitemap.xml with weekly change frequency', async ({
    page,
  }) => {
    const response = await page.goto('/sitemap.xml');
    expect(response?.status()).toBe(200);
    const body = await response?.text();
    expect(body).toContain('<loc>https://gehdoc.github.io/svg-to-video/</loc>');
    expect(body).toContain('<changefreq>weekly</changefreq>');
  });

  test('should keep home page indexable with canonical URL, icons, CLI/MCP description, and JSON-LD', async ({
    page,
  }) => {
    await page.goto('/');
    const canonicalLink = page.locator('link[rel="canonical"]');
    await expect(canonicalLink).toHaveCount(1);
    await expect(canonicalLink).toHaveAttribute(
      'href',
      'https://gehdoc.github.io/svg-to-video/'
    );

    const robotsMeta = page.locator('meta[name="robots"]');
    await expect(robotsMeta).toHaveCount(0);

    const descriptionMeta = page.locator('meta[name="description"]');
    await expect(descriptionMeta).toHaveAttribute('content', /\bCLI\b/i);
    await expect(descriptionMeta).toHaveAttribute('content', /\bMCP\b/i);

    const iconHrefs = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
    expect(iconHrefs.some((h) => h.endsWith('/favicon-48x48.png'))).toBe(true);
    expect(iconHrefs.some((h) => h.endsWith('/favicon-96x96.png'))).toBe(true);
    expect(iconHrefs.some((h) => h.endsWith('/icon-192x192.png'))).toBe(true);
    expect(iconHrefs.some((h) => h.endsWith('/apple-touch-icon.png'))).toBe(
      true
    );
    expect(iconHrefs.some((h) => h.endsWith('/favicon.svg'))).toBe(true);

    const jsonLdRaw = await page
      .locator('script[type="application/ld+json"]')
      .textContent();
    expect(jsonLdRaw).toBeTruthy();
    const jsonLd = JSON.parse(jsonLdRaw!);
    expect(Array.isArray(jsonLd['@graph'])).toBe(true);
    const webSite = jsonLd['@graph'].find(
      (n: Record<string, unknown>) => n['@type'] === 'WebSite'
    );
    const webApp = jsonLd['@graph'].find(
      (n: Record<string, unknown>) => n['@type'] === 'WebApplication'
    );
    expect(webSite?.publisher?.['@type']).toBe('Organization');
    expect(webSite?.publisher?.logo?.url).toContain('icon-192x192.png');
    expect(webApp?.name).toBe('SVG to Video');
  });

  test('should allow crawling Storybook in robots.txt so crawlers see noindex', async ({
    page,
  }) => {
    const response = await page.goto('/robots.txt');
    expect(response?.status()).toBe(200);
    const body = await response?.text();
    expect(body).toContain('Allow: /');
    expect(body).not.toContain('Disallow: /storybook');
    expect(body).toContain(
      'Sitemap: https://gehdoc.github.io/svg-to-video/sitemap.xml'
    );
  });

  test('should declare Storybook manager and preview as non-indexable in head templates', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dirname = path.dirname(fileURLToPath(import.meta.url));
    const managerHead = fs.readFileSync(
      path.resolve(dirname, '../.storybook/manager-head.html'),
      'utf-8'
    );
    const previewHead = fs.readFileSync(
      path.resolve(dirname, '../.storybook/preview-head.html'),
      'utf-8'
    );

    expect(managerHead).toContain(
      '<meta name="robots" content="noindex, nofollow" />'
    );
    expect(previewHead).toContain(
      '<meta name="robots" content="noindex, nofollow" />'
    );
  });

  test('should apply mobile layout breakpoint on small screen', async ({
    page,
  }) => {
    // Set viewport to mobile size
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');

    const layout = page.locator('.studio-layout');
    await expect(layout).toBeVisible();

    // Verify computed style for mobile breakpoint
    await expect(layout).toHaveCSS('flex-direction', 'column');
  });

  test('should allow opening sample modal, selecting a sample, and resetting via header home link', async ({
    page,
  }) => {
    await page.goto('/');
    const landingView = page.locator('.landing-view');
    await expect(landingView).toBeVisible();

    // 1. Click Browse Samples button in ConfigPanel
    const browseBtn = page.getByRole('button', {
      name: /Browse sample animations/i,
    });
    await expect(browseBtn).toBeVisible();
    await browseBtn.click();

    // 2. Sample modal should be open
    const modal = page.getByRole('dialog', { name: /Sample Animations/i });
    await expect(modal).toBeVisible();

    // 3. Select a sample from within the modal
    await modal
      .locator('.sample-card', {
        has: page.getByRole('heading', { name: 'Radar Scanner', exact: true }),
      })
      .getByRole('button', { name: /Try This Sample/i })
      .click();

    // 4. Modal closes and RenderingView / preview monitor is visible
    await expect(modal).toBeHidden();
    await expect(landingView).toBeHidden();
    const monitorBox = await page.locator('.renderer-monitor').boundingBox();
    const overlayBox = await page.locator('.progress-overlay').boundingBox();
    expect(monitorBox).not.toBeNull();
    expect(overlayBox).not.toBeNull();
    expect(Math.abs(monitorBox!.width - overlayBox!.width)).toBeLessThanOrEqual(
      1
    );
    const clearBtn = page.getByRole('button', {
      name: /Clear active animation and return to home screen/i,
    });
    await expect(clearBtn).toBeEnabled();

    // 5. Click Header Home link to reset back to LandingView
    const homeLink = page.getByRole('button', {
      name: /SVG to Video/i,
    });
    await homeLink.click();

    // 6. LandingView is restored without full page reload
    await expect(landingView).toBeVisible();
    await expect(clearBtn).toBeDisabled();
  });

  test('should allow clearing loaded SVG via ConfigPanel clear button', async ({
    page,
  }) => {
    await page.goto('/');
    const landingView = page.locator('.landing-view');
    await expect(landingView).toBeVisible();

    const clearBtn = page.getByRole('button', {
      name: /Clear active animation and return to home screen/i,
    });
    await expect(clearBtn).toBeDisabled();

    // Select sample from LandingView
    await page
      .locator('.sample-card', {
        has: page.getByRole('heading', { name: 'Rocket Launch', exact: true }),
      })
      .getByRole('button', { name: /Try This Sample/i })
      .click();

    await expect(landingView).toBeHidden();
    await expect(clearBtn).toBeEnabled();

    // Click clear button
    await clearBtn.click();

    // LandingView is restored
    await expect(landingView).toBeVisible();
    await expect(clearBtn).toBeDisabled();
  });

  test('should show transparent checkerboard on mobile live preview in light and dark modes', async ({
    page,
  }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 375, height: 667 });
      await page.goto('/');

      await page
        .locator('.sample-card', {
          has: page.getByRole('heading', {
            name: 'Loading Spinner',
            exact: true,
          }),
        })
        .getByRole('button', { name: /Try This Sample/i })
        .click();

      const viewport = page.locator('.monitor-viewport');
      await expect(viewport).toBeVisible();
      const mobileMonitorBox = await page
        .locator('.renderer-monitor')
        .boundingBox();
      const mobileOverlayBox = await page
        .locator('.progress-overlay')
        .boundingBox();
      expect(mobileMonitorBox).not.toBeNull();
      expect(mobileOverlayBox).not.toBeNull();
      expect(
        Math.abs(mobileMonitorBox!.width - mobileOverlayBox!.width)
      ).toBeLessThanOrEqual(1);
      await expect(viewport).toHaveClass(/monitor-viewport--transparent/);
      await expect(viewport).toHaveCSS(
        'background-image',
        /repeating-conic-gradient/
      );

      const viewportBox = await viewport.boundingBox();
      expect(viewportBox).not.toBeNull();
      expect(viewportBox!.height).toBeGreaterThanOrEqual(200);

      const iframe = page.locator('iframe[title="svg-renderer"]');
      await expect(iframe).toBeVisible();
      const iframeBox = await iframe.boundingBox();
      expect(iframeBox).not.toBeNull();
      // 400x400 square SVG should keep ~1:1 aspect ratio on mobile instead of stretching vertically
      expect(Math.abs(iframeBox!.width - iframeBox!.height)).toBeLessThan(2);
    }

    // Verify tall portrait SVG preserves aspect ratio when height-constrained by 60vh
    await page.setInputFiles(
      'input[type="file"]',
      getFixturePath('portrait-circle.svg')
    );
    const portraitIframe = page.locator('iframe[title="svg-renderer"]');
    await expect(portraitIframe).toBeVisible();
    await expect
      .poll(async () => {
        const box = await portraitIframe.boundingBox();
        return box ? box.height / box.width : 0;
      })
      .toBeCloseTo(2, 1);
  });

  test('should show SuccessView checkerboard, support actions, celebration, and scroll mobile back to 1. Source', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');

    const loadingPanel = page.locator('.seo-fallback');
    await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
    await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

    const svgPath = getFixturePath('transparent-loop-test.svg');
    await page.setInputFiles('input[type="file"]', svgPath);
    await page.selectOption('#format', 'gif');
    await page.check('#transparent');
    await page.fill('#duration', '0.3');
    await page.fill('#fps', '10');

    const exportBtn = page.getByRole('button', { name: /Export GIF/i });
    await expect(exportBtn).toBeEnabled();
    await exportBtn.click();

    const successCard = page.locator('.success-card');
    await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

    // Mobile export scrolls #studio-monitor below header and unsticks .render-actions
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const el = document.getElementById('studio-monitor');
          return el ? el.getBoundingClientRect().top : -1;
        });
      })
      .toBeGreaterThanOrEqual(40);
    const monitorTop = await page.evaluate(
      () =>
        document.getElementById('studio-monitor')?.getBoundingClientRect().top
    );
    expect(monitorTop).toBeLessThan(120);
    await expect(page.locator('.render-actions')).toHaveClass(/is-locked/);
    await expect(page.locator('.render-actions')).toHaveCSS(
      'position',
      'static'
    );

    const successPreview = successCard.locator('.success-preview');
    await expect(successPreview).toHaveClass(/success-preview--transparent/);
    await expect(successPreview).toHaveCSS(
      'background-image',
      /repeating-conic-gradient/
    );

    const support = successCard.locator('.success-support');
    await expect(support.getByRole('link', { name: /Star/i })).toBeVisible();
    await expect(
      support.getByRole('link', { name: /Sponsor me on GitHub/i })
    ).toBeVisible();

    await expect(page.locator('.header-star-btn')).toHaveClass(
      /is-celebrating/
    );
    await expect(page.locator('.header-sponsor-btn')).toHaveClass(
      /is-celebrating/
    );

    const backButton = successCard.getByRole('button', {
      name: 'Back to Studio',
    });
    await backButton.scrollIntoViewIfNeeded();
    await backButton.click();

    await expect(successCard).toBeHidden();
    await expect(page.locator('.header-star-btn')).not.toHaveClass(
      /is-celebrating/
    );

    // Wait for smooth scroll to settle on #studio-source (1. Source)
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const el = document.getElementById('studio-source');
          if (!el) return -1;
          return el.getBoundingClientRect().top;
        });
      })
      .toBeGreaterThanOrEqual(40);

    const sourceTop = await page.evaluate(
      () =>
        document.getElementById('studio-source')?.getBoundingClientRect().top
    );
    expect(sourceTop).toBeLessThan(120);
  });
});
