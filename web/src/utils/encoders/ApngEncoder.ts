import UPNG from 'upng-js';
import { assertCanvasDimensions } from '@shared/dimensionUtils';
import {
  VideoEncoder,
  EncoderOptions,
  BaseFormat,
  EncoderCanvas,
  EncoderCanvasContext,
  resolveVideoQuality,
  type VideoQualityPreset,
} from './types';
import {
  injectApngMetadata as sharedInjectApngMetadata,
  setApngNumPlays as sharedSetApngNumPlays,
} from '@shared/apngMetadataInjector';
import pkg from '../../../../package.json';

export const MAX_APNG_BUFFER_BYTES = 256 * 1024 * 1024;
export const MAX_APNG_FRAME_DELAY_MS = 65535;
export const MAX_APNG_SINGLE_STEP_DURATION_MS = 3_600_000;
export const APNG_COLOR_COUNT_MAP: Record<VideoQualityPreset, number> = {
  low: 64,
  medium: 128,
  high: 256,
  'very-high': 0,
};

export interface EncoderFrame {
  data: Uint8Array<ArrayBuffer>; // RGBA
  delay: number; // in milliseconds
}

export class ApngEncoder implements VideoEncoder {
  private frames: EncoderFrame[] = [];
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private ctx: EncoderCanvasContext | null = null;
  private totalRawBytes = 0;
  private targetMs = 0;
  private emittedMs = 0;
  private holdFrameCaptured = false;
  private colorCount = APNG_COLOR_COUNT_MAP.high;

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    assertCanvasDimensions(options.width, options.height, 'aPNG canvas', {
      requireInteger: true,
    });

