import type { Page } from 'puppeteer';
import type { InputSource } from '#shared/inputFormats/index.js';

export interface CLISetupOptions {
  width: number;
  height: number;
  transparent: boolean;
  bgColor?: string;
}

export interface CLIRendererStrategy {
  readonly formatId: string;
  setupPage(
    page: Page,
    source: InputSource,
    options: CLISetupOptions
  ): Promise<void>;
  seekFrame(page: Page, timeMs: number): Promise<void>;
}
