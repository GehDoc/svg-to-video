import type { Page } from 'puppeteer';
import { seekAnimations } from '#shared/animation-engine.js';
import { assertCanvasDimensions } from '#shared/dimensionUtils.js';
import type { InputSource } from '#shared/inputFormats/index.js';
import { buildSvgSandboxCsp, mountSanitizedSvg } from '#shared/svgSecurity.js';
import { isMcpHostedEnv } from '../utils/mcpConfig.js';
import { attachStrictPageRequestFilter } from './requestInterception.js';
import type { CLIRendererStrategy, CLISetupOptions } from './types.js';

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

    const allowScripts = Boolean(options.allowScripts);
    if (allowScripts && isMcpHostedEnv()) {
      throw new Error(
        'Script execution in SVG rendering is forbidden when MCP_HOSTED is enabled.'
      );
    }

    // Register request filter before enabling interception and abort post-load navigations
    const { markShellLoaded } = await attachStrictPageRequestFilter(page, {
      allowSvgDataUri: true,
    });

    const cspContent = buildSvgSandboxCsp({
      allowScripts,
      allowBlobImages: false,
    });

    await page.setContent(
      `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${cspContent}" />
    <meta http-equiv="x-dns-prefetch-control" content="off" />
    <meta name="referrer" content="no-referrer" />
  </head>
  <body></body>
</html>`,
      { waitUntil: 'domcontentloaded' }
    );
    markShellLoaded();

    const mounted = await page.evaluate(
      mountSanitizedSvg,
      null,
      source.data,
      allowScripts
    );
    if (!mounted) {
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

    // Settle layout, CDP-intercepted data: fonts/images, and initial paint frame
    await page.evaluate(async () => {
      void document.documentElement?.getBoundingClientRect();

      if (document.fonts?.ready) {
        let fontsTimer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise<void>((resolve) => {
            fontsTimer = setTimeout(resolve, 1000);
          }),
        ]);
        if (fontsTimer !== undefined) {
          clearTimeout(fontsTimer);
        }
      }

      const imagePromises: Promise<unknown>[] = [];
      document.querySelectorAll('img, image').forEach((el) => {
        const maybeDecode = (el as { decode?: () => Promise<void> }).decode;
        if (typeof maybeDecode === 'function') {
          imagePromises.push(maybeDecode.call(el).catch(() => {}));
        }
      });
      if (imagePromises.length > 0) {
        let imgTimer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          Promise.all(imagePromises).catch(() => {}),
          new Promise<void>((resolve) => {
            imgTimer = setTimeout(resolve, 1000);
          }),
        ]);
        if (imgTimer !== undefined) {
          clearTimeout(imgTimer);
        }
      }

      await new Promise<void>((resolve) => {
        let settled = false;
        const timerId = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve();
          }
        }, 100);
        requestAnimationFrame(() => {
          if (!settled) {
            settled = true;
            clearTimeout(timerId);
            resolve();
          }
        });
      });
    });
  }

  async seekFrame(page: Page, timeMs: number): Promise<void> {
    await page.evaluate(seekAnimations, timeMs);
  }
}
