import { useEffect, useRef } from 'react';
import { resolveLottieJsonData } from '@shared/inputFormats';
import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import type { SamplePreviewProps } from './types';

export const LottieSamplePreview = ({
  data,
  formatId = 'lottie-json',
  isPlaying,
}: SamplePreviewProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const isPlayingRef = useRef(isPlaying);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    const anim = animRef.current;
    if (!anim) return;

    try {
      if (isPlaying) {
        anim.play();
      } else {
        anim.pause();
      }
    } catch {
      /* ignore preview playback errors */
    }
  }, [isPlaying]);

  useEffect(() => {
    if (!canvasRef.current) return;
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
        const rawJson = resolveLottieJsonData({ formatId, data });
        const { default: lottie } =
          await import('lottie-web/build/player/lottie_light_canvas');
        if (cancelled) return;

        const animationData = JSON.parse(rawJson) as {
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
        animRef.current = anim;
        if (isPlayingRef.current) {
          anim.play();
        }
      } catch {
        /* ignore preview errors in restricted environments */
      }
    })();

    return () => {
      cancelled = true;
      if (animRef.current) {
        try {
          animRef.current.destroy();
        } catch {
          /* ignored */
        }
        animRef.current = null;
      } else if (anim) {
        try {
          anim.destroy();
        } catch {
          /* ignored */
        }
      }
    };
  }, [data, formatId]);

  return (
    <div
      className="sample-preview"
      data-playing={isPlaying ? 'true' : 'false'}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
};
