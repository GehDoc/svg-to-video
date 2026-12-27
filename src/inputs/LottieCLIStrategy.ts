import { createRequire } from 'node:module';
import type { Page } from 'puppeteer';
import { assertCanvasDimensions } from '#shared/dimensionUtils.js';
import {
  computeClampedLottieFrame,
  extractLottieRuntimeError,
  initLottieCanvasPlayer,
  parseAndPrepareLottieAnimationData,
  waitForLottieAnimationLoaded,
  type InputSource,
  type LottieAnimationDataPayload,
  type LottieCanvasAnimationItem,
  type LottieCanvasInitOptions,
} from '#shared/inputFormats/index.js';
import { loadSandboxedCliShell } from './requestInterception.js';
import type { CLIRendererStrategy, CLISetupOptions } from './types.js';

const require = createRequire(import.meta.url);

function resolveLottiePlayerPath(): string {
  return require.resolve('lottie-web/build/player/lottie_light_canvas.min.js');
}

interface PageLottieState {
  anim: LottieCanvasAnimationItem;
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

    await loadSandboxedCliShell(page, {
      cspOptions: { allowScripts: true, allowBlobImages: false },
      allowSvgDataUri: false,
      headExtraHtml: `<style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 100%; height: 100%; overflow: hidden; }
      canvas { display: block; }
    </style>`,
      bodyHtml: '<canvas id="lottie-canvas"></canvas>',
    });

    await page.addScriptTag({ path: resolveLottiePlayerPath() });
    await page.addScriptTag({
      content: [
        `window.__extractLottieRuntimeError = ${extractLottieRuntimeError.toString()};`,
        `window.__initLottieCanvasPlayer = ${initLottieCanvasPlayer.toString()};`,
        `window.__waitForLottieAnimationLoaded = ${waitForLottieAnimationLoaded.toString()};`,
      ].join('\n'),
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

        const win = window as unknown as {
          lottie?: {
            loadAnimation: (
              config: Record<string, unknown>
            ) => LottieCanvasAnimationItem;
          };
          __extractLottieRuntimeError?: (eventData: unknown) => string;
          __initLottieCanvasPlayer?: (
            api: {
              loadAnimation: (
                config: Record<string, unknown>
              ) => LottieCanvasAnimationItem;
            },
            el: HTMLCanvasElement,
            data: LottieAnimationDataPayload,
            opts: LottieCanvasInitOptions
          ) => {
            ctx: CanvasRenderingContext2D;
            anim: LottieCanvasAnimationItem;
          };
          __waitForLottieAnimationLoaded?: (
            anim: LottieCanvasAnimationItem,
            timeoutMs?: number
          ) => Promise<void>;
          __lottiePlayerState?: PageLottieState;
        };

        if (
          !win.lottie ||
          !win.__initLottieCanvasPlayer ||
          !win.__waitForLottieAnimationLoaded
        ) {
          throw new Error('Lottie player failed to initialize.');
        }

        const { anim } = win.__initLottieCanvasPlayer(
          win.lottie,
          canvas,
          params.animationData,
          {
            width: params.width,
            height: params.height,
            loop: false,
            contextLabel: 'Lottie',
          }
        );

        const state: PageLottieState = {
          anim,
          lastError: null,
        };
        for (const eventName of ['error', 'data_failed']) {
          anim.addEventListener?.(eventName, (eventData: unknown) => {
            state.lastError = win.__extractLottieRuntimeError
              ? win.__extractLottieRuntimeError(eventData)
              : 'Lottie animation failed to render.';
          });
        }

        await win.__waitForLottieAnimationLoaded(anim, 2000);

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
    if (!meta) {
      throw new Error('Lottie player state is not initialized.');
    }
    const clampedFrame = computeClampedLottieFrame(
      timeMs,
      meta.fr,
      meta.totalFrames
    );

    await page.evaluate(async (frameIndex: number) => {
      const win = window as unknown as {
        __lottiePlayerState?: PageLottieState;
      };
      const state = win.__lottiePlayerState;
      if (!state) {
        throw new Error('Lottie player state is not initialized.');
      }

      state.anim.goToAndStop(frameIndex, true);
      if (state.lastError) {
        throw new Error(state.lastError);
      }
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
    }, clampedFrame);
  }
}
