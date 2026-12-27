import { useEffect, useRef } from 'react';
import {
  initLottieCanvasPlayer,
  inputFormatRegistry,
  parseAndPrepareLottieAnimationData,
  type LottieCanvasPlayerApi,
} from '@shared/inputFormats';
import { getMaxInputBytesForProvider } from '../utils/inputFiles';
import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import type { SamplePreviewProps } from './types';

const MAX_PREVIEW_CANVAS_DIM = 4096;

export const LottieSamplePreview = ({
  data,
  formatId,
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

    let cancelled = false;
    let anim: AnimationItem | null = null;

    void (async () => {
      try {
        const lottieProvider =
          formatId === 'lottie-json'
            ? inputFormatRegistry.get('lottie-json')
            : undefined;
        const animationData = parseAndPrepareLottieAnimationData(
          { formatId, data },
          {
            maxPayloadBytes: lottieProvider
              ? getMaxInputBytesForProvider(lottieProvider)
              : undefined,
          }
        );
        const { default: lottie } =
          await import('lottie-web/build/player/lottie_light_canvas');
        if (cancelled) return;
        const targetW =
          typeof animationData.w === 'number' &&
          Number.isFinite(animationData.w) &&
          animationData.w >= 1
            ? Math.min(MAX_PREVIEW_CANVAS_DIM, Math.round(animationData.w))
            : 200;
        const targetH =
          typeof animationData.h === 'number' &&
          Number.isFinite(animationData.h) &&
          animationData.h >= 1
            ? Math.min(MAX_PREVIEW_CANVAS_DIM, Math.round(animationData.h))
            : 200;

        const { anim: initializedAnim } = initLottieCanvasPlayer(
          lottie as unknown as LottieCanvasPlayerApi,
          canvas,
          animationData,
          {
            width: targetW,
            height: targetH,
            loop: true,
            contextLabel: 'LottieSamplePreview',
          }
        );
        anim = initializedAnim as unknown as AnimationItem;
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

  return <canvas ref={canvasRef} />;
};
