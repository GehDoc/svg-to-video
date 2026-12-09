import { useEffect, useRef } from 'react';
import {
  inputFormatRegistry,
  resolveLottieJsonData,
} from '@shared/inputFormats';
import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import type { SamplePreviewProps } from './types';

const MAX_PREVIEW_CANVAS_DIM = 4096;

export const LottieSamplePreview = ({
  data,
  formatId = 'lottie-json',
  isPlaying,
  isTransparent = false,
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
        if (formatId === 'lottie-json') {
          const validation = inputFormatRegistry
            .get('lottie-json')
            ?.validate(rawJson);
          if (validation && !validation.valid) {
            return;
          }
        }
        const { default: lottie } =
          await import('lottie-web/build/player/lottie_light_canvas');
        if (cancelled) return;

        const animationData = JSON.parse(rawJson) as {
          w?: number;
          h?: number;
        };
        canvas.width =
          typeof animationData.w === 'number' &&
          Number.isFinite(animationData.w) &&
          animationData.w > 0
            ? Math.min(
                MAX_PREVIEW_CANVAS_DIM,
                Math.max(1, Math.round(animationData.w))
              )
            : 200;
        canvas.height =
          typeof animationData.h === 'number' &&
          Number.isFinite(animationData.h) &&
          animationData.h > 0
            ? Math.min(
                MAX_PREVIEW_CANVAS_DIM,
                Math.max(1, Math.round(animationData.h))
              )
            : 200;

        const previewConfig: Parameters<
          typeof lottie.loadAnimation<'canvas'>
        >[0] & { autoloadSegments?: boolean } = {
          container: undefined as unknown as Element,
          renderer: 'canvas',
          loop: true,
          autoplay: false,
          autoloadSegments: false,
          animationData,
          rendererSettings: {
            context: ctx,
            clearCanvas: true,
            preserveAspectRatio: 'xMidYMid meet',
            dpr: 1,
          },
        };
        anim = lottie.loadAnimation<'canvas'>(previewConfig);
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
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [data, formatId]);

  return (
    <div
      className={`sample-preview${isTransparent ? ' sample-preview--transparent' : ''}`}
      data-playing={isPlaying ? 'true' : 'false'}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
};
