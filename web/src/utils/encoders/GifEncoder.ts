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

export class GifEncoder implements VideoEncoder {
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private ctx: EncoderCanvasContext | null = null;
  private encoder: ReturnType<typeof GIFEncoder> | null = null;
  private frameIndex = 0;
  private targetMs = 0;
  private emittedCentiseconds = 0;
  private maxColors = GIF_MAX_COLORS_MAP.high;

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    assertCanvasDimensions(options.width, options.height, 'GIF canvas', {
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
    this.encoder = GIFEncoder();
    this.frameIndex = 0;
    this.targetMs = 0;
    this.emittedCentiseconds = 0;
    this.maxColors = GIF_MAX_COLORS_MAP[resolveVideoQuality(options.quality)];
  }

  async addFrame(_timestampMs: number, durationMs: number): Promise<void> {
    if (!this.ctx || !this.options || !this.encoder) return;
    if (
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      !Number.isSafeInteger(Math.round((this.targetMs + durationMs) / 10))
    ) {
      throw new Error(`Invalid GIF frame duration: ${durationMs}`);
    }

    const { width, height, isTransparent, loop } = this.options;
    const imageData = this.ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const pixelCount = width * height;

    let palette: number[][];
    let index: Uint8Array;
    // Fresh cache per streamed frame because each frame computes its own palette
    const colorCache = new Map<number, number>();

    if (isTransparent) {
      let totalOpaque = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] >= 128) totalOpaque++;
      }

      if (totalOpaque === 0) {
        palette = [[0, 0, 0, 0]];
        index = new Uint8Array(pixelCount);
      } else {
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
        palette = [[0, 0, 0, 0], ...opaquePalette];
        index =
          opaquePalette.length > 0
            ? applyBayerPalette(data, width, height, palette, true, colorCache)
            : new Uint8Array(pixelCount);
      }
    } else {
      const exactRgba =
        data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
          ? data
          : data.slice();
      palette = quantize(exactRgba, this.maxColors, { format: 'rgb565' });
      index = applyBayerPalette(
        data,
        width,
        height,
        palette,
        false,
        colorCache
      );
    }

    this.targetMs += durationMs;
    const frameCentiseconds = Math.min(
      MAX_GIF_FRAME_CENTISECONDS,
      Math.max(1, Math.round(this.targetMs / 10) - this.emittedCentiseconds)
    );
    this.emittedCentiseconds += frameCentiseconds;

    const writeOptions: WriteFrameOpts = {
      delay: frameCentiseconds * 10,
      palette,
      ...(this.frameIndex === 0 ? { repeat: loop === false ? -1 : 0 } : {}),
      ...(isTransparent ? { transparent: true, transparentIndex: 0 } : {}),
    };

    this.encoder.writeFrame(index, width, height, writeOptions);
    const encodedBytes = this.encoder.bytesView?.()?.byteLength ?? 0;
    if (encodedBytes > MAX_GIF_BUFFER_BYTES) {
      this.cancel();
      throw new Error(
        `Animated GIF buffer exceeds ${Math.round(MAX_GIF_BUFFER_BYTES / (1024 * 1024))} MiB limit. Reduce duration, FPS, or resolution.`
      );
    }
    this.frameIndex++;
  }

  async finalize(): Promise<Blob> {
    if (!this.options || !this.encoder) {
      throw new Error('Encoder not initialized');
    }
    if (this.frameIndex === 0) {
      throw new Error('No frames added');
    }

    const { metadata, mimeType, sourceLabel } = this.options;
    const encoder = this.encoder;

    try {
      encoder.finish();
      const rawBytes =
        typeof encoder.bytes === 'function' ? encoder.bytes() : undefined;
      let gifBytes: Uint8Array<ArrayBuffer> = rawBytes
        ? rawBytes.buffer instanceof ArrayBuffer
          ? (rawBytes as Uint8Array<ArrayBuffer>)
          : new Uint8Array(rawBytes)
        : new Uint8Array(encoder.buffer);

      // Drop encoder state before assembling final metadata copy
      this.encoder = null;
      this.ctx = null;
      this.canvas = null;
      this.options = null;
      this.frameIndex = 0;
      this.targetMs = 0;
      this.emittedCentiseconds = 0;
      this.maxColors = GIF_MAX_COLORS_MAP.high;

      if (metadata) {
        gifBytes = injectGifMetadata(gifBytes, metadata, sourceLabel);
      }

      return new Blob([gifBytes], { type: mimeType || 'image/gif' });
    } finally {
      this.encoder = null;
      this.ctx = null;
      this.canvas = null;
      this.options = null;
      this.frameIndex = 0;
      this.targetMs = 0;
      this.emittedCentiseconds = 0;
      this.maxColors = GIF_MAX_COLORS_MAP.high;
    }
  }

  cancel(): void {
    this.encoder = null;
    this.ctx = null;
    this.canvas = null;
    this.options = null;
    this.frameIndex = 0;
    this.targetMs = 0;
    this.emittedCentiseconds = 0;
    this.maxColors = GIF_MAX_COLORS_MAP.high;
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
