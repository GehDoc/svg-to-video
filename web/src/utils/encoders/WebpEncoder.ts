import {
  BaseFormat,
  EncoderCanvas,
  EncoderOptions,
  resolveVideoQuality,
  VideoEncoder,
  type VideoQualityPreset,
} from './types';
import {
  extractWebpFramePayload,
  MAX_WEBP_DIMENSION,
  muxAnimatedWebp,
  type MuxWebpFrameInput,
} from '@shared/webpMuxer';
import pkg from '../../../../package.json';

export const MAX_WEBP_BUFFER_BYTES = 256 * 1024 * 1024;
export const WEBP_QUALITY_MAP: Record<VideoQualityPreset, number> = {
  low: 0.6,
  medium: 0.75,
  high: 0.9,
  'very-high': 0.98,
};
const DEFAULT_WEBP_QUALITY = WEBP_QUALITY_MAP.high;

let cachedWebpSupportPromise: Promise<boolean> | null = null;

export function resetWebpSupportCache(): void {
  cachedWebpSupportPromise = null;
}

async function encodeCanvasToWebpBlob(
  canvas: EncoderCanvas,
  quality = DEFAULT_WEBP_QUALITY
): Promise<Blob> {
  let blob: Blob | null;

  if (
    'convertToBlob' in canvas &&
    typeof (canvas as OffscreenCanvas).convertToBlob === 'function'
  ) {
    blob = await (canvas as OffscreenCanvas).convertToBlob({
      type: 'image/webp',
      quality,
    });
  } else if (
    'toBlob' in canvas &&
    typeof (canvas as HTMLCanvasElement).toBlob === 'function'
  ) {
    blob = await new Promise<Blob | null>((resolve) => {
      (canvas as HTMLCanvasElement).toBlob(resolve, 'image/webp', quality);
    });
  } else {
    throw new Error('Canvas does not support WebP blob encoding');
  }

  if (!blob || blob.type !== 'image/webp') {
    throw new Error(
      `Browser failed to encode WebP frame (received "${blob?.type ?? 'null'}")`
    );
  }
  return blob;
}

async function probeWebpCanvasSupport(): Promise<boolean> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(1, 1);
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.convertToBlob !== 'function') {
        return false;
      }
      const blob = await canvas.convertToBlob({ type: 'image/webp' });
      return blob.type === 'image/webp';
    } catch {
      return false;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.toBlob !== 'function') {
        return false;
      }
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/webp');
      });
      return blob?.type === 'image/webp';
    } catch {
      return false;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return false;
}

export class WebpEncoder implements VideoEncoder {
  private frames: MuxWebpFrameInput[] = [];
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private iccpChunk: Uint8Array | undefined;
  private anyFrameHasAlpha = false;
  private totalPayloadBytes = 0;
  private targetMs = 0;
  private emittedMs = 0;
  private qualityFactor = DEFAULT_WEBP_QUALITY;

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    if (
      !Number.isInteger(options.width) ||
      !Number.isInteger(options.height) ||
      options.width < 1 ||
      options.height < 1 ||
      options.width > MAX_WEBP_DIMENSION ||
      options.height > MAX_WEBP_DIMENSION
    ) {
      throw new Error(
        `WebP dimensions ${options.width}x${options.height} exceed ${MAX_WEBP_DIMENSION}px limit`
      );
    }

    const ctx = canvas.getContext('2d', { alpha: options.isTransparent });
    if (!ctx) {
      throw new Error('Could not get 2D context');
    }

