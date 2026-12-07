import type { Page } from 'puppeteer';
import { seekAnimations } from '#shared/animation-engine.js';
import type { InputSource } from '#shared/inputFormats/index.js';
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

    await page.setContent(source.data, { waitUntil: 'domcontentloaded' });

    const bgStyle = options.transparent
      ? 'html, body { background: transparent !important; }'
      : options.bgColor
        ? `html, body { background-color: ${options.bgColor} !important; }`
        : '';

    await page.addStyleTag({
      content: `
        * { margin: 0; padding: 0; box-sizing: border-box; }
        svg { width: 100%; height: 100%; display: block; }
        ${bgStyle}
      `.trim(),
    });
  }

  async seekFrame(page: Page, timeMs: number): Promise<void> {
    await page.evaluate(seekAnimations, timeMs);
  }
}
