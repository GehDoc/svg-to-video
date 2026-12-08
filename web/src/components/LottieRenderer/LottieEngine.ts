import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import {
  inputFormatRegistry,
  resolveLottieJsonData,
  type InputSource,
} from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../../types/renderer';

interface ParsedLottieMeta {
  fr: number;
  ip: number;
  op: number;
}

/**
 * Pure TypeScript imperative controller for sandboxed `lottie_light_canvas`
 * playback, deterministic frame seeking, and unmatted RGBA ImageBitmap capture.
 */
export class LottieEngine implements AnimationRendererHandle {
  private canvas: HTMLCanvasElement | null = null;
  private anim: AnimationItem | null = null;
  private meta: { fr: number; totalFrames: number } = {
    fr: 30,
    totalFrames: 0,
  };
  private ready = false;
  private disposed = false;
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
  }

  loadSource(
    source: InputSource,
    targetWidth: number,
    targetHeight: number
  ): Promise<void> {
    if (
      !Number.isFinite(targetWidth) ||
      !Number.isFinite(targetHeight) ||
      targetWidth < 1 ||
      targetHeight < 1 ||
      targetWidth > 7680 ||
      targetHeight > 7680 ||
      targetWidth * targetHeight > 7680 * 4320
    ) {
      return Promise.reject(
        new Error(
          `Lottie preview dimensions ${targetWidth}x${targetHeight} exceed safe browser canvas limits.`
        )
      );
    }

    let rawJson: string;
    try {
      rawJson = resolveLottieJsonData(source);
      if (source.formatId === 'lottie-json') {
        const lottieValidator = inputFormatRegistry.get('lottie-json');
        const validation = lottieValidator?.validate(rawJson);
        if (validation && !validation.valid) {
          throw new Error(validation.reason || 'Invalid Lottie JSON.');
        }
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

      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) {
        throw new Error(
          'Could not initialize 2D canvas context for LottieRenderer.'
        );
      }

      const { default: lottie } =
        await import('lottie-web/build/player/lottie_light_canvas');

      if (
        this.disposed ||
        this.canvas !== canvas ||
        this.loadGeneration !== expectedGeneration
      ) {
        return;
      }

      // Parse a fresh object per load because lottie-web mutates animationData in place
      const animationData = JSON.parse(rawJson) as ParsedLottieMeta;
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

  capture(): Promise<ImageBitmap> {
    return this.enqueueOp(async () => {
      if (this.disposed) {
        throw new Error('LottieEngine has been disposed.');
      }
      const canvas = this.canvas;
      if (!canvas) {
        throw new Error('LottieRenderer canvas is not mounted.');
      }
      // Always emit an unmatted transparent RGBA ImageBitmap; compositing & keying
      // happen uniformly in the Encoding Worker / MainThreadEncodingSession.
      return createImageBitmap(canvas);
    });
  }

  isReady(): boolean {
    return this.ready;
  }

  dispose(): void {
    this.disposed = true;
    this.loadGeneration += 1;
    this.ready = false;
    this.destroyAnimation();
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas = null;
    }
  }
}
