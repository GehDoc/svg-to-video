import { useState, useCallback, useRef, useEffect } from 'react';
import type { AnimationRendererHandle, CapturedFrame } from '../types/renderer';
import { assertValidPixelBufferFrame } from '@shared/canvasCompositing';
import { formatRegistry } from '../utils/encoders/Registry';
import { formatAlphaUnsupportedError } from '../utils/encoders/types';
import { registerFormats } from '../utils/discoverFormats';
import type { VideoMetadata } from '@shared/metadata';
import { ConversionTracker } from '@shared/rendererTracking';
import { trackEvent } from '../utils/analytics';
import { inputFormatRegistry, type InputSource } from '@shared/inputFormats';
import { getMaxInputBytesForProvider } from '../utils/inputFiles';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
  MIN_VIDEO_DIMENSION,
  resolveWebOutputDimensions,
  type ResolutionPreset,
} from '@shared/dimensionUtils';
import {
  createEncodingSession,
  type EncodingSession,
} from '../utils/encodingWorkerClient';

export type { ResolutionPreset };
export type CaptureMethod = 'optimal' | 'high-fidelity';

export interface RenderSettings {
  duration: number;
  fps: number;
  preset: ResolutionPreset;
  scale: number;
  backgroundColor: string;
  format: string;
  isTransparent: boolean;
  captureMethod: CaptureMethod;
  hold: number;
  metadata?: VideoMetadata;
  loop?: boolean;
}

export interface RenderState {
  isRendering: boolean;
  progress: number;
  status: string;
  meta?: {
    originalSize: string;
    finalSize: string;
    codec: string;
    eta: number; // in seconds
  };
}

export const MAX_WEB_DIMENSION = MAX_CANVAS_DIMENSION;
export const MAX_WEB_PIXELS = MAX_CANVAS_PIXELS;

export const calculateFinalDimensions = resolveWebOutputDimensions;

