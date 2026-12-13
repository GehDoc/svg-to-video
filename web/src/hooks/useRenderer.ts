import { useState, useCallback, useRef, useEffect } from 'react';
import type { AnimationRendererHandle } from '../types/renderer';
import { formatRegistry } from '../utils/encoders/Registry';
import { formatAlphaUnsupportedError } from '../utils/encoders/types';
import { registerFormats } from '../utils/discoverFormats';
import type { VideoMetadata } from '@shared/metadata';
import { ConversionTracker } from '@shared/rendererTracking';
import { trackEvent } from '../utils/analytics';
import { inputFormatRegistry, type InputSource } from '@shared/inputFormats';
import {
  createEncodingSession,
  type EncodingSession,
} from '../utils/encodingWorkerClient';

export type ResolutionPreset = 'original' | '720p' | '1080p';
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

export const MAX_WEB_DIMENSION = 7680;
export const MAX_WEB_PIXELS = 7680 * 4320;

export const calculateFinalDimensions = (
  origWidth: number,
  origHeight: number,
  settings: { preset: ResolutionPreset; scale: number }
) => {
  let width = origWidth;
  let height = origHeight;

  if (settings.preset === '720p') {
    const ratio = 720 / origHeight;
    width = origWidth * ratio;
    height = origHeight * ratio;
  } else if (settings.preset === '1080p') {
    const ratio = 1080 / origHeight;
    width = origWidth * ratio;
    height = origHeight * ratio;
  } else if (settings.preset === 'original') {
    width *= settings.scale;
    height *= settings.scale;
  }

  width = Math.floor(width / 2) * 2;
  height = Math.floor(height / 2) * 2;

  return { width, height };
};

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
        },
        trackEvent
      );
      activeTrackerRef.current = tracker;
      tracker.start();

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
        const { width: origWidth, height: origHeight } = inputProvider.probe(
          source.data
        );
        const { width, height } = calculateFinalDimensions(
          origWidth,
          origHeight,
          settings
        );

        if (
          width < 2 ||
          height < 2 ||
          width > MAX_WEB_DIMENSION ||
          height > MAX_WEB_DIMENSION ||
          width * height > MAX_WEB_PIXELS
        ) {
          throw new Error(
            `Resolved video resolution ${width}x${height} exceeds safe browser memory limits.`
          );
        }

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

        await rendererRef.current.loadSource(source, width, height);

        if (cancelRef.current) {
          handleCancellation();
          return;
        }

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

        // 1. Animation Loop
        for (let frame = 1; frame <= totalAnimationFrames; frame++) {
          if (cancelRef.current) {
            handleCancellation();
            return;
          }

          const timeMs = (frame - 1) * frameDuration;
          await rendererRef.current.seek(timeMs);
          const bitmap = await rendererRef.current.capture(
            settings.captureMethod,
            settings.isTransparent
          );
          try {
            if (cancelRef.current) {
              handleCancellation();
              return;
            }

            await session.addFrame(bitmap, timeMs, frameDuration);
          } finally {
            bitmap.close();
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
          await rendererRef.current.seek(settings.duration * 1000);
          const finalBitmap = await rendererRef.current.capture(
            settings.captureMethod,
            settings.isTransparent
          );

          try {
            if (cancelRef.current) {
              handleCancellation();
              return;
            }

            await session.prepareHold(finalBitmap);
          } finally {
            finalBitmap.close();
          }

          for (let frame = 1; frame <= totalHoldFrames; frame++) {
            if (cancelRef.current) {
              handleCancellation();
              return;
            }
            const currentFrame = totalAnimationFrames + frame;
            const timeMs = (currentFrame - 1) * frameDuration;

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
