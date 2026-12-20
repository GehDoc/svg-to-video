import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import {
  assertCanvasDimensions,
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '@shared/dimensionUtils';
import {
  inputFormatRegistry,
  parseAndValidateLottie,
  resolveLottieJsonData,
  type InputSource,
} from '@shared/inputFormats';
import { getMaxInputBytesForProvider } from '../../utils/inputFiles';
import type {
  AnimationRendererHandle,
  CapturedFrame,
} from '../../types/renderer';

interface ParsedLottieMeta {
  fr: number;
  ip: number;
  op: number;
}

function isEmptyBitmap(bitmap: ImageBitmap | null | undefined): boolean {
  if (!bitmap) return true;
  return (
    typeof bitmap.width === 'number' &&
    typeof bitmap.height === 'number' &&
    (!Number.isFinite(bitmap.width) ||
      !Number.isFinite(bitmap.height) ||
      bitmap.width < 1 ||
      bitmap.height < 1)
  );
}

/**
 * Pure TypeScript imperative controller for sandboxed `lottie_light_canvas`
 * playback, deterministic frame seeking, and unmatted RGBA ImageBitmap capture.
 */
export class LottieEngine implements AnimationRendererHandle {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private anim: AnimationItem | null = null;
  private meta: { fr: number; totalFrames: number } = {
    fr: 30,
    totalFrames: 0,
  };
  private ready = false;
  private disposed = false;
  private targetWidth = 0;
  private targetHeight = 0;
  private loadGeneration = 0;
  private opQueue: Promise<void> = Promise.resolve();
  private runtimeError: Error | null = null;

  private enqueueOp<T>(op: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(op, op);
    this.opQueue = next.then(
      () => {},
      () => {}
    );
    return next;
  }

  attachCanvas(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.ctx = null;
    this.loadGeneration += 1;
    if (canvas) {
      this.disposed = false;
    }
  }

  private destroyAnimation(): void {
    if (this.anim) {
      try {
        this.anim.destroy();
      } catch {
        /* ignored */
      }
      this.anim = null;
    }
    this.ctx = null;
  }

  loadSource(
    source: InputSource,
    targetWidth: number,
    targetHeight: number
  ): Promise<void> {
    let normalizedWidth: number;
    let normalizedHeight: number;
    try {
      assertCanvasDimensions(targetWidth, targetHeight, 'Lottie preview');
      normalizedWidth = Math.round(targetWidth);
      normalizedHeight = Math.round(targetHeight);
      assertCanvasDimensions(
        normalizedWidth,
        normalizedHeight,
        'Lottie preview'
      );
    } catch (error) {
      return Promise.reject(error);
    }

    let initialAnimationData: ParsedLottieMeta | null = null;
    let rawJson: string;
    try {
      rawJson = resolveLottieJsonData(source);
      if (source.formatId === 'lottie-json') {
        const lottieValidator = inputFormatRegistry.get('lottie-json');
        const { parsed, result } = parseAndValidateLottie(rawJson, {
          maxPayloadBytes: lottieValidator
            ? getMaxInputBytesForProvider(lottieValidator)
            : undefined,
        });
        if (!result.valid || !parsed) {
          throw new Error(result.reason || 'Invalid Lottie JSON.');
        }
        initialAnimationData = parsed as unknown as ParsedLottieMeta;
      }
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error))
      );
    }

    this.loadGeneration += 1;
    const expectedGeneration = this.loadGeneration;
    return this.enqueueOp(async () => {
      this.ready = false;
      this.destroyAnimation();

      const canvas = this.canvas;
      if (
        this.disposed ||
        !canvas ||
        this.loadGeneration !== expectedGeneration
      ) {
        return;
      }

      canvas.width = normalizedWidth;
      canvas.height = normalizedHeight;
      if (
        canvas.width !== normalizedWidth ||
        canvas.height !== normalizedHeight ||
        canvas.width < 1 ||
        canvas.height < 1
      ) {
        throw new Error(
          `Browser refused Lottie canvas dimensions ${normalizedWidth}x${normalizedHeight} (allocated ${canvas.width}x${canvas.height}).`
        );
      }

      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) {
        throw new Error(
          'Could not initialize 2D canvas context for LottieRenderer.'
        );
      }
      this.ctx = ctx;
      this.targetWidth = normalizedWidth;
      this.targetHeight = normalizedHeight;

      const { default: lottie } =
        await import('lottie-web/build/player/lottie_light_canvas');

      if (
        this.disposed ||
        this.canvas !== canvas ||
        this.loadGeneration !== expectedGeneration
      ) {
        return;
      }

      // Use a fresh unshared object per load because lottie-web mutates animationData in place
      const animationData =
        initialAnimationData ?? (JSON.parse(rawJson) as ParsedLottieMeta);
      initialAnimationData = null;
      const totalFrames = Math.max(0, animationData.op - animationData.ip);
      this.meta = {
        fr: animationData.fr,
        totalFrames,
      };

      const animConfig: Parameters<typeof lottie.loadAnimation<'canvas'>>[0] & {
        autoloadSegments?: boolean;
      } = {
        container: undefined as unknown as Element,
        renderer: 'canvas',
        loop: false,
        autoplay: false,
        autoloadSegments: false,
        animationData,
        rendererSettings: {
          context: ctx,
          clearCanvas: true,
          preserveAspectRatio: 'xMidYMid meet',
          dpr: 1,
        },
      };
      const anim = lottie.loadAnimation<'canvas'>(animConfig);

      this.anim = anim;
      this.runtimeError = null;

      const handleAnimError = (eventData: unknown) => {
        const nativeError =
          eventData &&
          typeof eventData === 'object' &&
          'nativeError' in eventData
            ? (eventData as { nativeError?: unknown }).nativeError
            : eventData;
        const message =
          nativeError instanceof Error
            ? nativeError.message
            : typeof nativeError === 'string' && nativeError
              ? nativeError
              : 'Lottie animation failed to render.';
        const err = new Error(message);
        this.runtimeError = err;
        console.error('[LottieRenderer]', err);
      };
      anim.addEventListener?.('error', handleAnimError);
      anim.addEventListener?.('data_failed', handleAnimError);

      await new Promise<void>((resolve) => {
        if (anim.isLoaded) {
          resolve();
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timerId);
          anim.removeEventListener?.('DOMLoaded', finish);
          resolve();
        };
        const timerId = setTimeout(finish, 2000);
        anim.addEventListener?.('DOMLoaded', finish);
      });

      if (this.runtimeError) {
        this.destroyAnimation();
        throw this.runtimeError;
      }

      if (
        this.disposed ||
        this.canvas !== canvas ||
        this.loadGeneration !== expectedGeneration
      ) {
        this.destroyAnimation();
        return;
      }

      anim.goToAndStop(0, true);
      if (this.runtimeError) {
        this.destroyAnimation();
        throw this.runtimeError;
      }

      this.ready = true;
    });
  }

  seek(timeMs: number): Promise<void> {
    return this.enqueueOp(async () => {
      if (this.disposed || !this.anim) return;
      const { fr, totalFrames } = this.meta;
      const rawFrame = (timeMs / 1000) * fr;
      const clampedFrame =
        totalFrames > 0
          ? Math.min(Math.max(0, totalFrames - 1e-4), Math.max(0, rawFrame))
          : 0;
      this.anim.goToAndStop(clampedFrame, true);
      if (this.runtimeError) {
        throw this.runtimeError;
      }
    });
  }

  capture(): Promise<CapturedFrame> {
    return this.enqueueOp(async () => {
      if (this.disposed) {
        throw new Error('LottieEngine has been disposed.');
      }
      const canvas = this.canvas;
      if (!canvas) {
        throw new Error('LottieRenderer canvas is not mounted.');
      }
      if (!this.ready || !this.anim) {
        throw new Error('LottieRenderer is not ready to capture.');
      }
      if (canvas.width < 1 || canvas.height < 1) {
        throw new Error(
          `Lottie capture canvas has invalid dimensions (${canvas.width}x${canvas.height}).`
        );
      }

      // Always emit an unmatted transparent RGBA frame; compositing & keying
      // happen uniformly in the Encoding Worker / MainThreadEncodingSession.
      const bitmap = await createImageBitmap(canvas);
      if (this.disposed) {
        try {
          bitmap?.close();
        } catch {
          /* ignored */
        }
        throw new Error('LottieEngine has been disposed.');
      }

      if (isEmptyBitmap(bitmap)) {
        try {
          bitmap?.close();
        } catch {
          /* ignored */
        }

        const ctx = this.ctx ?? canvas.getContext('2d', { alpha: true });
        if (!ctx) {
          throw new Error(
            `Captured Lottie frame returned empty dimensions for target ${this.targetWidth}x${this.targetHeight}.`
          );
        }

        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const width = imageData.width || canvas.width;
        const height = imageData.height || canvas.height;
        if (
          !Number.isFinite(width) ||
          !Number.isFinite(height) ||
          width < 1 ||
          height < 1
        ) {
          throw new Error(
            `Captured Lottie frame returned empty dimensions (${width}x${height}) for target ${this.targetWidth}x${this.targetHeight}.`
          );
        }
        if (
          width > MAX_CANVAS_DIMENSION ||
          height > MAX_CANVAS_DIMENSION ||
          width * height > MAX_CANVAS_PIXELS
        ) {
          throw new Error(
            `Captured Lottie frame dimensions ${width}x${height} exceed safe browser canvas limits.`
          );
        }

        const buffer =
          imageData.data.byteOffset === 0 &&
          imageData.data.buffer.byteLength === imageData.data.byteLength
            ? imageData.data.buffer
            : imageData.data.slice().buffer;
        return { kind: 'pixels', width, height, buffer };
      }

      if (
        typeof bitmap.width === 'number' &&
        typeof bitmap.height === 'number' &&
        (bitmap.width > MAX_CANVAS_DIMENSION ||
          bitmap.height > MAX_CANVAS_DIMENSION ||
          bitmap.width * bitmap.height > MAX_CANVAS_PIXELS)
      ) {
        try {
          bitmap.close();
        } catch {
          /* ignored */
        }
        throw new Error(
          `Captured Lottie frame dimensions ${bitmap.width}x${bitmap.height} exceed safe browser canvas limits.`
        );
      }

      return { kind: 'bitmap', bitmap };
    });
  }

  isReady(): boolean {
    return this.ready;
  }

  dispose(): void {
    this.disposed = true;
    this.loadGeneration += 1;
    this.ready = false;
    this.targetWidth = 0;
    this.targetHeight = 0;
    this.destroyAnimation();
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas = null;
    }
  }
}
