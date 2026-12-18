import { trackEvent } from '../analytics';
import { calculateAspectRatio } from '@shared/analyzeSvgAnimation.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from '@shared/dimensionUtils.js';
import type { InputProbeResult } from '@shared/inputFormats';

export type IngestionMethod = 'file-picker' | 'drag-and-drop' | 'sample';

export type DimensionProbeInfo = Pick<
  InputProbeResult,
  'width' | 'height' | 'isDimensionsDetected'
> & {
  aspectRatio?: InputProbeResult['aspectRatio'];
  probeError?: boolean;
};

/**
 * Dedicated tracking helper for animation file ingestion (`file-load`).
 */
export function trackFileLoad(
  method: IngestionMethod,
  dim: DimensionProbeInfo,
  detectedDuration: number | undefined,
  inputFormat: string
): void {
  const hasAnimation = detectedDuration !== undefined && detectedDuration > 0;
  const resolvedDuration = detectedDuration ?? 0;

  if (dim.probeError) {
    trackEvent('file-load', {
      method,
      inputFormat,
      aspectRatio: 'unknown',
      hasAnimation,
      detectedDuration: resolvedDuration,
      isDimensionsDetected: false,
      probeError: true,
    });
    return;
  }

  const aspectRatio =
    dim.aspectRatio ??
    calculateAspectRatio(dim.width, dim.height, dim.isDimensionsDetected);

  const width = dim.width > 0 ? dim.width : DEFAULT_FALLBACK_DIMENSIONS.width;
  const height =
    dim.height > 0 ? dim.height : DEFAULT_FALLBACK_DIMENSIONS.height;

  trackEvent('file-load', {
    method,
    inputFormat,
    aspectRatio,
    hasAnimation,
    detectedDuration: resolvedDuration,
    isDimensionsDetected: dim.isDimensionsDetected,
    width,
    height,
  });
}
