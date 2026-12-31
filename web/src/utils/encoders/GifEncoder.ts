import { GIFEncoder, quantize, WriteFrameOpts } from 'gifenc';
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
import { injectGifMetadata as sharedInjectGifMetadata } from '@shared/gifMetadataInjector';
import pkg from '../../../../package.json';

export const BAYER_8X8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

export const BAYER_SPREAD = 12; // dither amplitude
export const BAYER_OFFSETS = new Float32Array(64);
for (let y = 0; y < 8; y++) {
  for (let x = 0; x < 8; x++) {
    BAYER_OFFSETS[(y << 3) | x] = (BAYER_8X8[y][x] / 64 - 0.5) * BAYER_SPREAD;
  }
}

export function applyBayerPalette(
  frameData: Uint8ClampedArray,
  width: number,
  height: number,
  palette: number[][],
  isTransparent: boolean,
  colorCache: Map<number, number>
): Uint8Array {
  const numPixels = width * height;
  const index = new Uint8Array(numPixels);

  // For transparent images, palette[0] is [0, 0, 0, 0] and palette[1..] are opaque colors.
  const searchStart = isTransparent ? 1 : 0;

  for (let y = 0; y < height; y++) {
    const yRowOffset = (y % 8) << 3;
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const offset = p * 4;

      if (isTransparent && frameData[offset + 3] < 128) {
        index[p] = 0;
        continue;
      }

      const dither = BAYER_OFFSETS[yRowOffset | (x & 7)];

      const r = Math.min(
        255,
        Math.max(0, Math.round(frameData[offset] + dither))
      );
      const g = Math.min(
        255,
        Math.max(0, Math.round(frameData[offset + 1] + dither))
      );
      const b = Math.min(
        255,
        Math.max(0, Math.round(frameData[offset + 2] + dither))
      );

      const key = (r << 16) | (g << 8) | b;
      let bestIdx = colorCache.get(key);
      if (bestIdx === undefined) {
        let bestDist = Infinity;
        bestIdx = searchStart;
        for (let i = searchStart; i < palette.length; i++) {
          const pal = palette[i];
          const dr = pal[0] - r;
          const dg = pal[1] - g;
          const db = pal[2] - b;
          const dist = dr * dr + dg * dg + db * db;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        colorCache.set(key, bestIdx);
      }
      index[p] = bestIdx;
    }
  }

  return index;
}

export const MAX_GIF_BUFFER_BYTES = 256 * 1024 * 1024;
export const MAX_GIF_FRAME_CENTISECONDS = 65535;
export const GIF_MAX_COLORS_MAP: Record<VideoQualityPreset, number> = {
  low: 64,
  medium: 128,
  high: 192,
  'very-high': 256,
};

interface PendingGifFrame {
  index: Uint8Array;
  palette: number[][];
  delayCentiseconds: number;
}

