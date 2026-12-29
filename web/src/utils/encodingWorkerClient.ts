import {
  compositeFrame,
  compositePixelBuffer,
  type PixelBufferScratchSurface,
} from '@shared/canvasCompositing';
import { assertCanvasDimensions } from '@shared/dimensionUtils';
import type { EncodingMode } from '@shared/analytics-schema';
import { registerFormats } from './discoverFormats';
import { formatRegistry } from './encoders/Registry';
import {
  formatAlphaUnsupportedError,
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
 * before handling INIT, allowing callers to fall back to main-thread encoding.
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
  init(
    options: EncoderOptions,
    onReady?: () => void
  ): Promise<{ needsColorKeying: boolean }>;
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
 * Offloads frame compositing and video/image encoding into a Dedicated Web Worker.
 */
export class WorkerEncodingSession implements EncodingSession {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private readyReject: ((error: Error) => void) | null = null;
  private readyTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private _needsColorKeying = false;
  private disposed = false;

  constructor(
    private readonly workerFactory: () => Worker = defaultWorkerFactory,
    private readonly readyTimeoutMs: number = WORKER_READY_TIMEOUT_MS
  ) {}

  get needsColorKeying(): boolean {
    return this._needsColorKeying;
  }

  private clearReadyTimer(): void {
    if (this.readyTimeoutId !== null) {
      clearTimeout(this.readyTimeoutId);
      this.readyTimeoutId = null;
    }
  }

  async init(
    options: EncoderOptions,
    onReady?: () => void
  ): Promise<{ needsColorKeying: boolean }> {
    if (this.disposed) {
      throw new Error('Encoding session has been disposed');
    }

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
        const isPreReady = !settled;
        const err = isPreReady
          ? new WorkerBootstrapError(message)
          : new Error(message);
        settleReject(err);
        this.rejectAllPending(err);
        this.terminateWorker();
      };

      worker.onmessageerror = () => {
        const message = 'Encoding worker failed to deserialize message';
        const isPreReady = !settled;
        const err = isPreReady
          ? new WorkerBootstrapError(message)
          : new Error(message);
        settleReject(err);
        this.rejectAllPending(err);
        this.terminateWorker();
      };
    });

    const normalizedOptions: EncoderOptions = {
      ...options,
      quality: resolveVideoQuality(options.quality),
    };

    onReady?.();

    try {
      const res = await this.sendRequest(
        (id) => ({ id, type: 'INIT', options: normalizedOptions }),
        'INIT_OK'
      );
      this._needsColorKeying = res.needsColorKeying;
      return { needsColorKeying: res.needsColorKeying };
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
    await this.sendRequest(
      (id) => ({ id, type: 'PREPARE_HOLD_PIXELS', width, height, buffer }),
      'HOLD_READY',
      [buffer]
    );
  }

  async addHoldFrame(timeMs: number, durationMs: number): Promise<void> {
    await this.sendRequest(
      (id) => ({ id, type: 'ADD_HOLD_FRAME', timeMs, durationMs }),
      'FRAME_OK'
    );
  }

  async finalize(): Promise<Blob> {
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
 * are unavailable (e.g., JSDOM unit tests or restricted browser environments).
 */
export class MainThreadEncodingSession implements EncodingSession {
  private encoder: VideoEncoder | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private scratchSurface: PixelBufferScratchSurface | null = null;
  private backgroundColor: string | undefined;
  private shouldColorKey = false;
  private disposed = false;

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
    options: EncoderOptions,
    onReady?: () => void
  ): Promise<{ needsColorKeying: boolean }> {
    if (this.disposed) {
      throw new Error('Encoding session has been disposed');
    }

    onReady?.();

    const resolvedQuality = resolveVideoQuality(options.quality);
    const normalizedOptions: EncoderOptions = {
      ...options,
      quality: resolvedQuality,
    };

    assertCanvasDimensions(
      normalizedOptions.width,
      normalizedOptions.height,
      'Encoding canvas',
      {
        requireInteger: true,
      }
    );

    registerFormats();
    const format = formatRegistry.getFormat(normalizedOptions.format);
    if (!format) {
      throw new Error(`Format "${normalizedOptions.format}" is not supported.`);
    }
    if (
      normalizedOptions.isTransparent &&
      !(await format.isAlphaSupported({
        width: normalizedOptions.width,
        height: normalizedOptions.height,
        quality: resolvedQuality,
        frameRate: normalizedOptions.fps,
      }))
    ) {
      throw new Error(formatAlphaUnsupportedError(normalizedOptions.format));
    }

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

    return { needsColorKeying: Boolean(encoder.needsColorKeying) };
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

/**
 * Cancellable EncodingSession wrapper that attempts Dedicated Worker encoding
 * and falls back once to MainThreadEncodingSession on pre-READY WorkerBootstrapError.
 */
export class ResilientEncodingSession implements EncodingSession {
  private activeSession: EncodingSession | null = null;
  private cancelled = false;
  private _encodingMode: EncodingMode;

  constructor(
    private readonly onFallback?: (error: WorkerBootstrapError) => void,
    private readonly workerSessionFactory: () => EncodingSession = () =>
      new WorkerEncodingSession(),
    private readonly mainThreadSessionFactory: () => EncodingSession = () =>
      new MainThreadEncodingSession(),
    private readonly canUseWorkerFn: () => boolean = canUseEncodingWorker
  ) {
    this._encodingMode = this.canUseWorkerFn() ? 'worker' : 'main-thread';
  }

  get encodingMode(): EncodingMode {
    return this._encodingMode;
  }

  get needsColorKeying(): boolean {
    return this.activeSession?.needsColorKeying ?? false;
  }

  async init(
    options: EncoderOptions,
    onReady?: () => void
  ): Promise<{ needsColorKeying: boolean }> {
    if (this.cancelled) {
      throw new Error('Encoding cancelled');
    }

    if (!this.canUseWorkerFn()) {
      const mainSession = this.mainThreadSessionFactory();
      this.activeSession = mainSession;
      this._encodingMode = 'main-thread';
      return await mainSession.init(options, onReady);
    }

    const workerSession = this.workerSessionFactory();
    this.activeSession = workerSession;
    this._encodingMode = 'worker';

    try {
      return await workerSession.init(options, onReady);
    } catch (err) {
      workerSession.dispose();
      if (this.cancelled || !(err instanceof WorkerBootstrapError)) {
        this.activeSession = null;
        throw err;
      }

      const mainSession = this.mainThreadSessionFactory();
      this.activeSession = mainSession;
      this._encodingMode = 'worker-fallback';
      this.onFallback?.(err);
      return await mainSession.init(options, onReady);
    }
  }

  private requireActiveSession(): EncodingSession {
    if (this.cancelled || !this.activeSession) {
      throw new Error('Encoding session is not active');
    }
    return this.activeSession;
  }

  addFrame(
    bitmap: ImageBitmap,
    timeMs: number,
    durationMs: number
  ): Promise<void> {
    return this.requireActiveSession().addFrame(bitmap, timeMs, durationMs);
  }

  addFramePixels(
    width: number,
    height: number,
    buffer: ArrayBuffer,
    timeMs: number,
    durationMs: number
  ): Promise<void> {
    return this.requireActiveSession().addFramePixels(
      width,
      height,
      buffer,
      timeMs,
      durationMs
    );
  }

  prepareHold(bitmap: ImageBitmap): Promise<void> {
    return this.requireActiveSession().prepareHold(bitmap);
  }

  prepareHoldPixels(
    width: number,
    height: number,
    buffer: ArrayBuffer
  ): Promise<void> {
    return this.requireActiveSession().prepareHoldPixels(width, height, buffer);
  }

  addHoldFrame(timeMs: number, durationMs: number): Promise<void> {
    return this.requireActiveSession().addHoldFrame(timeMs, durationMs);
  }

  finalize(): Promise<Blob> {
    return this.requireActiveSession().finalize();
  }

  cancel(): void {
    this.cancelled = true;
    this.activeSession?.cancel();
    this.activeSession = null;
  }

  dispose(): void {
    this.cancel();
  }
}

export function createResilientEncodingSession(
  onFallback?: (error: WorkerBootstrapError) => void
): ResilientEncodingSession {
  return new ResilientEncodingSession(onFallback);
}
