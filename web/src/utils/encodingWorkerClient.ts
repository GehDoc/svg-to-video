import {
  compositeFrame,
  compositePixelBuffer,
  type PixelBufferScratchSurface,
} from '@shared/canvasCompositing';
import type { EncodingMode } from '@shared/analytics-schema';
import { prepareFormatEncoder } from './discoverFormats';
import {
  resolveVideoQuality,
  type EncoderOptions,
  type VideoEncoder,
} from './encoders/types';
import type {
  EncodingWorkerRequest,
  EncodingWorkerResponse,
} from '../workers/encodingWorkerTypes';

export const WORKER_READY_TIMEOUT_MS = 5000;

/**
 * Error thrown when the Dedicated Encoding Worker fails to load or reach READY
 * before handling INIT, allowing fallback to main-thread encoding.
 */
export class WorkerBootstrapError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'WorkerBootstrapError';
  }
}

function formatWorkerErrorEvent(event: Event): string {
  const errEvent = event as Partial<ErrorEvent>;
  const msg =
    typeof errEvent.message === 'string' ? errEvent.message.trim() : '';
  if (msg) {
    return msg;
  }
  const eventType =
    typeof event.type === 'string' && event.type ? event.type : 'error';
  return `Encoding worker failed unexpectedly (${eventType})`;
}

export interface EncodingSession {
  readonly needsColorKeying: boolean;
  readonly encodingMode: EncodingMode;
  init(
    options: EncoderOptions
  ): Promise<{ needsColorKeying: boolean; encodingMode: EncodingMode }>;
  addFrame(
    bitmap: ImageBitmap,
    timeMs: number,
    durationMs: number
  ): Promise<void>;
  addFramePixels(
    width: number,
    height: number,
    buffer: ArrayBuffer,
    timeMs: number,
    durationMs: number
  ): Promise<void>;
  prepareHold(bitmap: ImageBitmap): Promise<void>;
  prepareHoldPixels(
    width: number,
    height: number,
    buffer: ArrayBuffer
  ): Promise<void>;
  addHoldFrame(timeMs: number, durationMs: number): Promise<void>;
  finalize(): Promise<Blob>;
  cancel(): void;
  dispose(): void;
}

interface PendingRequest {
  resolve: (response: EncodingWorkerResponse) => void;
  reject: (error: Error) => void;
}

function defaultWorkerFactory(): Worker {
  return new Worker(new URL('../workers/encoding.worker.ts', import.meta.url), {
    type: 'module',
  });
}

/**
 * Offloads frame compositing and video/image encoding into a Dedicated Web Worker,
 * automatically falling back to MainThreadEncodingSession on pre-READY WorkerBootstrapError.
 */
export class WorkerEncodingSession implements EncodingSession {
  private worker: Worker | null = null;
  private fallbackSession: MainThreadEncodingSession | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private readyReject: ((error: Error) => void) | null = null;
  private readyTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private _needsColorKeying = false;
  private _encodingMode: EncodingMode = 'worker';
  private disposed = false;

  constructor(
    private readonly workerFactory: () => Worker = defaultWorkerFactory,
    private readonly readyTimeoutMs: number = WORKER_READY_TIMEOUT_MS
  ) {}

  get needsColorKeying(): boolean {
    return this.fallbackSession
      ? this.fallbackSession.needsColorKeying
      : this._needsColorKeying;
  }

  get encodingMode(): EncodingMode {
    return this._encodingMode;
  }

  private clearReadyTimer(): void {
    if (this.readyTimeoutId !== null) {
      clearTimeout(this.readyTimeoutId);
      this.readyTimeoutId = null;
    }
  }