function pixelsEqual(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  // Uint32Array throws RangeError unless byteOffset and byteLength are multiples of 4;
  // when aligned (all real RGBA ImageData buffers), compare 1 RGBA pixel per iteration.
  if (
    a.byteOffset % 4 === 0 &&
    b.byteOffset % 4 === 0 &&
    a.byteLength % 4 === 0
  ) {
    const a32 = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >>> 2);
    const b32 = new Uint32Array(b.buffer, b.byteOffset, b.byteLength >>> 2);
    for (let i = 0; i < a32.length; i++) {
      if (a32[i] !== b32[i]) return false;
    }
    return true;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export class GifEncoder implements VideoEncoder {
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private ctx: EncoderCanvasContext | null = null;
  private encoder: ReturnType<typeof GIFEncoder> | null = null;
  private frameIndex = 0;
  private targetMs = 0;
  private emittedCentiseconds = 0;
  private maxColors = GIF_MAX_COLORS_MAP.high;
  private pendingFrame: PendingGifFrame | null = null;
  private prevFramePixels: Uint8ClampedArray | null = null;
  private holdFrameCaptured = false;

  private resetState(): void {
    this.encoder = null;
    this.ctx = null;
    this.canvas = null;
    this.options = null;
    this.frameIndex = 0;
    this.targetMs = 0;
    this.emittedCentiseconds = 0;
    this.maxColors = GIF_MAX_COLORS_MAP.high;
    this.pendingFrame = null;
    this.prevFramePixels = null;
    this.holdFrameCaptured = false;
  }

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    assertCanvasDimensions(options.width, options.height, 'GIF canvas', {
      requireInteger: true,
    });

    this.resetState();

    const ctx = canvas.getContext('2d', {
      alpha: options.isTransparent,
    }) as EncoderCanvasContext | null;
    if (!ctx) {
      throw new Error('Could not get 2D context');
    }

    this.options = options;
    this.canvas = canvas;
    this.ctx = ctx;
    this.encoder = GIFEncoder();
    this.maxColors = GIF_MAX_COLORS_MAP[resolveVideoQuality(options.quality)];
  }

  private consumeFrameCentiseconds(durationMs: number): number {
    if (
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      !Number.isSafeInteger(Math.round((this.targetMs + durationMs) / 10))
    ) {
      throw new Error(`Invalid GIF frame duration: ${durationMs}`);
    }

    this.targetMs += durationMs;
    const frameCentiseconds = Math.min(
      MAX_GIF_FRAME_CENTISECONDS,
      Math.max(1, Math.round(this.targetMs / 10) - this.emittedCentiseconds)
    );
    this.emittedCentiseconds += frameCentiseconds;
    return frameCentiseconds;
  }

  private flushPendingFrame(): void {
    if (!this.pendingFrame || !this.encoder || !this.options) return;

    const { width, height, isTransparent, loop } = this.options;
    const frame = this.pendingFrame;
    this.pendingFrame = null;

    const writeOptions: WriteFrameOpts = {
      delay: frame.delayCentiseconds * 10,
      palette: frame.palette,
      ...(this.frameIndex === 0 ? { repeat: loop === false ? -1 : 0 } : {}),
      ...(isTransparent ? { transparent: true, transparentIndex: 0 } : {}),
    };

    this.encoder.writeFrame(frame.index, width, height, writeOptions);
    const encodedBytes = this.encoder.bytesView?.()?.byteLength ?? 0;
    if (encodedBytes > MAX_GIF_BUFFER_BYTES) {
      this.cancel();
      throw new Error(
        `Animated GIF buffer exceeds ${Math.round(MAX_GIF_BUFFER_BYTES / (1024 * 1024))} MiB limit. Reduce duration, FPS, or resolution.`
      );
    }
    this.frameIndex++;
  }

  private extendPendingFrameOrFlush(frameCentiseconds: number): void {
    if (!this.pendingFrame) return;

    const combined = this.pendingFrame.delayCentiseconds + frameCentiseconds;
    if (combined <= MAX_GIF_FRAME_CENTISECONDS) {
      this.pendingFrame.delayCentiseconds = combined;
      return;
    }

    const overflow = combined - MAX_GIF_FRAME_CENTISECONDS;
    const { index, palette } = this.pendingFrame;
    this.pendingFrame.delayCentiseconds = MAX_GIF_FRAME_CENTISECONDS;
    this.flushPendingFrame();
    this.pendingFrame = {
      index,
      palette,
      delayCentiseconds: overflow,
    };
  }

  private quantizeAndDitherFrame(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    isTransparent: boolean
  ): { palette: number[][]; index: Uint8Array } {
    const pixelCount = width * height;
    // Fresh cache per streamed frame because each frame computes its own palette
    const colorCache = new Map<number, number>();

    if (isTransparent) {
      let totalOpaque = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] >= 128) totalOpaque++;
      }

      if (totalOpaque === 0) {
        return {
          palette: [[0, 0, 0, 0]],
          index: new Uint8Array(pixelCount),
        };
      }

      let opaquePixels: Uint8ClampedArray;
      // gifenc.quantize reads `new Uint32Array(rgba.buffer)` directly, ignoring byteOffset/byteLength,
      // so only pass `data` directly when it owns the exact full ArrayBuffer.
      if (
        totalOpaque === pixelCount &&
        data.byteOffset === 0 &&
        data.byteLength === data.buffer.byteLength
      ) {
        opaquePixels = data;
      } else {
        opaquePixels = new Uint8ClampedArray(totalOpaque * 4);
        let offset = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] >= 128) {
            opaquePixels[offset++] = data[i];
            opaquePixels[offset++] = data[i + 1];
            opaquePixels[offset++] = data[i + 2];
            opaquePixels[offset++] = 255;
          }
        }
      }

      const opaquePalette = quantize(
        opaquePixels,
        Math.min(this.maxColors, 255),
        {
          format: 'rgb565',
        }
      );
      const palette = [[0, 0, 0, 0], ...opaquePalette];
      const index =
        opaquePalette.length > 0
          ? applyBayerPalette(data, width, height, palette, true, colorCache)
          : new Uint8Array(pixelCount);
      return { palette, index };
    }

    const exactRgba =
      data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
        ? data
        : data.slice();
    const palette = quantize(exactRgba, this.maxColors, { format: 'rgb565' });
    const index = applyBayerPalette(
      data,
      width,
      height,
      palette,
      false,
      colorCache
    );
    return { palette, index };
  }

  async addFrame(_timestampMs: number, durationMs: number): Promise<void> {
    if (!this.ctx || !this.options || !this.encoder) return;

    const frameCentiseconds = this.consumeFrameCentiseconds(durationMs);
    this.holdFrameCaptured = false;

    const { width, height, isTransparent } = this.options;
    const imageData = this.ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    if (
      this.pendingFrame &&
      this.prevFramePixels &&
      pixelsEqual(this.prevFramePixels, data)
    ) {
      this.extendPendingFrameOrFlush(frameCentiseconds);
      return;
    }

    this.flushPendingFrame();
    if (!this.encoder || !this.options) return;

    const { palette, index } = this.quantizeAndDitherFrame(
      data,
      width,
      height,
      isTransparent
    );
    this.prevFramePixels = data;
    this.pendingFrame = {
      index,
      palette,
      delayCentiseconds: frameCentiseconds,
    };
  }

  prepareHold(): void {
    this.holdFrameCaptured = false;
  }

  async addHoldFrame(timestampMs: number, durationMs: number): Promise<void> {
    if (!this.ctx || !this.options || !this.encoder) return;

    if (!this.holdFrameCaptured || !this.pendingFrame) {
      await this.addFrame(timestampMs, durationMs);
      this.holdFrameCaptured = true;
      return;
    }

    const frameCentiseconds = this.consumeFrameCentiseconds(durationMs);
    this.extendPendingFrameOrFlush(frameCentiseconds);
  }

  async finalize(): Promise<Blob> {
    if (!this.options || !this.encoder) {
      throw new Error('Encoder not initialized');
    }
    if (!this.pendingFrame && this.frameIndex === 0) {
      throw new Error('No frames added');
    }

    const { metadata, mimeType, sourceLabel } = this.options;
    const encoder = this.encoder;

    try {
      this.flushPendingFrame();
      encoder.finish();
      const rawBytes =
        typeof encoder.bytes === 'function' ? encoder.bytes() : undefined;
      let gifBytes: Uint8Array<ArrayBuffer> = rawBytes
        ? rawBytes.buffer instanceof ArrayBuffer
          ? (rawBytes as Uint8Array<ArrayBuffer>)
          : new Uint8Array(rawBytes)
        : new Uint8Array(encoder.buffer);

      // Drop encoder state before assembling final metadata copy
      this.resetState();

      if (metadata) {
        gifBytes = injectGifMetadata(gifBytes, metadata, sourceLabel);
      }

      return new Blob([gifBytes], { type: mimeType || 'image/gif' });
    } finally {
      this.resetState();
    }
  }

  cancel(): void {
    this.resetState();
  }

  get needsColorKeying(): boolean {
    return true;
  }
}
export function injectGifMetadata(
  gifBytes: Uint8Array<ArrayBuffer>,
  metadata?: EncoderOptions['metadata'],
  sourceLabel?: string
): Uint8Array<ArrayBuffer> {
  return sharedInjectGifMetadata(gifBytes, metadata, pkg.version, sourceLabel);
}

export class GifFormat extends BaseFormat {
  constructor() {
    super('gif');
  }

  createEncoder(): VideoEncoder {
    return new GifEncoder();
  }
}
