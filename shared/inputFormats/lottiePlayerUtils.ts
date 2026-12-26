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
