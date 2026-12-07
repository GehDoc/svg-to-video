import { useEffect, useMemo, useRef, memo } from 'react';
import type { MonitorViewportProps } from '../../inputs/types';
import { useViewportPreview } from '../../hooks/useViewportPreview';
import { LottieEngine } from './LottieEngine';

const LottieRenderer = memo(
  ({ inputSource, width, height, isRendering, ref }: MonitorViewportProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const engine = useMemo(() => new LottieEngine(), []);

    useEffect(() => {
      engine.attachCanvas(canvasRef.current);
      return () => {
        engine.attachCanvas(null);
      };
    }, [engine]);

    useViewportPreview(ref, engine, {
      formatId: 'lottie-json',
      inputSource,
      width,
      height,
      isRendering,
    });

    return (
      <canvas
        ref={canvasRef}
        aria-label="Lottie animation preview"
        className="monitor-surface monitor-canvas"
      />
    );
  }
);

LottieRenderer.displayName = 'LottieRenderer';

export default LottieRenderer;
