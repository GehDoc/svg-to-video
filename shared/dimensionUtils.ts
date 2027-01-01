export type ResolutionPreset = 'original' | '720p' | '1080p';

export interface Dimensions {
  width: number;
  height: number;
}

export const DEFAULT_FALLBACK_PRESET: ResolutionPreset = '720p';

export const DEFAULT_FALLBACK_DIMENSIONS: Readonly<Dimensions> = Object.freeze({
  width: 1280,
  height: 720,
});

export const MAX_CANVAS_DIMENSION = 7680;
export const MAX_CANVAS_PIXELS = 7680 * 4320;
export const MIN_FRAME_DIMENSION = 1;
export const MIN_VIDEO_DIMENSION = 2;
export const MAX_FPS = 240;
export const MAX_DURATION_SECONDS = 3600;
export const MAX_TOTAL_FRAMES = 216_000;

export function isValidCanvasDimensions(
  width: number,
  height: number,
  minDimension: number = MIN_FRAME_DIMENSION,
  maxDimension: number = MAX_CANVAS_DIMENSION,
  maxPixels: number = MAX_CANVAS_PIXELS
): boolean {
  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width >= minDimension &&
    height >= minDimension &&
    width <= maxDimension &&
    height <= maxDimension &&
    width * height <= maxPixels
  );
}

/**
 * Validates canvas/frame dimensions against min and max bounds.
 * Distinguishes zero/invalid dimensions from oversized dimensions.
 */
export function assertCanvasDimensions(
  width: number,
  height: number,
  label: string,
  options?: {
    minDimension?: number;
    maxDimension?: number;
    maxPixels?: number;
    requireInteger?: boolean;
  }
): Dimensions {
  const minDimension = options?.minDimension ?? MIN_FRAME_DIMENSION;
  const maxDimension = options?.maxDimension ?? MAX_CANVAS_DIMENSION;
  const maxPixels = options?.maxPixels ?? MAX_CANVAS_PIXELS;

  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error(
      `${label} dimensions ${width}x${height} are non-finite and invalid.`
    );
  }

  if (
    options?.requireInteger &&
    (!Number.isInteger(width) || !Number.isInteger(height))
  ) {
    throw new Error(
      `${label} dimensions ${width}x${height} must be integer pixel values.`
    );
  }

  if (width < minDimension || height < minDimension) {
    throw new Error(
      `${label} dimensions ${width}x${height} are below minimum (${minDimension}x${minDimension}) and exceed safe browser canvas limits.`
    );
  }

  if (
    width > maxDimension ||
    height > maxDimension ||
    width * height > maxPixels
  ) {
    throw new Error(
      `${label} dimensions ${width}x${height} exceed safe browser canvas limits.`
    );
  }

  return { width, height };
}

/**
 * Normalizes a numeric dimension to a positive even integer >= minDimension.
 */
export function evenDimensionFloor(
  value: number,
  minDimension: number = MIN_VIDEO_DIMENSION
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(minDimension, Math.floor(value / 2) * 2);
}

function computeScaledPresetDimensions(
  origWidth: number,
  origHeight: number,
  preset: ResolutionPreset,
  scale: number
): Dimensions | null {
  if (
    !Number.isFinite(origWidth) ||
    !Number.isFinite(origHeight) ||
    origWidth <= 0 ||
    origHeight <= 0
  ) {
    return null;
  }

  let width: number;
  let height: number;

  if (preset === '720p') {
    width = (origWidth * 720) / origHeight;
    height = 720;
  } else if (preset === '1080p') {
    width = (origWidth * 1080) / origHeight;
    height = 1080;
  } else {
    if (!Number.isFinite(scale) || scale <= 0) {
      return null;
    }
    width = origWidth * scale;
    height = origHeight * scale;
  }

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  return { width, height };
}

/**
 * Resolves Web Studio output video dimensions (aspect-ratio-preserving height fit
 * for 720p/1080p, or scaled original), floored to even integers >= 2 for valid
 * positive inputs. Returns 0x0 when input dimensions are non-positive/non-finite
 * so uninitialized or broken probes never silently encode a blank video.
 */
