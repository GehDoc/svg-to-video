import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useEffect,
  useCallback,
  memo,
  type CSSProperties,
} from 'react';
import type { AnimationItem } from 'lottie-web/build/player/lottie_light_canvas';
import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../../types/renderer';
import '../SvgRenderer/SvgRenderer.scss';
import './LottieRenderer.scss';

interface LottieRendererProps {
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  backgroundColor?: string;
  isTransparent?: boolean;
  isRendering?: boolean;
}

interface ParsedLottieMeta {
  fr: number;
  ip: number;
  op: number;
}

const LottieRenderer = memo(
  forwardRef<AnimationRendererHandle, LottieRendererProps>(
    (
      {
        inputSource,
        width,
        height,
        backgroundColor,
        isTransparent,
        isRendering,
      },
      ref
    ) => {
      const canvasRef = useRef<HTMLCanvasElement>(null);
      const animRef = useRef<AnimationItem | null>(null);
      const animMetaRef = useRef<{ fr: number; totalFrames: number }>({
        fr: 30,
        totalFrames: 0,
      });
      const loadQueueRef = useRef<Promise<void>>(Promise.resolve());
      const mountedRef = useRef(true);
      const runtimeErrorRef = useRef<Error | null>(null);
      const [ready, setReady] = useState(false);
      const [dimensions, setDimensions] = useState({
        width: width || 0,
        height: height || 0,
      });

      const destroyAnimation = useCallback(() => {
        if (animRef.current) {
          try {
            animRef.current.destroy();
          } catch {
            /* ignored */
          }
          animRef.current = null;
        }
      }, []);

      const internalLoad = useCallback(
        (source: InputSource, targetWidth: number, targetHeight: number) => {
          if (
            source.formatId !== 'lottie-json' ||
            typeof source.data !== 'string'
          ) {
            return Promise.reject(
              new Error(
                'LottieRenderer only supports UTF-8 text Lottie JSON InputSource payloads.'
              )
            );
          }

          const rawJson = source.data;
          const runLoad = async () => {
            setReady(false);
            setDimensions({ width: targetWidth, height: targetHeight });
            destroyAnimation();

            const canvas = canvasRef.current;
            if (!canvas) {
              return;
            }

            canvas.width = targetWidth;
            canvas.height = targetHeight;
            const ctx = canvas.getContext('2d', { alpha: true });
            if (!ctx) {
              throw new Error(
                'Could not initialize 2D canvas context for LottieRenderer.'
              );
            }

            const { default: lottie } =
              await import('lottie-web/build/player/lottie_light_canvas');

            if (!mountedRef.current || canvasRef.current !== canvas) {
              return;
            }

            // Parse fresh object per load because lottie-web mutates animationData in place
            const animationData = JSON.parse(rawJson) as ParsedLottieMeta;
            const totalFrames = Math.max(
              0,
              animationData.op - animationData.ip
            );
            animMetaRef.current = {
              fr: animationData.fr,
              totalFrames,
            };

            const anim = lottie.loadAnimation<'canvas'>({
              container: undefined as unknown as Element,
              renderer: 'canvas',
              loop: false,
              autoplay: false,
              animationData,
              rendererSettings: {
                context: ctx,
                clearCanvas: true,
                preserveAspectRatio: 'xMidYMid meet',
                dpr: 1,
              },
            });

            animRef.current = anim;

            runtimeErrorRef.current = null;
            const handleAnimError = (eventData: unknown) => {
              const nativeError =
                eventData &&
                typeof eventData === 'object' &&
                'nativeError' in eventData
                  ? (eventData as { nativeError?: unknown }).nativeError
                  : eventData;
              const message =
                nativeError instanceof Error
                  ? nativeError.message
                  : typeof nativeError === 'string' && nativeError
                    ? nativeError
                    : 'Lottie animation failed to render.';
              const err = new Error(message);
              runtimeErrorRef.current = err;
              console.error('[LottieRenderer]', err);
            };
            anim.addEventListener?.('error', handleAnimError);
            anim.addEventListener?.('data_failed', handleAnimError);

            await new Promise<void>((resolve) => {
              if (anim.isLoaded) {
                resolve();
                return;
              }
              let settled = false;
              const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timerId);
                anim.removeEventListener?.('DOMLoaded', finish);
                resolve();
              };
              const timerId = setTimeout(finish, 2000);
              anim.addEventListener?.('DOMLoaded', finish);
            });

            if (runtimeErrorRef.current) {
              destroyAnimation();
              throw runtimeErrorRef.current;
            }

            if (!mountedRef.current) {
              destroyAnimation();
              return;
            }

            anim.goToAndStop(0, true);
            if (runtimeErrorRef.current) {
              destroyAnimation();
              throw runtimeErrorRef.current;
            }

            setReady(true);
          };

          const chainedLoad = loadQueueRef.current.then(runLoad, runLoad);
          loadQueueRef.current = chainedLoad.catch(() => {});
          return chainedLoad;
        },
        [destroyAnimation]
      );

      useEffect(() => {
        mountedRef.current = true;
        return () => {
          mountedRef.current = false;
          destroyAnimation();
        };
      }, [destroyAnimation]);

      // Sync live preview when not actively rendering
      useEffect(() => {
        if (
          inputSource &&
          inputSource.formatId === 'lottie-json' &&
          typeof inputSource.data === 'string' &&
          width &&
          height &&
          (!isRendering || dimensions.width === 0)
        ) {
          const delay = dimensions.width === 0 ? 0 : 100;
          const timeoutId = setTimeout(() => {
            void internalLoad(inputSource, width, height).catch(() => {});
          }, delay);
          return () => clearTimeout(timeoutId);
        }
      }, [
        inputSource,
        width,
        height,
        isRendering,
        dimensions.width,
        internalLoad,
      ]);

      useImperativeHandle(ref, () => ({
        loadSource: (
          source: InputSource,
          targetWidth: number,
          targetHeight: number
        ) => internalLoad(source, targetWidth, targetHeight),

        seek: async (timeMs: number) => {
          const anim = animRef.current;
          if (!anim) return;
          const { fr, totalFrames } = animMetaRef.current;
          const rawFrame = (timeMs / 1000) * fr;
          const clampedFrame =
            totalFrames > 0
              ? Math.min(Math.max(0, totalFrames - 1e-4), Math.max(0, rawFrame))
              : 0;
          anim.goToAndStop(clampedFrame, true);
          if (runtimeErrorRef.current) {
            throw runtimeErrorRef.current;
          }
        },

        capture: async () => {
          const canvas = canvasRef.current;
          if (!canvas) {
            throw new Error('LottieRenderer canvas is not mounted.');
          }
          // Always emit an unmatted transparent RGBA ImageBitmap; compositing & keying
          // happen uniformly in the Encoding Worker / MainThreadEncodingSession.
          return createImageBitmap(canvas);
        },

        isReady: () => ready,
      }));

      const hasDimensions = dimensions.width > 0 && dimensions.height > 0;
      const viewportStyle = {
        '--monitor-bg': backgroundColor || 'var(--bg)',
        '--svg-w': `${dimensions.width}px`,
        '--svg-aspect': hasDimensions
          ? `${dimensions.width} / ${dimensions.height}`
          : '1',
        '--svg-ratio': hasDimensions
          ? `${dimensions.width / dimensions.height}`
          : '1',
      } as CSSProperties;

      return (
        <div className="renderer-monitor" data-testid="lottie-renderer">
          <p className="monitor-label">Live Monitor</p>
          <div
            className={`monitor-viewport ${isTransparent ? 'monitor-viewport--transparent' : ''}`.trim()}
            style={viewportStyle}
          >
            <canvas
              ref={canvasRef}
              aria-label="Lottie animation preview"
              className="monitor-canvas"
            />
          </div>
        </div>
      );
    }
  )
);

LottieRenderer.displayName = 'LottieRenderer';

export default LottieRenderer;
