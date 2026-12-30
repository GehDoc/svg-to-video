export interface RenderWarningItem {
  id: string;
  message: string;
}

export interface EvaluateRenderWarningsParams {
  sourceWarnings: readonly string[];
  width: number;
  height: number;
  duration: number;
  hold: number;
  fps: number;
}

export const LONG_DURATION_THRESHOLD_SECONDS = 300;
export const HIGH_RESOLUTION_PIXEL_THRESHOLD = 1920 * 1080;
export const HD_PIXEL_THRESHOLD = 1280 * 720;
export const HIGH_RES_FRAME_THRESHOLD = 120;
export const HEAVY_FRAME_THRESHOLD = 1800;
export const HIGH_FPS_THRESHOLD = 30;
export const HEAVY_PIXEL_FRAME_THRESHOLD =
  HD_PIXEL_THRESHOLD * HEAVY_FRAME_THRESHOLD;

function formatDurationSeconds(seconds: number): string {
  return Number.isInteger(seconds)
    ? String(seconds)
    : String(Number(seconds.toFixed(1)));
}

function formatSuggestionList(suggestions: readonly string[]): string {
  if (suggestions.length <= 1) return suggestions[0] ?? '';
  if (suggestions.length === 2) return `${suggestions[0]} or ${suggestions[1]}`;
  return `${suggestions.slice(0, -1).join(', ')}, or ${suggestions[suggestions.length - 1]}`;
}

/**
 * Evaluates non-blocking render warnings from source validation notices and
 * active Web Studio export settings (duration, resolution, FPS, and frame count).
 * Always returns a fresh array (`[]` when none apply).
 */
export function evaluateRenderWarnings({
  sourceWarnings,
  width,
  height,
  duration,
  hold,
  fps,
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

  const isLongDuration = totalDuration > LONG_DURATION_THRESHOLD_SECONDS;
  if (isLongDuration) {
    items.push({
      id: 'long-duration',
      message: `Total timeline (${formatDurationSeconds(totalDuration)}s) exceeds 5 minutes (${LONG_DURATION_THRESHOLD_SECONDS}s). Browser export may take significant time; consider shortening the timeline or using the CLI/Docker.`,
    });
  }

  const isHighResolution = pixels > HIGH_RESOLUTION_PIXEL_THRESHOLD;
  if (isHighResolution && totalFrames >= HIGH_RES_FRAME_THRESHOLD) {
    items.push({
      id: 'heavy-workload',
      message: `Heavy browser workload (${safeWidth}x${safeHeight}, ${totalFrames} frames). Consider switching Resolution to 1080p or 720p, or using the CLI/Docker.`,
    });
    return items;
  }

  const canLowerResolution = pixels > HD_PIXEL_THRESHOLD;
  const canLowerFps = safeFps > HIGH_FPS_THRESHOLD;
  const isStandardResHeavyWorkload =
    !isLongDuration &&
    !isHighResolution &&
    pixels > 0 &&
    ((totalFrames >= HEAVY_FRAME_THRESHOLD &&
      (canLowerFps || canLowerResolution)) ||
      pixels * totalFrames >= HEAVY_PIXEL_FRAME_THRESHOLD);

  if (isStandardResHeavyWorkload) {
    const suggestions: string[] = [];
    if (canLowerFps) suggestions.push('lowering FPS');
    if (canLowerResolution) suggestions.push('switching Resolution to 720p');
    suggestions.push('using the CLI/Docker');

    items.push({
      id: 'heavy-workload',
      message: `Heavy browser workload (${safeWidth}x${safeHeight}, ${totalFrames} frames). Browser export may be slow; consider ${formatSuggestionList(suggestions)}.`,
    });
  }

  return items;
}
