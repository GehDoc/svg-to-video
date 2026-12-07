import { useEffect, useMemo, useRef, memo } from 'react';
import type { MonitorViewportProps } from '../../inputs/types';
import { useViewportPreview } from '../../hooks/useViewportPreview';
import { SvgEngine } from './SvgEngine';

export type RendererHandle =
  import('../../types/renderer').AnimationRendererHandle;

const SvgRenderer = memo(
  ({ inputSource, width, height, isRendering, ref }: MonitorViewportProps) => {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const engine = useMemo(() => new SvgEngine(), []);

    useEffect(() => {
      const iframe = iframeRef.current;
      if (!iframe) return;
      return engine.mountIframe(iframe);
    }, [engine]);

    useViewportPreview(ref, engine, {
      formatId: 'svg',
      inputSource,
      width,
      height,
      isRendering,
    });

    return (
      <iframe
        ref={iframeRef}
        title="svg-renderer"
        sandbox="allow-scripts"
        className="monitor-surface monitor-iframe"
      />
    );
  }
);

SvgRenderer.displayName = 'SvgRenderer';

export default SvgRenderer;
