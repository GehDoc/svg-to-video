import { useRef, useEffect } from 'react';
import { FaPlay } from 'react-icons/fa';
import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import type { SamplePreset } from '../utils/samples';
import { Button } from './Button/Button';

export interface SampleCardProps {
  sample: SamplePreset;
  onSelectSample?: (sample: SamplePreset) => void;
}

export const SampleCard = ({ sample, onSelectSample }: SampleCardProps) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lottieAnimRef = useRef<AnimationItem | null>(null);
  const isActiveRef = useRef(false);

  const svgHtml =
    sample.formatId === 'svg' && typeof sample.data === 'string'
      ? sample.data
      : null;
  const lottieJson =
    sample.formatId === 'lottie-json' && typeof sample.data === 'string'
      ? sample.data
      : null;

  useEffect(() => {
    const svg = previewRef.current?.querySelector('svg');
    if (svg && typeof svg.pauseAnimations === 'function') {
      try {
        svg.pauseAnimations();
      } catch {
        /* ignored */
      }
    }
  }, [svgHtml]);

  useEffect(() => {
    if (!lottieJson || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = (() => {
      try {
        return canvas.getContext('2d', { alpha: true });
      } catch {
        return null;
      }
    })();
    if (!ctx) return;

    let cancelled = false;
    let anim: AnimationItem | null = null;
    void (async () => {
      try {
        const { default: lottie } =
          await import('lottie-web/build/player/lottie_light_canvas');
        if (cancelled) return;

        const animationData = JSON.parse(lottieJson) as {
          w?: number;
          h?: number;
        };
        canvas.width =
          typeof animationData.w === 'number' && animationData.w > 0
            ? animationData.w
            : 200;
        canvas.height =
          typeof animationData.h === 'number' && animationData.h > 0
            ? animationData.h
            : 200;

        anim = lottie.loadAnimation<'canvas'>({
          container: undefined as unknown as Element,
          renderer: 'canvas',
          loop: true,
          autoplay: false,
          animationData,
          rendererSettings: {
            context: ctx,
            clearCanvas: true,
            preserveAspectRatio: 'xMidYMid meet',
            dpr: 1,
          },
        });
        anim.goToAndStop(0, true);
        lottieAnimRef.current = anim;
        if (isActiveRef.current) {
          anim.play();
        }
      } catch {
        /* ignore preview errors in restricted environments */
      }
    })();

    return () => {
      cancelled = true;
      if (lottieAnimRef.current) {
        try {
          lottieAnimRef.current.destroy();
        } catch {
          /* ignored */
        }
        lottieAnimRef.current = null;
      } else if (anim) {
        try {
          anim.destroy();
        } catch {
          /* ignored */
        }
      }
    };
  }, [lottieJson]);

  const handleStart = () => {
    isActiveRef.current = true;
    const svg = previewRef.current?.querySelector('svg');
    if (svg && typeof svg.unpauseAnimations === 'function') {
      try {
        svg.unpauseAnimations();
      } catch {
        /* ignored */
      }
    }
    if (lottieAnimRef.current) {
      try {
        lottieAnimRef.current.play();
      } catch {
        /* ignored */
      }
    }
  };

  const handleStop = () => {
    isActiveRef.current = false;
    const svg = previewRef.current?.querySelector('svg');
    if (svg && typeof svg.pauseAnimations === 'function') {
      try {
        svg.pauseAnimations();
      } catch {
        /* ignored */
      }
    }
    if (lottieAnimRef.current) {
      try {
        lottieAnimRef.current.pause();
      } catch {
        /* ignored */
      }
    }
  };

  const inputBadgeLabel =
    sample.formatId === 'lottie-json'
      ? 'LOTTIE'
      : sample.formatId.toUpperCase();

  return (
    <div
      className="sample-card"
      onMouseEnter={handleStart}
      onMouseLeave={handleStop}
      onFocus={handleStart}
      onBlur={handleStop}
    >
      {svgHtml ? (
        <div
          ref={previewRef}
          className="sample-preview"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
          aria-hidden="true"
        />
      ) : lottieJson ? (
        <div ref={previewRef} className="sample-preview" aria-hidden="true">
          <canvas ref={canvasRef} />
        </div>
      ) : (
        <div ref={previewRef} className="sample-preview" aria-hidden="true" />
      )}
      <div className="sample-info">
        <div className="sample-header">
          <h3 className="sample-name">{sample.name}</h3>
          <div className="sample-tags">
            <span className="sample-input-tag">{inputBadgeLabel}</span>
            <span className="sample-tag">{sample.format.toUpperCase()}</span>
          </div>
        </div>
        <p className="sample-desc">{sample.description}</p>
        <Button
          variant="outline"
          className="sample-btn"
          onClick={() => onSelectSample?.(sample)}
          aria-label={`Test ${sample.name} sample`}
        >
          <FaPlay size={10} className="btn-icon" /> Try This Sample
        </Button>
      </div>
    </div>
  );
};
