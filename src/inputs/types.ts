import type { Page } from 'puppeteer';
import type { InputSource } from '#shared/inputFormats/index.js';

export interface CLISetupOptions {
  width: number;
  height: number;
  transparent: boolean;
  bgColor?: string;
  /** Enables direct in-page canvas readback and skips compositor rAF waits in seekFrame. */
  directCapture?: boolean;
  /** Strips <script>, inline on* handlers, and javascript: URIs before loading untrusted SVGs. */
  stripScripts?: boolean;
}

export interface CLIRendererStrategy {
  readonly formatId: string;
  setupPage(
    page: Page,
    source: InputSource,
    options: CLISetupOptions
  ): Promise<void>;
  seekFrame(page: Page, timeMs: number): Promise<void>;
  captureFrame?(page: Page): Promise<Buffer>;
}
