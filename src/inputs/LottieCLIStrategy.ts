import { createRequire } from 'node:module';
import type { Page } from 'puppeteer';
import { assertCanvasDimensions } from '#shared/dimensionUtils.js';
import {
  parseAndValidateLottie,
  resolveLottieJsonData,
  SAFE_FONT_DATA_URI_RE,
  SAFE_RASTER_DATA_URI_RE,
  type InputSource,
} from '#shared/inputFormats/index.js';
import type { CLIRendererStrategy, CLISetupOptions } from './types.js';

const require = createRequire(import.meta.url);

function resolveLottiePlayerPath(): string {
  return require.resolve('lottie-web/build/player/lottie_light_canvas.min.js');
}

interface PageLottieState {
  anim: {
    goToAndStop: (value: number, isFrame?: boolean) => void;
    isLoaded?: boolean;
    addEventListener?: (event: string, cb: (arg?: unknown) => void) => void;
  };
  fr: number;
  totalFrames: number;
  lastError?: string | null;
}

export class LottieCLIStrategy implements CLIRendererStrategy {
  constructor(readonly formatId: string = 'lottie-json') {}

  async setupPage(
    page: Page,
    source: InputSource,
    options: CLISetupOptions
  ): Promise<void> {
    assertCanvasDimensions(
      options.width,
      options.height,
      'CLI Lottie viewport',
      { requireInteger: true }
    );

    const rawJson = resolveLottieJsonData(source);
    let animationData: { fr: number; ip: number; op: number };
    if (source.formatId === 'lottie-json') {
      const { parsed, result } = parseAndValidateLottie(rawJson);
      if (!result.valid || !parsed) {
        throw new Error(result.reason || 'Invalid Lottie JSON.');
      }
      animationData = parsed as unknown as {
        fr: number;
        ip: number;
        op: number;
      };
    } else {
      animationData = JSON.parse(rawJson) as {
        fr: number;
        ip: number;
        op: number;
      };
    }

    // Block all external network/file requests inside headless Chromium before loading content
    page.on('request', (request) => {
      if (request.isInterceptResolutionHandled()) return;
      const url = request.url();
      if (
        url === 'about:blank' ||
        SAFE_RASTER_DATA_URI_RE.test(url) ||
        SAFE_FONT_DATA_URI_RE.test(url)
      ) {
        void request.continue();
      } else {
        void request.abort('blockedbyclient');
      }
    });
    await page.setRequestInterception(true);

    await page.setContent(
      `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none';" />
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 100%; height: 100%; overflow: hidden; }
      canvas { display: block; }
    </style>
  </head>
  <body>
    <canvas id="lottie-canvas"></canvas>
  </body>
</html>`,
      { waitUntil: 'domcontentloaded' }
    );

    await page.addScriptTag({ path: resolveLottiePlayerPath() });

    await page.evaluate(
      async (params: {
        animationData: { fr: number; ip: number; op: number };
        width: number;
        height: number;
        transparent: boolean;
        bgColor?: string;
      }) => {
        const bgValue = params.transparent
          ? 'transparent'
          : params.bgColor || '';
        document.documentElement.style.background = bgValue;
        document.body.style.background = bgValue;

        const canvas = document.getElementById(
          'lottie-canvas'
        ) as HTMLCanvasElement | null;
        if (!canvas) {
          throw new Error('Lottie target canvas not found.');
        }

        canvas.width = params.width;
        canvas.height = params.height;
        if (
          canvas.width !== params.width ||
          canvas.height !== params.height ||
          canvas.width < 1 ||
          canvas.height < 1
        ) {
          throw new Error(
            `Browser refused Lottie canvas dimensions ${params.width}x${params.height} (allocated ${canvas.width}x${canvas.height}).`
          );
        }
        const ctx = canvas.getContext('2d', { alpha: true });
        if (!ctx) {
          throw new Error('Could not initialize 2D canvas context for Lottie.');
        }

        const win = window as unknown as {
          lottie?: {
            loadAnimation: (config: Record<string, unknown>) => {
              goToAndStop: (value: number, isFrame?: boolean) => void;
              isLoaded?: boolean;
              addEventListener?: (
                event: string,
                cb: (arg?: unknown) => void
              ) => void;
            };
          };
          __lottiePlayerState?: PageLottieState;
        };

        if (!win.lottie) {
          throw new Error('Lottie player failed to initialize.');
        }

        const anim = win.lottie.loadAnimation({
          renderer: 'canvas',
          loop: false,
          autoplay: false,
          autoloadSegments: false,
          animationData: params.animationData,
          rendererSettings: {
            context: ctx,
            clearCanvas: true,
            preserveAspectRatio: 'xMidYMid meet',
            dpr: 1,
          },
        });

        const totalFrames = Math.max(
          0,
          params.animationData.op - params.animationData.ip
        );
        const state: PageLottieState = {
          anim,
          fr: params.animationData.fr,
          totalFrames,
          lastError: null,
        };
        for (const eventName of ['error', 'data_failed']) {
          anim.addEventListener?.(eventName, (eventData: unknown) => {
            const nativeError =
              eventData &&
              typeof eventData === 'object' &&
              'nativeError' in eventData
                ? (eventData as { nativeError?: unknown }).nativeError
                : eventData;
            state.lastError =
              nativeError instanceof Error
                ? nativeError.message
                : typeof nativeError === 'string' && nativeError
                  ? nativeError
                  : 'Lottie animation failed to render.';
          });
        }

        await new Promise<void>((resolve) => {
          if (anim.isLoaded) {
            resolve();
            return;
          }
          const timerId = setTimeout(() => resolve(), 2000);
          anim.addEventListener?.('DOMLoaded', () => {
            clearTimeout(timerId);
            resolve();
          });
        });

        if (state.lastError) {
          throw new Error(state.lastError);
        }

        win.__lottiePlayerState = state;

        anim.goToAndStop(0, true);
        if (state.lastError) {
          throw new Error(state.lastError);
        }
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve())
        );
      },
      {
        animationData,
        width: options.width,
        height: options.height,
        transparent: options.transparent,
        bgColor: options.bgColor,
      }
    );
  }

  async seekFrame(page: Page, timeMs: number): Promise<void> {
    await page.evaluate(async (targetTimeMs: number) => {
      const win = window as unknown as {
        __lottiePlayerState?: PageLottieState;
      };
      const state = win.__lottiePlayerState;
      if (!state) {
        throw new Error('Lottie player state is not initialized.');
      }

      const rawFrame = (targetTimeMs / 1000) * state.fr;
      const clampedFrame =
        state.totalFrames > 0
          ? Math.min(
              Math.max(0, state.totalFrames - 1e-4),
              Math.max(0, rawFrame)
            )
          : 0;

      state.anim.goToAndStop(clampedFrame, true);
      if (state.lastError) {
        throw new Error(state.lastError);
      }
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    }, timeMs);
  }
}
