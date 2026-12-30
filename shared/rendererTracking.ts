import type {
  AnalyticsEventMap,
  CaptureMethodType,
  ConversionFailureStage,
  ConversionResolvedDimensions,
  EncodingMode,
  FrameLoopFailureStage,
  PostValidationFailureStage,
  PreValidationFailureStage,
} from './analytics-schema.js';

export interface ConversionTrackerOptions {
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  fps: number;
  videoDurationSec: number;
  resolutionPreset: string;
  scale: number;
  quality?: string;
  encodingMode?: EncodingMode;
  dimensions?: ConversionResolvedDimensions;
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
const MAX_TELEMETRY_ERROR_NAME_CHARS = 64;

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

function isFrameLoopStage(
  stage: ConversionFailureStage
): stage is FrameLoopFailureStage {
  return (
    stage === 'seek' ||
    stage === 'capture' ||
    stage === 'encode' ||
    stage === 'ffmpeg'
  );
}

/**
 * Shared ConversionTracker class that manages timing state and telemetry dispatch
 * for video/image rendering across Web Studio, CLI, and MCP interfaces.
 */
export class ConversionTracker {
  private startTimeMs: number;
  private currentStage: ConversionFailureStage = 'unknown';
  private currentFrame?: number;
  private dimensions?: ConversionResolvedDimensions;
  private encodingMode?: EncodingMode;

  constructor(
    private readonly options: ConversionTrackerOptions,
    private readonly trackFn: TrackFn
  ) {
    this.startTimeMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.dimensions = options.dimensions;
    this.encodingMode = options.encodingMode;
  }

  private getBasePayload() {
    return {
      format: this.options.format,
      inputFormat: this.options.inputFormat,
      isTransparent: this.options.isTransparent,
      captureMethod: this.options.captureMethod,
      fps: this.options.fps,
      videoDurationSec: this.options.videoDurationSec,
      resolutionPreset: this.options.resolutionPreset,
      scale: this.options.scale,
      ...(this.options.quality !== undefined
        ? { quality: this.options.quality }
        : {}),
      ...(this.encodingMode !== undefined
        ? { encodingMode: this.encodingMode }
        : {}),
    };
  }

  setEncodingMode(mode: EncodingMode): void {
    this.encodingMode = mode;
  }

  getStageInfo(): Readonly<{
    stage: ConversionFailureStage;
    frame?: number;
  }> {
    return {
      stage: this.currentStage,
      frame: this.currentFrame,
    };
  }

  setStage(stage: PostValidationFailureStage): void;
  setStage(stage: FrameLoopFailureStage, frame: number): void;
  setStage(stage: ConversionFailureStage, frame?: number): void {
    this.currentStage = stage;
    this.currentFrame = isFrameLoopStage(stage) ? frame : undefined;
  }

  updateDimensions(dims: ConversionResolvedDimensions): void {
    this.dimensions = { ...dims };
  }

  private requireDimensions(): ConversionResolvedDimensions {
    if (!this.dimensions) {
      throw new Error(
        'ConversionTracker requires resolved dimensions via updateDimensions() before start() or success().'
      );
    }
    return this.dimensions;
  }

  start(): void | Promise<unknown> {
    const dims = this.requireDimensions();
    return this.trackFn('conversion-start', {
      ...this.getBasePayload(),
      width: dims.width,
      height: dims.height,
      isDimensionsDetected: dims.isDimensionsDetected,
    });
  }

  success(totalFrames: number): void | Promise<unknown> {
    const dims = this.requireDimensions();
    const processDurationSec = calculateElapsedSec(this.startTimeMs);
    return this.trackFn('conversion-success', {
      ...this.getBasePayload(),
      width: dims.width,
      height: dims.height,
      isDimensionsDetected: dims.isDimensionsDetected,
      totalFrames,
      processDurationSec,
    });
  }

  failed(
    error: Error | string,
    override?:
      | { stage: PostValidationFailureStage }
      | { stage: FrameLoopFailureStage; frame: number }
  ): void | Promise<unknown> {
    const processDurationSec = calculateElapsedSec(this.startTimeMs);
    const rawError = typeof error === 'string' ? error : error.message;
    const errorMessage = sanitizeErrorForTelemetry(rawError);
    const rawErrorName =
      typeof error !== 'string' && error.name && error.name !== 'Error'
        ? error.name
        : undefined;
    const sanitizedErrorName = rawErrorName
      ? sanitizeErrorForTelemetry(rawErrorName).slice(
          0,
          MAX_TELEMETRY_ERROR_NAME_CHARS
        )
      : undefined;
    const errorNameField =
      sanitizedErrorName && sanitizedErrorName.length > 0
        ? { errorName: sanitizedErrorName }
        : {};
    const errorStage = override?.stage ?? this.currentStage;
    const failedFrame =
      override && 'frame' in override ? override.frame : this.currentFrame;

    if (!this.dimensions) {
      const preStage: PreValidationFailureStage =
        errorStage === 'validation' ? 'validation' : 'unknown';
      return this.trackFn('conversion-failed', {
        ...this.getBasePayload(),
        error: errorMessage,
        ...errorNameField,
        processDurationSec,
        errorStage: preStage,
      });
    }

    if (isFrameLoopStage(errorStage) && failedFrame !== undefined) {
      return this.trackFn('conversion-failed', {
        ...this.getBasePayload(),
        width: this.dimensions.width,
        height: this.dimensions.height,
        isDimensionsDetected: this.dimensions.isDimensionsDetected,
        error: errorMessage,
        ...errorNameField,
        processDurationSec,
        errorStage,
        failedFrame,
      });
    }

    const postStage: PostValidationFailureStage = isFrameLoopStage(errorStage)
      ? 'unknown'
      : errorStage;
    return this.trackFn('conversion-failed', {
      ...this.getBasePayload(),
      width: this.dimensions.width,
      height: this.dimensions.height,
      isDimensionsDetected: this.dimensions.isDimensionsDetected,
      error: errorMessage,
      ...errorNameField,
      processDurationSec,
      errorStage: postStage,
    });
  }

  cancel(): void | Promise<unknown> {
    const processDurationSec = calculateElapsedSec(this.startTimeMs);
    if (this.dimensions) {
      return this.trackFn('conversion-cancel', {
        ...this.getBasePayload(),
        width: this.dimensions.width,
        height: this.dimensions.height,
        isDimensionsDetected: this.dimensions.isDimensionsDetected,
        processDurationSec,
      });
    }
    return this.trackFn('conversion-cancel', {
      ...this.getBasePayload(),
      processDurationSec,
    });
  }
}
