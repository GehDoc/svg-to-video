import { useEffect, useRef } from 'react';
import type { SamplePreviewProps } from './types';

/**
 * Thumbnail preview for trusted, bundled static SVG samples (`SAMPLES`).
 * Do not pass untrusted user-supplied SVG markup here; untrusted SVGs must
 * render through `SvgRenderer`'s sandboxed `<iframe sandbox="allow-scripts">`.
 */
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
      className="sample-preview-svg"
      dangerouslySetInnerHTML={{ __html: svgHtml }}
    />
  );
};