  private async bootstrapWorker(): Promise<void> {
    let worker: Worker;
    try {
      worker = this.workerFactory();
    } catch (err) {
      if (this.disposed) {
        throw new Error('Encoding cancelled', { cause: err });
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new WorkerBootstrapError(
        message || 'Failed to construct encoding worker',
        { cause: err }
      );
    }
    this.worker = worker;

    await new Promise<void>((resolveReady, rejectReady) => {
      let settled = false;
      const settleResolve = () => {
        if (settled) return;
        settled = true;
        this.clearReadyTimer();
        this.readyReject = null;
        resolveReady();
      };
      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        this.clearReadyTimer();
        this.readyReject = null;
        rejectReady(err);
      };

      this.readyReject = settleReject;
      this.readyTimeoutId = setTimeout(() => {
        this.terminateWorker();
        settleReject(
          new WorkerBootstrapError(
            `Encoding worker did not become ready within ${this.readyTimeoutMs}ms`
          )
        );
      }, this.readyTimeoutMs);

      worker.onmessage = (event: MessageEvent<EncodingWorkerResponse>) => {
        const response = event.data;
        if (response.type === 'READY') {
          settleResolve();
          return;
        }

        const entry = this.pending.get(response.id);
        if (!entry) return;
        this.pending.delete(response.id);

        if (response.type === 'ERROR') {
          entry.reject(new Error(response.message));
        } else {
          entry.resolve(response);
        }
      };

      worker.onerror = (event: Event) => {
        const message = formatWorkerErrorEvent(event);
        const err = !settled
          ? new WorkerBootstrapError(message)
          : new Error(message);
        settleReject(err);
        this.rejectAllPending(err);
        this.terminateWorker();
      };

      worker.onmessageerror = () => {
        const message = 'Encoding worker failed to deserialize message';
        const err = !settled
          ? new WorkerBootstrapError(message)
          : new Error(message);
        settleReject(err);
        this.rejectAllPending(err);
        this.terminateWorker();
      };
    });
  }

  async init(
    options: EncoderOptions
  ): Promise<{ needsColorKeying: boolean; encodingMode: EncodingMode }> {
    if (this.disposed) {
      throw new Error('Encoding session has been disposed');
    }

    try {
      await this.bootstrapWorker();
    } catch (err) {
      this.terminateWorker();
      if (this.disposed || !(err instanceof WorkerBootstrapError)) {
        throw err;
      }

      const fallback = new MainThreadEncodingSession();
      this.fallbackSession = fallback;
      this._encodingMode = 'worker-fallback';
      const fallbackResult = await fallback.init(options);
      return {
        needsColorKeying: fallbackResult.needsColorKeying,
        encodingMode: this._encodingMode,
      };
    }

    const normalizedOptions: EncoderOptions = {
      ...options,
      quality: resolveVideoQuality(options.quality),
    };

    try {
      const res = await this.sendRequest(
        (id) => ({ id, type: 'INIT', options: normalizedOptions }),
        'INIT_OK'
      );
      this._needsColorKeying = res.needsColorKeying;
      this._encodingMode = 'worker';
      return {
        needsColorKeying: res.needsColorKeying,
        encodingMode: this._encodingMode,
      };
    } catch (err) {
      this.terminateWorker();
      throw err;
    }
  }

  async addFrame(
    bitmap: ImageBitmap,
    timeMs: number,
    durationMs: number
  ): Promise<void> {
    if (this.fallbackSession) {
      return this.fallbackSession.addFrame(bitmap, timeMs, durationMs);
    }
    await this.sendRequest(
      (id) => ({ id, type: 'ADD_FRAME', bitmap, timeMs, durationMs }),
      'FRAME_OK',
      [bitmap]
    );
  }

  async addFramePixels(
    width: number,
    height: number,
    buffer: ArrayBuffer,
    timeMs: number,
    durationMs: number
  ): Promise<void> {
    if (this.fallbackSession) {
      return this.fallbackSession.addFramePixels(
        width,
        height,
        buffer,
        timeMs,
        durationMs
      );
    }
    await this.sendRequest(
      (id) => ({
        id,
        type: 'ADD_FRAME_PIXELS',
        width,
        height,
        buffer,
        timeMs,
        durationMs,
      }),
      'FRAME_OK',
      [buffer]
    );
  }

  async prepareHold(bitmap: ImageBitmap): Promise<void> {
    if (this.fallbackSession) {
      return this.fallbackSession.prepareHold(bitmap);
    }
    await this.sendRequest(
      (id) => ({ id, type: 'PREPARE_HOLD', bitmap }),
      'HOLD_READY',
      [bitmap]
    );
  }

  async prepareHoldPixels(
    width: number,
    height: number,
    buffer: ArrayBuffer
  ): Promise<void> {
    if (this.fallbackSession) {
      return this.fallbackSession.prepareHoldPixels(width, height, buffer);
    }
    await this.sendRequest(
      (id) => ({ id, type: 'PREPARE_HOLD_PIXELS', width, height, buffer }),
      'HOLD_READY',
      [buffer]
    );
  }

