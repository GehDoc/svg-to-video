import type { Page } from 'puppeteer';
import { seekAnimations } from '#shared/animation-engine.js';
import { assertCanvasDimensions } from '#shared/dimensionUtils.js';
import {
  SAFE_FONT_DATA_URI_RE,
  SAFE_RASTER_DATA_URI_RE,
  type InputSource,
} from '#shared/inputFormats/index.js';
import type { CLIRendererStrategy, CLISetupOptions } from './types.js';

const SAFE_SVG_DATA_URI_RE =
  /^data:image\/svg\+xml(?:;[a-z0-9=_-]+)*(?:;base64)?,/i;

export class SvgCLIStrategy implements CLIRendererStrategy {
  readonly formatId = 'svg';

  async setupPage(
    page: Page,
    source: InputSource,
    options: CLISetupOptions
  ): Promise<void> {
    if (typeof source.data !== 'string') {
      throw new Error('SvgCLIStrategy requires UTF-8 string SVG content.');
    }

    assertCanvasDimensions(options.width, options.height, 'CLI SVG viewport', {
      requireInteger: true,
    });

    // Block external network/file requests inside headless Chromium as defense-in-depth
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.isInterceptResolutionHandled()) return;
      const url = request.url();
      if (
        url === 'about:blank' ||
        SAFE_RASTER_DATA_URI_RE.test(url) ||
        SAFE_FONT_DATA_URI_RE.test(url) ||
        SAFE_SVG_DATA_URI_RE.test(url)
      ) {
        void request.continue();
      } else {
        void request.abort('blockedbyclient');
      }
    });

    await page.setContent(source.data, { waitUntil: 'domcontentloaded' });

    const hasSvgElement = await page.evaluate(() =>
      Boolean(document.querySelector('svg'))
    );
    if (!hasSvgElement) {
      throw new Error(
        'Rendered SVG document does not contain a root <svg> element.'
      );
    }

    await page.addStyleTag({
      content: `
        html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
        body > svg, :root > svg { width: 100%; height: 100%; display: block; }
      `.trim(),
    });

    if (options.transparent) {
      await page.evaluate(() => {
        document.documentElement.style.setProperty(
          'background',
          'transparent',
          'important'
        );
        document.body?.style.setProperty(
          'background',
          'transparent',
          'important'
        );
      });
    } else if (options.bgColor) {
      await page.evaluate((bgColor: string) => {
        document.documentElement.style.setProperty(
          'background-color',
          bgColor,
          'important'
        );
        document.body?.style.setProperty(
          'background-color',
          bgColor,
          'important'
        );
      }, options.bgColor);
    }
  }

  async seekFrame(page: Page, timeMs: number): Promise<void> {
    await page.evaluate(seekAnimations, timeMs);
  }
}
