import { trackEvent } from '../analytics';
import { calculateAspectRatio } from '@shared/analyzeSvgAnimation.js';
import type { InputProbeResult } from '@shared/inputFormats';

export type IngestionMethod = 'file-picker' | 'drag-and-drop' | 'sample';

export type DimensionProbeInfo = Pick<
  InputProbeResult,
  'width' | 'height' | 'isDimensionsDetected'
> & {
  aspectRatio?: InputProbeResult['aspectRatio'];
};

/**
 * Dedicated tracking helper for animation file ingestion (`file-load`).
 */
export function trackFileLoad(
  method: IngestionMethod,
  dim: DimensionProbeInfo,
  detectedDuration?: number,
  inputFormat?: string
): void {
  const aspectRatio =
    dim.aspectRatio ??
    calculateAspectRatio(dim.width, dim.height, dim.isDimensionsDetected);

  const hasAnimation = detectedDuration !== undefined && detectedDuration > 0;

  trackEvent('file-load', {
    method,
    ...(inputFormat ? { inputFormat } : {}),
    aspectRatio,
    hasAnimation,
    detectedDuration: detectedDuration ?? 0,
    isDimensionsDetected: dim.isDimensionsDetected,
  });
}
