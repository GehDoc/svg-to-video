import type {
  AnalyticsEventMap,
  CaptureMethodType,
  ConversionFailureStage,
} from './analytics-schema.js';

export interface ConversionTrackerOptions {
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  fps: number;
  videoDurationSec: number;
  width?: number;
  height?: number;
  resolutionPreset?: string;
  scale?: number;
  isDimensionsDetected?: boolean;
}

export type TrackFn = <K extends keyof AnalyticsEventMap>(
  eventName: K,
  properties: AnalyticsEventMap[K]
) => void | Promise<unknown>;

/**
 * Calculates elapsed duration in seconds.
 * Uses performance.now() if available, otherwise Date.now().
 */
export function calculateElapsedSec(startTimeMs: number): number {
  const now =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  return parseFloat(((now - startTimeMs) / 1000).toFixed(2));
}

const MAX_TELEMETRY_ERROR_CHARS = 256;

/**
 * Strips local filesystem paths, file:// URIs, and caps error strings before
 * dispatching anonymous conversion-failed telemetry.
 */
export function sanitizeErrorForTelemetry(message: string): string {
  const sanitized = message
    .replace(/file:\/\/[^\s"']+/gi, '<path>')
    .replace(/[A-Za-z]:\\[^\s"']+/g, '<path>')
    .replace(
      /(^|[\s"':=(])(\/(?:home|Users|tmp|var|etc|opt|usr|mnt|data|app|root|srv|Volumes)(?:\/[^\s"'):;,]*)*)/g,
      '$1<path>'
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (sanitized.length <= MAX_TELEMETRY_ERROR_CHARS) {
    return sanitized;
  }
  return `${sanitized.slice(0, MAX_TELEMETRY_ERROR_CHARS - 3)}...`;
}

function optionalDimensionFields(options: ConversionTrackerOptions): {
  width?: number;
  height?: number;
  resolutionPreset?: string;
  scale?: number;
} {
  return {
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
    ...(options.resolutionPreset !== undefined
      ? { resolutionPreset: options.resolutionPreset }
      : {}),
    ...(options.scale !== undefined ? { scale: options.scale } : {}),
  };
}

/**
 * Shared ConversionTracker class that manages timing state and telemetry dispatch
 * for video/image rendering across Web Studio, CLI, and MCP interfaces.
 */
export class ConversionTracker {
  private startTimeMs: number;
  private currentStage: ConversionFailureStage = 'unknown';
  private currentFrame?: number;

  constructor(
    private options: ConversionTrackerOptions,
    private trackFn: TrackFn
  ) {
    this.startTimeMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  setStage(stage: ConversionFailureStage, frame?: number): void {
    this.currentStage = stage;
    if (frame !== undefined) {
      this.currentFrame = frame;
    }
  }

  updateDimensions(dims: {
    width: number;
    height: number;
    isDimensionsDetected?: boolean;
  }): void {
    this.options = {
      ...this.options,
      width: dims.width,
      height: dims.height,
      ...(dims.isDimensionsDetected !== undefined
        ? { isDimensionsDetected: dims.isDimensionsDetected }
        : {}),
    };
  }

  start(): void | Promise<unknown> {
    return this.trackFn('conversion-start', {
      format: this.options.format,
      inputFormat: this.options.inputFormat,
      isTransparent: this.options.isTransparent,
      captureMethod: this.options.captureMethod,
      fps: this.options.fps,
      videoDurationSec: this.options.videoDurationSec,
      ...optionalDimensionFields(this.options),
      ...(this.options.isDimensionsDetected !== undefined
        ? { isDimensionsDetected: this.options.isDimensionsDetected }
        : {}),
    });
  }

  success(totalFrames: number): void | Promise<unknown> {
    const processDurationSec = calculateElapsedSec(this.startTimeMs);
    return this.trackFn('conversion-success', {
      format: this.options.format,
      inputFormat: this.options.inputFormat,
      isTransparent: this.options.isTransparent,
      captureMethod: this.options.captureMethod,
      fps: this.options.fps,
      videoDurationSec: this.options.videoDurationSec,
      totalFrames,
      processDurationSec,
      ...optionalDimensionFields(this.options),
    });
  }

  failed(
    error: Error | string,
    override?: { stage?: ConversionFailureStage; frame?: number }
  ): void | Promise<unknown> {
    const processDurationSec = calculateElapsedSec(this.startTimeMs);
    const rawError = typeof error === 'string' ? error : error.message;
    const errorMessage = sanitizeErrorForTelemetry(rawError);
    const errorStage = override?.stage ?? this.currentStage;
    const failedFrame = override?.frame ?? this.currentFrame;

    return this.trackFn('conversion-failed', {
      error: errorMessage,
      format: this.options.format,
      inputFormat: this.options.inputFormat,
      isTransparent: this.options.isTransparent,
      captureMethod: this.options.captureMethod,
      processDurationSec,
      ...(errorStage !== 'unknown' ? { errorStage } : {}),
      ...(failedFrame !== undefined ? { failedFrame } : {}),
      ...(this.options.fps !== undefined ? { fps: this.options.fps } : {}),
      ...(this.options.videoDurationSec !== undefined
        ? { videoDurationSec: this.options.videoDurationSec }
        : {}),
      ...optionalDimensionFields(this.options),
      ...(this.options.isDimensionsDetected !== undefined
        ? { isDimensionsDetected: this.options.isDimensionsDetected }
        : {}),
    });
  }

  cancel(): void | Promise<unknown> {
    const processDurationSec = calculateElapsedSec(this.startTimeMs);
    return this.trackFn('conversion-cancel', {
      format: this.options.format,
      inputFormat: this.options.inputFormat,
      isTransparent: this.options.isTransparent,
      captureMethod: this.options.captureMethod,
      processDurationSec,
      ...optionalDimensionFields(this.options),
    });
  }
}
