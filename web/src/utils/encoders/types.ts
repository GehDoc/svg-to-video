import type { VideoMetadata } from '../../../../shared/metadata';
import { getFormatCapability } from '@shared/formatCapabilities';

export const VIDEO_QUALITY_PRESETS = [
  'low',
  'medium',
  'high',
  'very-high',
] as const;

export type VideoQualityPreset = (typeof VIDEO_QUALITY_PRESETS)[number];

export const DEFAULT_VIDEO_QUALITY: VideoQualityPreset = 'high';

export function isVideoQualityPreset(
  value: unknown
): value is VideoQualityPreset {
  return (
    typeof value === 'string' &&
    (VIDEO_QUALITY_PRESETS as readonly string[]).includes(value)
  );
}

export function resolveVideoQuality(quality: unknown): VideoQualityPreset {
  if (quality === undefined) {
    return DEFAULT_VIDEO_QUALITY;
  }
  if (!isVideoQualityPreset(quality)) {
    throw new Error(
      `Invalid quality preset "${String(quality)}". Expected one of: ${VIDEO_QUALITY_PRESETS.join(', ')}.`
    );
  }
  return quality;
}

export interface EncoderOptions {
  width: number;
  height: number;
  fps: number;
  duration: number;
  backgroundColor?: string;
  isTransparent: boolean;
  metadata?: VideoMetadata;
  mimeType: string;
  format: string;
  loop?: boolean;
  quality?: VideoQualityPreset;
  sourceLabel: string;
}

export type EncoderCanvas = HTMLCanvasElement | OffscreenCanvas;
export type EncoderCanvasContext =
  CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface VideoEncoder {
  init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void>;
  addFrame(timestampMs: number, durationMs: number): Promise<void>;
  /**
   * Optional hook invoked once when a trailing hold sequence begins after
   * the hold frame has been composited onto the encoder canvas.
   */
  prepareHold?(): void;
  /**
   * Optional hook for trailing hold frames so buffered encoders can extend
   * the previous frame's delay instead of duplicating pixel buffers.
   */
  addHoldFrame?(timestampMs: number, durationMs: number): Promise<void>;
  finalize(): Promise<Blob>;
  cancel(): void;
  /**
   * Runtime hook for the renderer to know if this encoder instance
   * requires color keying to handle transparency.
   */
  readonly needsColorKeying?: boolean;
}

/**
 * Enhanced VideoFormat interface acting as a Factory for encoders.
 */
export interface VideoFormat {
  readonly id: string;
  readonly label: string;
  readonly extension: string;
  readonly mimeType: string;
  readonly supportsAlpha: boolean;
  readonly supportsMetadata: boolean;
  readonly supportsLoop: boolean;

  /**
   * Creates a new instance of the encoder for this format.
   */
  createEncoder(): VideoEncoder;

  /**
   * Checks if this format is supported in the current environment.
   */
  isSupported(resolution: { width: number; height: number }): Promise<boolean>;

  /**
   * Checks if alpha transparency is supported for this format at the given resolution
   * in the current browser environment.
   */
  isAlphaSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean>;

  /**
   * Returns true if this format requires color keying for transparency.
   */
  readonly needsColorKeying: boolean;
}

/**
 * Abstract base class for VideoFormat implementations to reduce redundancy.
 * Automatically resolves format capability metadata from shared/formatCapabilities.ts.
 */
export abstract class BaseFormat implements VideoFormat {
  readonly id: string;
  readonly label: string;
  readonly extension: string;
  readonly mimeType: string;
  readonly supportsAlpha: boolean;
  readonly supportsMetadata: boolean;
  readonly supportsLoop: boolean;
  readonly needsColorKeying: boolean;

  constructor(formatId: string) {
    const cap = getFormatCapability(formatId);
    if (!cap) {
      throw new Error(`Unknown format capability for ID: ${formatId}`);
    }
    this.id = cap.id;
    this.label = cap.label;
    this.extension = cap.extension;
    this.mimeType = cap.mimeType;
    this.supportsAlpha = cap.supportsAlpha;
    this.supportsMetadata = cap.supportsMetadata;
    this.supportsLoop = cap.supportsLoop;
    this.needsColorKeying = cap.needsColorKeying;
  }

  abstract createEncoder(): VideoEncoder;

  async isSupported(_resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return true; // Most formats work everywhere; MediaBunny will override this.
  }

  async isAlphaSupported(_resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return this.supportsAlpha;
  }
}

export function formatAlphaUnsupportedError(formatId: string): string {
  return `Format "${formatId}" does not support alpha transparency in this encoder.`;
}