export const useRenderer = (
  rendererRef: React.RefObject<AnimationRendererHandle | null>
) => {
  const [state, setState] = useState<RenderState>({
    isRendering: false,
    progress: 0,
    status: 'Ready',
  });

  const cancelRef = useRef(false);
  const activeSessionRef = useRef<EncodingSession | null>(null);
  const activeTrackerRef = useRef<ConversionTracker | null>(null);

  useEffect(() => {
    return () => {
      cancelRef.current = true;
      activeSessionRef.current?.dispose();
      activeSessionRef.current = null;
    };
  }, []);

  const render = useCallback(
    async (source: InputSource, settings: RenderSettings) => {
      if (!rendererRef.current) {
        throw new Error('Animation renderer is not mounted.');
      }

      const inputProvider = inputFormatRegistry.get(source.formatId);
      if (!inputProvider) {
        throw new Error(`Unsupported input format: ${source.formatId}`);
      }

      registerFormats();
      const format = formatRegistry.getFormat(settings.format);
      if (!format) throw new Error(`Unknown format: ${settings.format}`);
      if (settings.isTransparent && !format.supportsAlpha) {
        throw new Error(formatAlphaUnsupportedError(settings.format));
      }

      cancelRef.current = false;
      const videoDurationSec = settings.duration + settings.hold;
      const totalAnimationFrames = Math.ceil(settings.duration * settings.fps);
      const totalHoldFrames = Math.ceil(settings.hold * settings.fps);
      const totalFrames = totalAnimationFrames + totalHoldFrames;

      const tracker = new ConversionTracker(
        {
          format: settings.format,
          inputFormat: source.formatId,
          isTransparent: settings.isTransparent,
          captureMethod: inputProvider.capability.supportsCaptureMethod
            ? settings.captureMethod
            : (inputProvider.capability.defaultTelemetryCaptureMethod ??
              'canvas'),
          fps: settings.fps,
          videoDurationSec,
          resolutionPreset: settings.preset,
          scale: settings.scale,
        },
        trackEvent
      );
      activeTrackerRef.current = tracker;

      setState({ isRendering: true, progress: 0, status: 'Initializing...' });

      let session: EncodingSession | null = null;
      const handleCancellation = () => {
        session?.cancel();
        if (activeTrackerRef.current === tracker) {
          tracker.cancel();
          activeTrackerRef.current = null;
        }
        setState({ isRendering: false, progress: 0, status: 'Cancelled' });
      };

      try {
        tracker.setStage('validation');
        const {
          width: origWidth,
          height: origHeight,
          isDimensionsDetected,
        } = inputProvider.probe(source.data, {
          maxPayloadBytes: getMaxInputBytesForProvider(inputProvider),
        });
        const { width, height } = calculateFinalDimensions(
          origWidth,
          origHeight,
          settings
        );
        tracker.updateDimensions({ width, height, isDimensionsDetected });

        if (
          !Number.isFinite(width) ||
          !Number.isFinite(height) ||
          width < MIN_VIDEO_DIMENSION ||
          height < MIN_VIDEO_DIMENSION
        ) {
          throw new Error(
            `Resolved video resolution ${width}x${height} is invalid (minimum ${MIN_VIDEO_DIMENSION}x${MIN_VIDEO_DIMENSION}).`
          );
        }

        if (
          width > MAX_WEB_DIMENSION ||
          height > MAX_WEB_DIMENSION ||
          width * height > MAX_WEB_PIXELS
        ) {
          throw new Error(
            `Resolved video resolution ${width}x${height} exceeds safe browser memory limits.`
          );
        }

        tracker.setStage('format-check');
        const isSupported = await format.isSupported({ width, height });
        if (!isSupported) {
          throw new Error(
            `The selected format ${format.label} is not supported at ${width}x${height} resolution in this browser.`
          );
        }

        if (
          settings.isTransparent &&
          !(await format.isAlphaSupported({ width, height }))
        ) {
          throw new Error(formatAlphaUnsupportedError(settings.format));
        }

        tracker.start();

        tracker.setStage('renderer-load');
        await rendererRef.current.loadSource(source, width, height);

        if (cancelRef.current) {
          handleCancellation();
          return;
        }

        tracker.setStage('encoder-init');
        session = createEncodingSession();
        activeSessionRef.current = session;

        await session.init({
          width,
          height,
          fps: settings.fps,
          duration: settings.duration,
          backgroundColor: settings.backgroundColor,
          isTransparent: settings.isTransparent,
          metadata: settings.metadata,
          format: settings.format,
          mimeType: format.mimeType,
          loop: settings.loop,
          sourceLabel: inputProvider.capability.label,
        });

        setState((s) => ({
          ...s,
          meta: {
            originalSize: `${origWidth}x${origHeight}`,
            finalSize: `${width}x${height}`,
            codec: 'In progress...', // Codec info is now inside the encoder
            eta: 0,
          },
        }));

        const frameDuration = 1000 / settings.fps;
        const startTime = performance.now();

        const assertNonEmptyBitmap = (bmp: ImageBitmap, frameIndex: number) => {
          if (
            typeof bmp.width === 'number' &&
            typeof bmp.height === 'number' &&
            (!Number.isFinite(bmp.width) ||
              !Number.isFinite(bmp.height) ||
              bmp.width < 1 ||
              bmp.height < 1)
          ) {
            throw new Error(
              `Renderer returned an empty ${bmp.width}x${bmp.height} frame at frame ${frameIndex}.`
            );
          }
        };

        const captureCurrentFrame = async (
          frameIndex: number
        ): Promise<CapturedFrame> => {
          const renderer = rendererRef.current!;
          const captured: CapturedFrame = renderer.captureFrame
            ? await renderer.captureFrame(
                settings.captureMethod,
                settings.isTransparent
              )
            : {
                kind: 'bitmap',
                bitmap: await renderer.capture(
                  settings.captureMethod,
                  settings.isTransparent
                ),
              };
          if (captured.kind === 'bitmap') {
            try {
              assertNonEmptyBitmap(captured.bitmap, frameIndex);
            } catch (err) {
              try {
                captured.bitmap.close();
              } catch {
                /* ignored */
              }
              throw err;
            }
          } else {
            assertValidPixelBufferFrame(
              captured.width,
              captured.height,
              captured.buffer,
              width,
              height
            );
          }
          return captured;
        };

        const sendCapturedFrame = async (
          captured: CapturedFrame,
          frameIndex: number,
          encodeFn: {
            onBitmap: (bitmap: ImageBitmap) => Promise<void>;
            onPixels: (
              frameWidth: number,
              frameHeight: number,
              buffer: ArrayBuffer
            ) => Promise<void>;
          }
        ): Promise<boolean> => {
          if (captured.kind === 'bitmap') {
            try {
              if (cancelRef.current) {
                handleCancellation();
                return false;
              }
              tracker.setStage('encode', frameIndex);
              await encodeFn.onBitmap(captured.bitmap);
            } finally {
              captured.bitmap.close();
            }
            return true;
          }

          if (cancelRef.current) {
            handleCancellation();
            return false;
          }
          tracker.setStage('encode', frameIndex);
          await encodeFn.onPixels(
            captured.width,
            captured.height,
            captured.buffer
          );
          return true;
        };

        // 1. Animation Loop
        for (let frame = 1; frame <= totalAnimationFrames; frame++) {
          if (cancelRef.current) {
            handleCancellation();
            return;
          }

          const timeMs = (frame - 1) * frameDuration;
          tracker.setStage('seek', frame);
          await rendererRef.current.seek(timeMs);
          tracker.setStage('capture', frame);
          const captured = await captureCurrentFrame(frame);
          const continued = await sendCapturedFrame(captured, frame, {
            onBitmap: (bmp) => session!.addFrame(bmp, timeMs, frameDuration),
            onPixels: (w, h, buf) =>
              session!.addFramePixels(w, h, buf, timeMs, frameDuration),
          });
          if (!continued) {
            return;
          }

          const elapsedTime = (performance.now() - startTime) / 1000;
          const eta = Math.round((totalFrames - frame) * (elapsedTime / frame));

          setState((prevState) => ({
            ...prevState,
            isRendering: true,
            progress: Math.round((frame / totalFrames) * 100),
            status: `Rendering animation frame ${frame}/${totalAnimationFrames}...`,
            meta: {
              originalSize: prevState.meta?.originalSize || '',
              finalSize: prevState.meta?.finalSize || '',
              codec: prevState.meta?.codec || '',
              eta,
            },
          }));
        }

        // 2. Hold Frames Loop
        if (totalHoldFrames > 0) {
          const holdFrameMarker = totalAnimationFrames + 1;
          tracker.setStage('seek', holdFrameMarker);
          await rendererRef.current.seek(settings.duration * 1000);
          tracker.setStage('capture', holdFrameMarker);
          const finalCaptured = await captureCurrentFrame(holdFrameMarker);
          const continued = await sendCapturedFrame(
            finalCaptured,
            holdFrameMarker,
            {
              onBitmap: (bmp) => session!.prepareHold(bmp),
              onPixels: (w, h, buf) => session!.prepareHoldPixels(w, h, buf),
            }
          );
          if (!continued) {
            return;
          }

          for (let frame = 1; frame <= totalHoldFrames; frame++) {
            if (cancelRef.current) {
              handleCancellation();
              return;
            }
            const currentFrame = totalAnimationFrames + frame;
            const timeMs = (currentFrame - 1) * frameDuration;

            tracker.setStage('encode', currentFrame);
            await session.addHoldFrame(timeMs, frameDuration);

            const elapsedTime = (performance.now() - startTime) / 1000;
            const eta = Math.round(
              (totalFrames - currentFrame) * (elapsedTime / currentFrame)
            );

            setState((prevState) => ({
              ...prevState,
              isRendering: true,
              progress: Math.round((currentFrame / totalFrames) * 100),
              status: `Adding hold frame ${frame}/${totalHoldFrames}...`,
              meta: {
                originalSize: prevState.meta?.originalSize || '',
                finalSize: prevState.meta?.finalSize || '',
                codec: prevState.meta?.codec || '',
                eta,
              },
            }));
          }
        }

        tracker.setStage('finalize');
        setState({
          isRendering: true,
          progress: 100,
          status: 'Finalizing video...',
        });

        const blob = await session.finalize();
        if (cancelRef.current) {
          handleCancellation();
          return;
        }
        const url = URL.createObjectURL(blob);
        setState({ isRendering: false, progress: 100, status: 'Done!' });

        tracker.success(totalFrames);

        return url;
      } catch (err) {
        if (cancelRef.current) {
          handleCancellation();
          return;
        }

        session?.dispose();
        const error = err as Error;
        setState({
          isRendering: false,
          progress: 0,
          status: `Error: ${error.message}`,
        });

        tracker.failed(error);

        throw error;
      } finally {
        if (activeSessionRef.current === session) {
          activeSessionRef.current = null;
        }
        if (activeTrackerRef.current === tracker) {
          activeTrackerRef.current = null;
        }
      }
    },
    [rendererRef]
  );

  const cancel = useCallback(() => {
    cancelRef.current = true;
    if (activeSessionRef.current) {
      activeSessionRef.current.cancel();
    }
    if (activeTrackerRef.current) {
      activeTrackerRef.current.cancel();
      activeTrackerRef.current = null;
    }
    setState({ isRendering: false, progress: 0, status: 'Ready' });
  }, []);

  const clearError = useCallback(() => {
    setState((s) => ({ ...s, status: 'Ready' }));
  }, []);

  return { render, cancel, clearError, state };
};