  async addHoldFrame(timeMs: number, durationMs: number): Promise<void> {
    if (this.fallbackSession) {
      return this.fallbackSession.addHoldFrame(timeMs, durationMs);
    }
    await this.sendRequest(
      (id) => ({ id, type: 'ADD_HOLD_FRAME', timeMs, durationMs }),
      'FRAME_OK'
    );
  }

  async finalize(): Promise<Blob> {
    if (this.fallbackSession) {
      return this.fallbackSession.finalize();
    }
    try {
      const res = await this.sendRequest(
        (id) => ({ id, type: 'FINALIZE' }),
        'FINALIZE_OK'
      );
      return new Blob([res.buffer], { type: res.mimeType });
    } finally {
      this.terminateWorker();
    }
  }

  cancel(): void {
    this.disposed = true;
    this.clearReadyTimer();
    this.fallbackSession?.cancel();
    this.fallbackSession = null;
    this.readyReject?.(new Error('Encoding cancelled'));
    this.readyReject = null;
    this.rejectAllPending(new Error('Encoding cancelled'));
    this.terminateWorker();
  }

  dispose(): void {
    this.cancel();
  }

  private terminateWorker(): void {
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }
  }

  private rejectAllPending(error: Error): void {
    for (const entry of this.pending.values()) {
      entry.reject(error);
    }
    this.pending.clear();
  }

  private sendRequest<T extends EncodingWorkerResponse['type']>(
    buildMessage: (id: number) => EncodingWorkerRequest,
    expectedType: T,
    transfer?: Transferable[]
  ): Promise<Extract<EncodingWorkerResponse, { type: T }>> {
    if (this.disposed || !this.worker) {
      return Promise.reject(new Error('Encoding session is not active'));
    }

    const id = this.nextId++;
    const message = buildMessage(id);

    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: (response) => {
          if (response.type !== expectedType) {
            reject(
              new Error(
                `Unexpected worker response "${response.type}" (expected "${expectedType}")`
              )
            );
            return;
          }
          resolve(response as Extract<EncodingWorkerResponse, { type: T }>);
        },
        reject,
      });

      try {
        if (transfer && transfer.length > 0) {
          this.worker!.postMessage(message, transfer);
        } else {
          this.worker!.postMessage(message);
        }
      } catch (err) {
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}

/**
 * Fallback encoding session on the main thread when Dedicated Workers or OffscreenCanvas
 * are unavailable (or when worker bootstrap fails before READY).
 */
export class MainThreadEncodingSession implements EncodingSession {
  private encoder: VideoEncoder | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private scratchSurface: PixelBufferScratchSurface | null = null;
  private backgroundColor: string | undefined;
  private shouldColorKey = false;
  private disposed = false;

  readonly encodingMode: EncodingMode = 'main-thread';

  private ensureScratchSurface(
    width: number,
    height: number
  ): PixelBufferScratchSurface {
    if (this.scratchSurface) {
      return this.scratchSurface;
    }
    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = width;
    scratchCanvas.height = height;
    // Always keep alpha=true on scratch so putImageData preserves transparency before compositing
    const scratchCtx = scratchCanvas.getContext('2d', { alpha: true });
    if (!scratchCtx) {
      scratchCanvas.width = 0;
      scratchCanvas.height = 0;
      throw new Error('Could not get scratch 2D context');
    }
    this.scratchSurface = { canvas: scratchCanvas, ctx: scratchCtx };
    return this.scratchSurface;
  }

  get needsColorKeying(): boolean {
    return this.encoder?.needsColorKeying ?? false;
  }

  async init(
    options: EncoderOptions
  ): Promise<{ needsColorKeying: boolean; encodingMode: EncodingMode }> {
    if (this.disposed) {
      throw new Error('Encoding session has been disposed');
    }

    const { normalizedOptions, format } = await prepareFormatEncoder(options);

    if (this.disposed) {
      throw new Error('Encoding cancelled');
    }

    const encoder = format.createEncoder();
    const canvas = document.createElement('canvas');
    canvas.width = normalizedOptions.width;
    canvas.height = normalizedOptions.height;
    const ctx = canvas.getContext('2d', {
      alpha: normalizedOptions.isTransparent,
    });
    if (!ctx) {
      canvas.width = 0;
      canvas.height = 0;
      throw new Error('Could not get 2D context');
    }

    this.encoder = encoder;
    this.canvas = canvas;
    this.ctx = ctx;

    try {
      await encoder.init(normalizedOptions, canvas);
    } catch (err) {
      this.cleanup(true);
      throw err;
    }

    if (this.disposed) {
      this.cleanup(true);
      throw new Error('Encoding cancelled');
    }

    this.backgroundColor =
      !normalizedOptions.isTransparent || encoder.needsColorKeying
        ? normalizedOptions.backgroundColor
        : undefined;
    this.shouldColorKey = Boolean(
      normalizedOptions.isTransparent && encoder.needsColorKeying
    );

    return {
      needsColorKeying: Boolean(encoder.needsColorKeying),
      encodingMode: this.encodingMode,
    };
  }

