import { useEffect, useRef } from 'react';
import type { SamplePreviewProps } from './types';

export const SvgSamplePreview = ({ data, isPlaying }: SamplePreviewProps) => {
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
      className="sample-preview"
      data-playing={isPlaying ? 'true' : 'false'}
      dangerouslySetInnerHTML={{ __html: svgHtml }}
      aria-hidden="true"
    />
  );
};
