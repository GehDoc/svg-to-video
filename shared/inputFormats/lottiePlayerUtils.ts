import { resolveLottieJsonData } from './lottieContainer.js';
import { parseAndValidateLottie } from './providers/LottieInputProvider.js';
import { getInputByteLength, type InputData } from './types.js';

export interface LottieAnimationDataPayload {
  fr: number;
  ip: number;
  op: number;
  w?: number;
  h?: number;
  [key: string]: unknown;
}

export interface LottieCanvasAnimationItem {
  goToAndStop: (value: number, isFrame?: boolean) => void;
  destroy?: () => void;
  play?: () => void;
  pause?: () => void;
  isLoaded?: boolean;
  addEventListener?: (event: string, cb: (arg?: unknown) => void) => void;
  removeEventListener?: (event: string, cb: (arg?: unknown) => void) => void;
}

export interface LottieCanvasPlayerApi {
  loadAnimation: (config: Record<string, unknown>) => LottieCanvasAnimationItem;
}

export interface LottieCanvasInitOptions {
  width: number;
  height: number;
  loop?: boolean;
  contextLabel?: string;
}

/**
 * Resolves, validates (for raw `lottie-json`), and parses Lottie animation JSON
 * into a fresh, unshared object (safe for in-place `lottie-web` mutation).
 */
export function parseAndPrepareLottieAnimationData(
  source: { formatId: string; data: InputData },
  options?: { maxPayloadBytes?: number }
): LottieAnimationDataPayload {
  if (
    options?.maxPayloadBytes !== undefined &&
    (!Number.isFinite(options.maxPayloadBytes) ||
      getInputByteLength(source.data) > options.maxPayloadBytes)
  ) {
    throw new Error(
      `Lottie payload exceeds maximum allowed size (${options.maxPayloadBytes} bytes).`
    );
  }

  const rawJson = resolveLottieJsonData(source);
  if (source.formatId === 'lottie-json') {
    const { parsed, result } = parseAndValidateLottie(rawJson, {
      ...(options?.maxPayloadBytes !== undefined
        ? { maxPayloadBytes: options.maxPayloadBytes }
        : {}),
    });
    if (!result.valid || !parsed) {
      throw new Error(result.reason || 'Invalid Lottie JSON.');
    }
    return parsed as unknown as LottieAnimationDataPayload;
  }

  return JSON.parse(rawJson) as LottieAnimationDataPayload;
}

/**
 * Computes the deterministic clamped frame index for a Lottie timeline position.
 */
export function computeClampedLottieFrame(
  timeMs: number,
  frameRate: number,
  totalFrames: number
): number {
  if (totalFrames <= 0 || !Number.isFinite(frameRate)) {
    return 0;
  }
  const rawFrame = (timeMs / 1000) * frameRate;
  return Math.min(Math.max(0, totalFrames - 1e-4), Math.max(0, rawFrame));
}

/**
 * Extracts a safe string message from `lottie-web` `error` / `data_failed` event payloads.
 * Self-contained so it can be serialized into Puppeteer `page.evaluate(...)`.
 */
export function extractLottieRuntimeError(
  eventData: unknown,
  fallbackMessage = 'Lottie animation failed to render.'
): string {
  const nativeError =
    eventData && typeof eventData === 'object' && 'nativeError' in eventData
      ? (eventData as { nativeError?: unknown }).nativeError
      : eventData;
  if (nativeError instanceof Error) {
    return nativeError.message || fallbackMessage;
  }
  if (typeof nativeError === 'string' && nativeError.length > 0) {
    return nativeError;
  }
  return fallbackMessage;
}

/**
 * Validates canvas allocation, acquires a 2D alpha context, and initializes
 * `lottie_light_canvas` with shared sandboxed settings (`autoloadSegments: false`, `dpr: 1`).
 * Self-contained (zero module-level closures or nested named functions) for `.toString()` reuse.
 */
export function initLottieCanvasPlayer<
  TAnim extends LottieCanvasAnimationItem = LottieCanvasAnimationItem,
>(
  lottieApi: { loadAnimation: (config: Record<string, unknown>) => TAnim },
  canvas: HTMLCanvasElement,
  animationData: LottieAnimationDataPayload,
  options: LottieCanvasInitOptions
): { ctx: CanvasRenderingContext2D; anim: TAnim } {
  const label = options.contextLabel || 'Lottie';
  canvas.width = options.width;
  canvas.height = options.height;
  if (
    canvas.width !== options.width ||
    canvas.height !== options.height ||
    canvas.width < 1 ||
    canvas.height < 1
  ) {
    throw new Error(
      `Browser refused ${label} canvas dimensions ${options.width}x${options.height} (allocated ${canvas.width}x${canvas.height}).`
    );
  }
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    throw new Error(`Could not initialize 2D canvas context for ${label}.`);
  }

  const anim = lottieApi.loadAnimation({
    container: undefined,
    renderer: 'canvas',
    loop: Boolean(options.loop),
    autoplay: false,
    autoloadSegments: false,
    animationData,
    rendererSettings: {
      context: ctx,
      clearCanvas: true,
      preserveAspectRatio: 'xMidYMid meet',
      dpr: 1,
    },
  });

  return { ctx, anim };
}

/**
 * Waits for a `lottie-web` animation instance to finish `DOMLoaded`, bounded by `timeoutMs`.
 * Self-contained (zero module-level closures or nested named functions) for `.toString()` reuse.
 */
export function waitForLottieAnimationLoaded(
  anim: LottieCanvasAnimationItem,
  timeoutMs = 2000
): Promise<void> {
  return new Promise<void>((resolve) => {
    if (anim.isLoaded) {
      resolve();
      return;
    }
    let settled = false;
    const timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve();
    }, timeoutMs);
    anim.addEventListener?.('DOMLoaded', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      resolve();
    });
  });
}
