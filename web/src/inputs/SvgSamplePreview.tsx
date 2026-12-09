import { useEffect, useRef } from 'react';
import type { SamplePreviewProps } from './types';

/**
 * Preview renderer strictly for build-time-bundled static SVG `SAMPLES`.
 * Untrusted user SVGs are isolated inside `<iframe sandbox="allow-scripts">` via `SvgRenderer`.
 */
export const SvgSamplePreview = ({
  data,
  isPlaying,
  isTransparent = false,
}: SamplePreviewProps) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const svgHtml = typeof data === 'string' ? data : '';

  useEffect(() => {
    const svg = previewRef.current?.querySelector('svg');
    if (!svg) return;

    try {
      if (isPlaying) {
        svg.unpauseAnimations?.();
      } else {
        svg.pauseAnimations?.();
      }
    } catch {
      /* ignore preview pause/unpause errors in restricted environments */
    }
  }, [svgHtml, isPlaying]);

  return (
    <div
      ref={previewRef}
      className={`sample-preview${isTransparent ? ' sample-preview--transparent' : ''}`}
      data-playing={isPlaying ? 'true' : 'false'}
      dangerouslySetInnerHTML={{ __html: svgHtml }}
      aria-hidden="true"
    />
  );
};
