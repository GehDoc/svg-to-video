import type { CaptureMethod } from '../hooks/useRenderer';

export interface RenderWarningItem {
  id: string;
  message: string;
}

export interface EvaluateRenderWarningsParams {
  sourceWarnings: readonly string[];
  inputFormat: string;
  width: number;
  height: number;
  duration: number;
  hold: number;
  fps: number;
  captureMethod: CaptureMethod;
}

export const LONG_DURATION_THRESHOLD_SECONDS = 300;
export const HIGH_RESOLUTION_PIXEL_THRESHOLD = 1920 * 1080;
export const HIGH_RES_FRAME_THRESHOLD = 120;
export const HEAVY_FRAME_THRESHOLD = 1800;
export const HEAVY_SVG_HIGH_FIDELITY_FRAME_THRESHOLD = 600;
export const HIGH_RES_SVG_HIGH_FIDELITY_FRAME_THRESHOLD = 60;

function formatDurationSeconds(seconds: number): string {
  return Number.isInteger(seconds)
    ? String(seconds)
    : String(Number(seconds.toFixed(1)));
}

/**
 * Evaluates non-blocking render warnings from source validation notices and
 * active Web Studio export settings (duration, resolution, frame count, and
 * SVG capture method). Always returns a fresh array (`[]` when none apply).
 */
export function evaluateRenderWarnings({
  sourceWarnings,
  inputFormat,
  width,
  height,
  duration,
  hold,
  fps,
  captureMethod,
}: EvaluateRenderWarningsParams): readonly RenderWarningItem[] {
  const items: RenderWarningItem[] = [];
  const seenMessages = new Set<string>();

  for (const rawWarning of sourceWarnings) {
    const trimmed = rawWarning.trim();
    if (!trimmed || seenMessages.has(trimmed)) continue;
    seenMessages.add(trimmed);
    items.push({
      id: `source-${items.length}`,
      message: trimmed,
    });
  }

  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;
  const pixels = safeWidth * safeHeight;

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeHold = Number.isFinite(hold) && hold > 0 ? hold : 0;
  const totalDuration = safeDuration + safeHold;

  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 0;
  const totalFrames =
    Math.ceil(safeDuration * safeFps) + Math.ceil(safeHold * safeFps);

  if (totalDuration > LONG_DURATION_THRESHOLD_SECONDS) {
    items.push({
      id: 'long-duration',
      message: `Total timeline (${formatDurationSeconds(totalDuration)}s) exceeds 5 minutes (${LONG_DURATION_THRESHOLD_SECONDS}s). Browser export may take significant time; consider shortening the timeline or using the CLI/Docker.`,
    });
  }

  const isHighResolution = pixels > HIGH_RESOLUTION_PIXEL_THRESHOLD;
  const isHeavyWorkload =
    pixels > 0 &&
    ((isHighResolution && totalFrames >= HIGH_RES_FRAME_THRESHOLD) ||
      totalFrames >= HEAVY_FRAME_THRESHOLD);

  if (isHeavyWorkload) {
    items.push({
      id: 'heavy-workload',
      message: isHighResolution
        ? `Heavy browser workload (${safeWidth}x${safeHeight}, ${totalFrames} frames). Consider switching Resolution to 1080p or 720p, or using the CLI/Docker.`
        : `Heavy browser workload (${safeWidth}x${safeHeight}, ${totalFrames} frames). Browser export may be slow; consider lowering FPS or Resolution (1080p/720p), or using the CLI/Docker.`,
    });
  }

  if (
    inputFormat === 'svg' &&
    captureMethod === 'high-fidelity' &&
    pixels > 0 &&
    (totalFrames > HEAVY_SVG_HIGH_FIDELITY_FRAME_THRESHOLD ||
      (isHighResolution &&
        totalFrames >= HIGH_RES_SVG_HIGH_FIDELITY_FRAME_THRESHOLD))
  ) {
    items.push({
      id: 'svg-high-fidelity',
      message: `High Fidelity (Slow) SVG capture across ${totalFrames} frames is CPU-intensive. Switch Capture Method to Optimal (Fast) or use the CLI/Docker.`,
    });
  }

  return items;
}
