import type { Page } from 'puppeteer';
import {
  SAFE_FONT_DATA_URI_RE,
  SAFE_RASTER_DATA_URI_RE,
} from '#shared/inputFormats/index.js';
import {
  buildSvgSandboxCsp,
  SAFE_SVG_DATA_URI_RE,
  type SvgSandboxCspOptions,
} from '#shared/svgSecurity.js';
import { PUPPETEER_OP_TIMEOUT_MS } from '../utils/puppeteerLifecycle.js';

export interface StrictPageRequestFilterOptions {
  allowSvgDataUri?: boolean;
}

export interface SandboxedCliShellOptions extends StrictPageRequestFilterOptions {
  cspOptions: SvgSandboxCspOptions;
  headExtraHtml?: string;
  bodyHtml?: string;
  timeoutMs?: number;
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

/**
 * Attaches the strict request filter, loads a minimal CSP-protected HTML5 shell,
 * and latches `markShellLoaded()` so subsequent navigations are aborted.
 */
export async function loadSandboxedCliShell(
  page: Page,
  options: SandboxedCliShellOptions
): Promise<void> {
  const { markShellLoaded } = await attachStrictPageRequestFilter(page, {
    allowSvgDataUri: options.allowSvgDataUri,
  });
  const cspContent = buildSvgSandboxCsp(options.cspOptions);

  await page.setContent(
    `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${cspContent}" />
    <meta http-equiv="x-dns-prefetch-control" content="off" />
    <meta name="referrer" content="no-referrer" />
    ${options.headExtraHtml ?? ''}
  </head>
  <body>${options.bodyHtml ?? ''}</body>
</html>`,
    {
      waitUntil: 'domcontentloaded',
      timeout: options.timeoutMs ?? PUPPETEER_OP_TIMEOUT_MS,
    }
  );
  markShellLoaded();
}
