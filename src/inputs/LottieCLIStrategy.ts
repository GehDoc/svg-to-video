import { createRequire } from 'node:module';
import type { Page } from 'puppeteer';
import { assertCanvasDimensions } from '#shared/dimensionUtils.js';
import {
  computeClampedLottieFrame,
  extractLottieRuntimeError,
  parseAndPrepareLottieAnimationData,
  type InputSource,
  type LottieAnimationDataPayload,
} from '#shared/inputFormats/index.js';
import { buildSvgSandboxCsp } from '#shared/svgSecurity.js';
import { attachStrictPageRequestFilter } from './requestInterception.js';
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
  private readonly pageMeta = new WeakMap<
    Page,
    { fr: number; totalFrames: number }
  >();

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

    const animationData = parseAndPrepareLottieAnimationData(source);
    const totalFrames = Math.max(0, animationData.op - animationData.ip);
    this.pageMeta.set(page, {
      fr: animationData.fr,
      totalFrames,
    });

    // Register request filter before enabling interception and abort post-load navigations
    const { markShellLoaded } = await attachStrictPageRequestFilter(page, {
      allowSvgDataUri: false,
    });

    const cspContent = buildSvgSandboxCsp({
      allowScripts: true,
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
    markShellLoaded();

    await page.addScriptTag({ path: resolveLottiePlayerPath() });
    await page.addScriptTag({
      content: `window.__extractLottieRuntimeError = ${extractLottieRuntimeError.toString()};`,
    });

    await page.evaluate(
      async (params: {
        animationData: LottieAnimationDataPayload;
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
          __extractLottieRuntimeError?: (eventData: unknown) => string;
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
            state.lastError = win.__extractLottieRuntimeError
              ? win.__extractLottieRuntimeError(eventData)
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
    const meta = this.pageMeta.get(page);
    const targetFrame = meta
      ? computeClampedLottieFrame(timeMs, meta.fr, meta.totalFrames)
      : undefined;

    await page.evaluate(
      async (params: { clampedFrame?: number; timeMs: number }) => {
        const win = window as unknown as {
          __lottiePlayerState?: PageLottieState;
        };
        const state = win.__lottiePlayerState;
        if (!state) {
          throw new Error('Lottie player state is not initialized.');
        }

        const clampedFrame =
          params.clampedFrame ??
          (state.totalFrames > 0
            ? Math.min(
                Math.max(0, state.totalFrames - 1e-4),
                Math.max(0, (params.timeMs / 1000) * state.fr)
              )
            : 0);

        state.anim.goToAndStop(clampedFrame, true);
        if (state.lastError) {
          throw new Error(state.lastError);
        }
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve())
        );
      },
      { clampedFrame: targetFrame, timeMs }
    );
  }
}