export function resolveWebOutputDimensions(
  origWidth: number,
  origHeight: number,
  settings: { preset: ResolutionPreset; scale: number }
): Dimensions {
  const scaled = computeScaledPresetDimensions(
    origWidth,
    origHeight,
    settings.preset,
    settings.scale
  );
  if (!scaled) {
    return { width: 0, height: 0 };
  }

  return {
    width: evenDimensionFloor(scaled.width, MIN_VIDEO_DIMENSION),
    height: evenDimensionFloor(scaled.height, MIN_VIDEO_DIMENSION),
  };
}

/**
 * Returns true if the FFmpeg pixel format used by the CLI generator requires
 * even width and height (e.g. yuv420p / yuva420p).
 */
export function formatRequiresEvenDimensions(
  formatId: string,
  transparent: boolean = false
): boolean {
  const normalized = formatId.toLowerCase().trim();
  if (
    normalized === 'mp4' ||
    normalized === 'webm' ||
    normalized === 'webp' ||
    normalized === 'mkv'
  ) {
    return true;
  }
  if (normalized === 'mov') {
    return !transparent;
  }
  return false;
}

/**
 * Resolves CLI viewport dimensions using the shared aspect-ratio-preserving height fit
 * for 720p/1080p and scaled original (matching Web Studio), explicit WxH custom
 * resolutions, and optional even-dimension enforcement for yuv420p codecs.
 */
export function resolveCliOutputDimensions(params: {
  resolutionPreset: string;
  origWidth: number;
  origHeight: number;
  scaleFactor: number;
  requireEven?: boolean;
}): Dimensions & { adjustedForCodec: boolean } {
  const { resolutionPreset, origWidth, origHeight, scaleFactor, requireEven } =
    params;
  let rawWidth: number;
  let rawHeight: number;

  if (/^\d+x\d+$/i.test(resolutionPreset)) {
    const [wStr, hStr] = resolutionPreset.toLowerCase().split('x');
    rawWidth = parseInt(wStr, 10);
    rawHeight = parseInt(hStr, 10);
  } else if (
    resolutionPreset === '1080p' ||
    resolutionPreset === '720p' ||
    resolutionPreset === 'original'
  ) {
    const scaled = computeScaledPresetDimensions(
      origWidth,
      origHeight,
      resolutionPreset,
      scaleFactor
    );
    if (!scaled) {
      return { width: 0, height: 0, adjustedForCodec: false };
    }
    rawWidth = scaled.width;
    rawHeight = scaled.height;
  } else {
    throw new Error(
      `Invalid resolution preset: ${resolutionPreset}. Expected '1080p', '720p', 'original', or custom dimensions (e.g. 1080x1080).`
    );
  }

  const roundedWidth =
    rawWidth > 0 ? Math.max(MIN_FRAME_DIMENSION, Math.round(rawWidth)) : 0;
  const roundedHeight =
    rawHeight > 0 ? Math.max(MIN_FRAME_DIMENSION, Math.round(rawHeight)) : 0;

  if (requireEven && rawWidth > 0 && rawHeight > 0) {
    const evenW = evenDimensionFloor(rawWidth, MIN_VIDEO_DIMENSION);
    const evenH = evenDimensionFloor(rawHeight, MIN_VIDEO_DIMENSION);
    const adjustedForCodec = evenW !== roundedWidth || evenH !== roundedHeight;
    return { width: evenW, height: evenH, adjustedForCodec };
  }

  return {
    width: roundedWidth,
    height: roundedHeight,
    adjustedForCodec: false,
  };
}

/**
 * Computes the timestamp in milliseconds for a 1-based frame index at the given FPS.
 */
export function getFrameTimeMs(frameIndex: number, fps: number): number {
  if (!Number.isFinite(frameIndex) || !Number.isFinite(fps) || fps <= 0) {
    return 0;
  }
  return (Math.max(0, frameIndex - 1) / fps) * 1000;
}

/**
 * Computes the timestamp in milliseconds of the final animation pose
 * (shared between Web Studio hold-frame seeking and CLI tpad frame cloning).
 */
export function getFinalPoseTimeMs(
  totalAnimationFrames: number,
  fps: number
): number {
  if (!Number.isFinite(totalAnimationFrames) || totalAnimationFrames <= 0) {
    return 0;
  }
  return getFrameTimeMs(totalAnimationFrames, fps);
}

/**
 * Generates a zero-padded PNG filename for a 1-based frame index.
 */
export function getFrameFilename(frame: number, padWidth: number): string {
  const prefix = String(frame).padStart(padWidth, '0');
  return `${prefix}.png`;
}