    this.options = options;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', {
      alpha: options.isTransparent,
    }) as EncoderCanvasContext | null;
    if (!this.ctx) {
      throw new Error('Could not get 2D context');
    }
    this.frames = [];
    this.totalRawBytes = 0;
    this.targetMs = 0;
    this.emittedMs = 0;
    this.holdFrameCaptured = false;
    this.colorCount =
      APNG_COLOR_COUNT_MAP[resolveVideoQuality(options.quality)];
  }

  private computeAccumulatedDelayMs(durationMs: number): number {
    if (
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      durationMs > MAX_APNG_SINGLE_STEP_DURATION_MS ||
      !Number.isSafeInteger(Math.round(this.targetMs + durationMs))
    ) {
      throw new Error(`Invalid aPNG frame duration: ${durationMs}`);
    }
    this.targetMs += durationMs;
    const frameDelayMs = Math.max(
      1,
      Math.round(this.targetMs) - this.emittedMs
    );
    this.emittedMs += frameDelayMs;
    return frameDelayMs;
  }

  private assertEncodeMemoryBudget(
    additionalFrames: number,
    frameBytes: number,
    includeNewRawBuffer: boolean
  ): void {
    const nextRawBytes =
      this.totalRawBytes + (includeNewRawBuffer ? frameBytes : 0);
    // UPNG.encode allocates Uint8Array(bufs[0].byteLength * bufs.length + 100) across all frames
    const projectedUpngBufferBytes =
      (this.frames.length + additionalFrames) * frameBytes;
    if (
      nextRawBytes > MAX_APNG_BUFFER_BYTES ||
      projectedUpngBufferBytes > MAX_APNG_BUFFER_BYTES
    ) {
      this.cancel();
      throw new Error(
        `Animated PNG (aPNG) raw buffer exceeds ${Math.round(MAX_APNG_BUFFER_BYTES / (1024 * 1024))} MiB limit. Reduce duration, FPS, or resolution.`
      );
    }
  }

  private pushFrameWithDelaySplit(
    data: Uint8Array<ArrayBuffer>,
    delayMs: number,
    frameBytes: number,
    includeNewRawBuffer: boolean
  ): void {
    const chunksNeeded = Math.ceil(delayMs / MAX_APNG_FRAME_DELAY_MS);
    this.assertEncodeMemoryBudget(
      chunksNeeded,
      frameBytes,
      includeNewRawBuffer
    );

    let remaining = delayMs;
    while (remaining > 0) {
      const chunkDelay = Math.min(MAX_APNG_FRAME_DELAY_MS, remaining);
      this.frames.push({
        data,
        delay: chunkDelay,
      });
      remaining -= chunkDelay;
    }
  }

  async addFrame(_timestampMs: number, durationMs: number): Promise<void> {
    if (!this.ctx || !this.options) return;

    const { width, height } = this.options;
    const expectedBytes = width * height * 4;
    const frameDelayMs = this.computeAccumulatedDelayMs(durationMs);
    const chunksNeeded = Math.ceil(frameDelayMs / MAX_APNG_FRAME_DELAY_MS);
    this.assertEncodeMemoryBudget(chunksNeeded, expectedBytes, true);

    this.holdFrameCaptured = false;

    const imageData = this.ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    const exactBuffer: ArrayBuffer =
      data.buffer instanceof ArrayBuffer &&
      data.byteOffset === 0 &&
      data.byteLength === expectedBytes &&
      data.buffer.byteLength === expectedBytes
        ? data.buffer
        : new Uint8Array(data).buffer;

    this.pushFrameWithDelaySplit(
      new Uint8Array(exactBuffer),
      frameDelayMs,
      expectedBytes,
      true
    );
    this.totalRawBytes += expectedBytes;
  }

  prepareHold(): void {
    this.holdFrameCaptured = false;
  }

  async addHoldFrame(timestampMs: number, durationMs: number): Promise<void> {
    if (!this.ctx || !this.options) return;

    if (!this.holdFrameCaptured || this.frames.length === 0) {
      await this.addFrame(timestampMs, durationMs);
      this.holdFrameCaptured = true;
      return;
    }

    const { width, height } = this.options;
    const frameBytes = width * height * 4;
    const frameDelayMs = this.computeAccumulatedDelayMs(durationMs);
    const lastFrame = this.frames[this.frames.length - 1];
    const room = Math.max(0, MAX_APNG_FRAME_DELAY_MS - lastFrame.delay);
    const extendBy = Math.min(room, frameDelayMs);
    const overflow = frameDelayMs - extendBy;

    if (overflow > 0) {
      const chunksNeeded = Math.ceil(overflow / MAX_APNG_FRAME_DELAY_MS);
      this.assertEncodeMemoryBudget(chunksNeeded, frameBytes, false);
    }

    lastFrame.delay += extendBy;

    if (overflow > 0) {
      // Share existing immutable RGBA buffer reference without double-counting raw bytes
      this.pushFrameWithDelaySplit(lastFrame.data, overflow, frameBytes, false);
    }
  }

  async finalize(): Promise<Blob> {
    if (!this.options) throw new Error('Encoder not initialized');
    if (this.frames.length === 0) throw new Error('No frames added');

    const { width, height, mimeType, metadata, loop, sourceLabel } =
      this.options;
    const colorCount = this.colorCount;

    let buffer: Uint8Array<ArrayBuffer>;
    try {
      const buffers = this.frames.map((f) => f.data.buffer);
      const delays = this.frames.map((f) => f.delay);

      // UPNG.encode expects an array of ArrayBuffers (one per frame)
      buffer = new Uint8Array(
        UPNG.encode(buffers, width, height, colorCount, delays)
      );
    } finally {
      this.frames = [];
      this.canvas = null;
      this.ctx = null;
      this.options = null;
      this.totalRawBytes = 0;
      this.targetMs = 0;
      this.emittedMs = 0;
      this.holdFrameCaptured = false;
      this.colorCount = APNG_COLOR_COUNT_MAP.high;
    }

    if (loop === false) {
      buffer = setApngNumPlays(buffer, 1);
    }

    if (metadata) {
      buffer = injectApngMetadata(buffer, metadata, sourceLabel);
    }

    return new Blob([buffer], { type: mimeType });
  }

  cancel(): void {
    this.frames = [];
    this.canvas = null;
    this.ctx = null;
    this.options = null;
    this.totalRawBytes = 0;
    this.targetMs = 0;
    this.emittedMs = 0;
    this.holdFrameCaptured = false;
    this.colorCount = APNG_COLOR_COUNT_MAP.high;
  }

  get needsColorKeying(): boolean {
    return false;
  }
}
export function injectApngMetadata(
  buffer: Uint8Array<ArrayBuffer>,
  metadata?: EncoderOptions['metadata'],
  sourceLabel?: string
): Uint8Array<ArrayBuffer> {
  return sharedInjectApngMetadata(buffer, metadata, pkg.version, sourceLabel);
}

export function setApngNumPlays(
  buffer: Uint8Array<ArrayBuffer>,
  numPlays: number
): Uint8Array<ArrayBuffer> {
  return sharedSetApngNumPlays(buffer, numPlays);
}

export class ApngFormat extends BaseFormat {
  constructor() {
    super('apng');
  }

  createEncoder(): VideoEncoder {
    return new ApngEncoder();
  }
}
