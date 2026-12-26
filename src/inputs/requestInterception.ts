import type { Page } from 'puppeteer';
import {
  SAFE_FONT_DATA_URI_RE,
  SAFE_RASTER_DATA_URI_RE,
} from '#shared/inputFormats/index.js';
import { SAFE_SVG_DATA_URI_RE } from '#shared/svgSecurity.js';

export interface StrictPageRequestFilterOptions {
  allowSvgDataUri?: boolean;
}

/**
 * Registers a strict request filter before enabling Puppeteer request
 * interception, returning a callback to latch once the initial shell has loaded
 * so subsequent page navigations (including `about:blank`) are aborted.
 */
export async function attachStrictPageRequestFilter(
  page: Page,
  options: StrictPageRequestFilterOptions = {}
): Promise<{ markShellLoaded: () => void }> {
  let shellLoaded = false;

  page.on('request', (request) => {
    if (request.isInterceptResolutionHandled()) return;

    const url = request.url();
    const hasResourceTypeFn = typeof request.resourceType === 'function';
    const resourceType = hasResourceTypeFn ? request.resourceType() : undefined;
    const isNavigation = request.isNavigationRequest?.() ?? false;

    if (shellLoaded && isNavigation) {
      void request.abort('blockedbyclient');
      return;
    }

    if (
      !shellLoaded &&
      url === 'about:blank' &&
      (!hasResourceTypeFn || resourceType === 'document')
    ) {
      void request.continue();
      return;
    }

    if (
      (SAFE_RASTER_DATA_URI_RE.test(url) ||
        (options.allowSvgDataUri && SAFE_SVG_DATA_URI_RE.test(url))) &&
      (!hasResourceTypeFn || resourceType === 'image')
    ) {
      void request.continue();
      return;
    }

    if (
      SAFE_FONT_DATA_URI_RE.test(url) &&
      (!hasResourceTypeFn || resourceType === 'font')
    ) {
      void request.continue();
      return;
    }

    void request.abort('blockedbyclient');
  });

  await page.setRequestInterception(true);

  return {
    markShellLoaded: () => {
      shellLoaded = true;
    },
  };
}