  async addFrame(
    bitmap: ImageBitmap,
    timeMs: number,
    durationMs: number
  ): Promise<void> {
    if (this.disposed || !this.encoder || !this.ctx || !this.canvas) {
      throw new Error('Encoding session is not active');
    }

    compositeFrame(
      this.ctx,
      bitmap,
      this.canvas.width,
      this.canvas.height,
      this.backgroundColor,
      this.shouldColorKey
    );

    await this.encoder.addFrame(timeMs, durationMs);
  }

  async addFramePixels(
    width: number,
    height: number,
    buffer: ArrayBuffer,
    timeMs: number,
    durationMs: number
  ): Promise<void> {
    if (this.disposed || !this.encoder || !this.ctx || !this.canvas) {
      throw new Error('Encoding session is not active');
    }

    compositePixelBuffer(
      this.ctx,
      width,
      height,
      buffer,
      this.canvas.width,
      this.canvas.height,
      () => this.ensureScratchSurface(width, height),
      this.backgroundColor,
      this.shouldColorKey
    );

    await this.encoder.addFrame(timeMs, durationMs);
  }

  async prepareHold(bitmap: ImageBitmap): Promise<void> {
    if (this.disposed || !this.encoder || !this.ctx || !this.canvas) {
      throw new Error('Encoding session is not active');
    }

    compositeFrame(
      this.ctx,
      bitmap,
      this.canvas.width,
      this.canvas.height,
      this.backgroundColor,
      this.shouldColorKey
    );
    this.encoder.prepareHold?.();
  }

  async prepareHoldPixels(
    width: number,
    height: number,
    buffer: ArrayBuffer
  ): Promise<void> {
    if (this.disposed || !this.encoder || !this.ctx || !this.canvas) {
      throw new Error('Encoding session is not active');
    }

    compositePixelBuffer(
      this.ctx,
      width,
      height,
      buffer,
      this.canvas.width,
      this.canvas.height,
      () => this.ensureScratchSurface(width, height),
      this.backgroundColor,
      this.shouldColorKey
    );
    this.encoder.prepareHold?.();
  }

  async addHoldFrame(timeMs: number, durationMs: number): Promise<void> {
    if (this.disposed || !this.encoder) {
      throw new Error('Encoding session is not active');
    }

    if (this.encoder.addHoldFrame) {
      await this.encoder.addHoldFrame(timeMs, durationMs);
    } else {
      await this.encoder.addFrame(timeMs, durationMs);
    }
  }

  async finalize(): Promise<Blob> {
    if (this.disposed || !this.encoder) {
      throw new Error('Encoding session is not active');
    }

    try {
      return await this.encoder.finalize();
    } finally {
      this.cleanup(false);
    }
  }

  cancel(): void {
    this.disposed = true;
    this.cleanup(true);
  }

  dispose(): void {
    this.cancel();
  }

  private cleanup(cancelEncoder: boolean): void {
    if (cancelEncoder) {
      this.encoder?.cancel();
    }
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    if (this.scratchSurface) {
      this.scratchSurface.canvas.width = 0;
      this.scratchSurface.canvas.height = 0;
    }
    this.encoder = null;
    this.canvas = null;
    this.ctx = null;
    this.scratchSurface = null;
    this.backgroundColor = undefined;
    this.shouldColorKey = false;
  }
}

export function canUseEncodingWorker(): boolean {
  return (
    typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
  );
}

export function createEncodingSession(
  workerFactory?: () => Worker
): EncodingSession {
  if (canUseEncodingWorker()) {
    return new WorkerEncodingSession(workerFactory);
  }
  return new MainThreadEncodingSession();
}