    this.options = options;
    this.canvas = canvas;
    this.frames = [];
    this.iccpChunk = undefined;
    this.anyFrameHasAlpha = false;
    this.totalPayloadBytes = 0;
    this.targetMs = 0;
    this.emittedMs = 0;
    this.qualityFactor = WEBP_QUALITY_MAP[resolveVideoQuality(options.quality)];
  }

  async addFrame(_timestampMs: number, durationMs: number): Promise<void> {
    if (!this.canvas || !this.options) return;
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      throw new Error(`Invalid WebP frame duration: ${durationMs}`);
    }

    const blob = await encodeCanvasToWebpBlob(this.canvas, this.qualityFactor);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extracted = extractWebpFramePayload(bytes);

    if (!this.iccpChunk && extracted.iccpChunk) {
      this.iccpChunk = extracted.iccpChunk;
      this.totalPayloadBytes +=
        8 +
        extracted.iccpChunk.byteLength +
        (extracted.iccpChunk.byteLength & 1);
    }
    if (extracted.hasAlpha) {
      this.anyFrameHasAlpha = true;
    }

    const anmfPayloadBytes = 16 + extracted.payload.byteLength;
    this.totalPayloadBytes += 8 + anmfPayloadBytes + (anmfPayloadBytes & 1);
    if (this.totalPayloadBytes > MAX_WEBP_BUFFER_BYTES) {
      this.cancel();
      throw new Error(
        `Animated WebP buffer exceeds ${Math.round(MAX_WEBP_BUFFER_BYTES / (1024 * 1024))} MiB limit. Reduce duration, FPS, or resolution.`
      );
    }

    this.targetMs += durationMs;
    const frameDurationMs = Math.max(
      1,
      Math.round(this.targetMs) - this.emittedMs
    );
    this.emittedMs += frameDurationMs;

    this.frames.push({
      payload: extracted.payload,
      durationMs: frameDurationMs,
    });
  }

  async finalize(): Promise<Blob> {
    if (!this.options) throw new Error('Encoder not initialized');
    if (this.frames.length === 0) throw new Error('No frames added');

    const {
      width,
      height,
      mimeType,
      metadata,
      loop,
      sourceLabel,
      backgroundColor,
      isTransparent,
    } = this.options;
    const frames = this.frames;
    const iccpChunk = this.iccpChunk;
    const hasAlpha = this.anyFrameHasAlpha || isTransparent;

    // Release instance references before allocating final container buffer
    this.frames = [];
    this.iccpChunk = undefined;
    this.canvas = null;
    this.options = null;
    this.totalPayloadBytes = 0;
    this.qualityFactor = DEFAULT_WEBP_QUALITY;

    let buffer: Uint8Array<ArrayBuffer>;
    try {
      buffer = muxAnimatedWebp(frames, {
        width,
        height,
        loopCount: loop === false ? 1 : 0,
        backgroundColor,
        transparent: isTransparent,
        hasAlpha,
        iccpChunk,
        metadata,
        version: pkg.version,
        sourceLabel,
        includeAttribution: true,
      });
    } finally {
      frames.length = 0;
    }

    return new Blob([buffer], { type: mimeType || 'image/webp' });
  }

  cancel(): void {
    this.frames = [];
    this.iccpChunk = undefined;
    this.canvas = null;
    this.options = null;
    this.totalPayloadBytes = 0;
    this.targetMs = 0;
    this.emittedMs = 0;
    this.qualityFactor = DEFAULT_WEBP_QUALITY;
  }

  get needsColorKeying(): boolean {
    return false;
  }
}

export class WebpFormat extends BaseFormat {
  constructor() {
    super('webp');
  }

  createEncoder(): VideoEncoder {
    return new WebpEncoder();
  }

  override async isSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    if (
      !resolution ||
      !Number.isInteger(resolution.width) ||
      !Number.isInteger(resolution.height) ||
      resolution.width < 1 ||
      resolution.height < 1 ||
      resolution.width > MAX_WEBP_DIMENSION ||
      resolution.height > MAX_WEBP_DIMENSION
    ) {
      return false;
    }

    if (!cachedWebpSupportPromise) {
      cachedWebpSupportPromise = probeWebpCanvasSupport();
    }
    return cachedWebpSupportPromise;
  }
}
