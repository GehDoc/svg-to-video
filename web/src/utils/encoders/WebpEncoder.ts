import {
  BaseFormat,
  EncoderCanvas,
  EncoderCanvasContext,
  EncoderOptions,
  resolveVideoQuality,
  VideoEncoder,
  type VideoQualityPreset,
} from './types';
import {
  computeWebpDeltaRect,
  extractWebpFramePayload,
  MAX_WEBP_DIMENSION,
  MAX_WEBP_FRAME_DURATION_MS,
  muxAnimatedWebp,
  type MuxWebpFrameInput,
  type WebpCropRect,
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
  private ctx: EncoderCanvasContext | null = null;
  private scratchCanvas: EncoderCanvas | null = null;
  private scratchCtx: EncoderCanvasContext | null = null;
  private prevFramePixels: Uint8ClampedArray | null = null;
  private iccpChunk: Uint8Array | undefined;
  private anyFrameHasAlpha = false;
  private totalPayloadBytes = 0;
  private targetMs = 0;
  private emittedMs = 0;
  private holdFrameCaptured = false;
  private qualityFactor = DEFAULT_WEBP_QUALITY;

  private resetState(): void {
    if (this.scratchCanvas) {
      this.scratchCanvas.width = 0;
      this.scratchCanvas.height = 0;
    }
    this.frames = [];
    this.options = null;
    this.canvas = null;
    this.ctx = null;
    this.scratchCanvas = null;
    this.scratchCtx = null;
    this.prevFramePixels = null;
    this.iccpChunk = undefined;
    this.anyFrameHasAlpha = false;
    this.totalPayloadBytes = 0;
    this.targetMs = 0;
    this.emittedMs = 0;
    this.holdFrameCaptured = false;
    this.qualityFactor = DEFAULT_WEBP_QUALITY;
  }

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    this.resetState();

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

    const ctx = canvas.getContext('2d', {
      alpha: options.isTransparent,
    }) as EncoderCanvasContext | null;
    if (!ctx) {
      throw new Error('Could not get 2D context');
    }

    this.options = options;
    this.canvas = canvas;
    this.ctx = ctx;
    this.qualityFactor = WEBP_QUALITY_MAP[resolveVideoQuality(options.quality)];
  }

  private nextFrameDurationMs(durationMs: number, commit = true): number {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      throw new Error(`Invalid WebP frame duration: ${durationMs}`);
    }
    const nextTargetMs = this.targetMs + durationMs;
    const frameDurationMs = Math.max(
      1,
      Math.round(nextTargetMs) - this.emittedMs
    );
    if (commit) {
      this.targetMs = nextTargetMs;
      this.emittedMs += frameDurationMs;
    }
    return frameDurationMs;
  }

  private cropToScratch(
    rect: WebpCropRect,
    isTransparent: boolean
  ): EncoderCanvas {
    if (!this.scratchCanvas) {
      if (
        this.canvas &&
        'convertToBlob' in this.canvas &&
        typeof OffscreenCanvas !== 'undefined'
      ) {
        this.scratchCanvas = new OffscreenCanvas(rect.width, rect.height);
      } else {
        const el = document.createElement('canvas');
        el.width = rect.width;
        el.height = rect.height;
        this.scratchCanvas = el;
      }
    } else if (
      this.scratchCanvas.width !== rect.width ||
      this.scratchCanvas.height !== rect.height
    ) {
      this.scratchCanvas.width = rect.width;
      this.scratchCanvas.height = rect.height;
    }

    if (!this.scratchCtx) {
      this.scratchCtx = this.scratchCanvas.getContext('2d', {
        alpha: isTransparent,
      }) as EncoderCanvasContext | null;
      if (!this.scratchCtx) {
        this.scratchCanvas.width = 0;
        this.scratchCanvas.height = 0;
        this.scratchCanvas = null;
        throw new Error('Could not get WebP scratch 2D context');
      }
    }

    this.scratchCtx.clearRect(0, 0, rect.width, rect.height);
    (this.scratchCtx as CanvasRenderingContext2D).drawImage(
      this.canvas as CanvasImageSource,
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      0,
      0,
      rect.width,
      rect.height
    );
    return this.scratchCanvas;
  }

  private tryExtendLastFrame(durationMs: number): boolean {
    const lastFrame = this.frames[this.frames.length - 1];
    if (
      !lastFrame ||
      lastFrame.durationMs + durationMs > MAX_WEBP_FRAME_DURATION_MS
    ) {
      return false;
    }
    lastFrame.durationMs += durationMs;
    return true;
  }

  async addFrame(_timestampMs: number, durationMs: number): Promise<void> {
    if (!this.canvas || !this.options) return;
    this.holdFrameCaptured = false;

    const frameDurationMs = this.nextFrameDurationMs(durationMs);
    const { width, height, isTransparent } = this.options;

    let targetCanvas: EncoderCanvas = this.canvas;
    let frameMetadata: Pick<
      MuxWebpFrameInput,
      'x' | 'y' | 'width' | 'height' | 'disposeToBackground' | 'blend'
    > = {
      x: 0,
      y: 0,
      width,
      height,
      disposeToBackground: true,
      blend: false,
    };
    let currentPixels: Uint8ClampedArray | null = null;

    if (
      this.ctx &&
      typeof (this.ctx as Partial<CanvasRenderingContext2D>).getImageData ===
        'function'
    ) {
      currentPixels = this.ctx.getImageData(0, 0, width, height).data;
      const cropRect = computeWebpDeltaRect(
        this.prevFramePixels,
        currentPixels,
        width,
        height,
        isTransparent
      );

      if (cropRect === null && this.tryExtendLastFrame(frameDurationMs)) {
        this.prevFramePixels = currentPixels;
        return;
      }

      const rect = cropRect ?? { x: 0, y: 0, width, height };
      if (
        rect.x !== 0 ||
        rect.y !== 0 ||
        rect.width !== width ||
        rect.height !== height
      ) {
        targetCanvas = this.cropToScratch(rect, isTransparent);
      }

      frameMetadata = {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        disposeToBackground: false,
        blend: false,
      };
    }

    const blob = await encodeCanvasToWebpBlob(targetCanvas, this.qualityFactor);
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

    if (currentPixels) {
      this.prevFramePixels = currentPixels;
    }

    this.frames.push({
      payload: extracted.payload,
      durationMs: frameDurationMs,
      ...frameMetadata,
    });
  }

  prepareHold(): void {
    this.holdFrameCaptured = false;
  }

  async addHoldFrame(timestampMs: number, durationMs: number): Promise<void> {
    if (!this.canvas || !this.options) return;

    if (!this.holdFrameCaptured || this.frames.length === 0) {
      await this.addFrame(timestampMs, durationMs);
      this.holdFrameCaptured = true;
      return;
    }

    const projectedDurationMs = this.nextFrameDurationMs(durationMs, false);
    if (this.tryExtendLastFrame(projectedDurationMs)) {
      this.nextFrameDurationMs(durationMs, true);
      return;
    }
    await this.addFrame(timestampMs, durationMs);
    this.holdFrameCaptured = true;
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
    this.resetState();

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
    this.resetState();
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
