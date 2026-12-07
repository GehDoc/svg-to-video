import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';

export interface ViewportEngine extends AnimationRendererHandle {
  dispose(): void;
}

interface UseViewportPreviewOptions {
  formatId: string;
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  isRendering?: boolean;
}

/**
 * Shared React hook bridging a pure TS ViewportEngine to `AnimationRendererHandle`
 * (`useImperativeHandle` with stable `[engine]` dependencies) and managing
 * deduplicated preview loads without double-loading or reloading after non-export renders.
 */
export function useViewportPreview(
  ref: Ref<AnimationRendererHandle> | undefined,
  engine: ViewportEngine,
  {
    formatId,
    inputSource,
    width,
    height,
    isRendering,
  }: UseViewportPreviewOptions
): void {
  const lastPreviewKeyRef = useRef<string | null>(null);
  const wasRenderingRef = useRef(false);

  useImperativeHandle(ref, () => engine, [engine]);

  useEffect(() => {
    return () => {
      lastPreviewKeyRef.current = null;
      wasRenderingRef.current = false;
      engine.dispose();
    };
  }, [engine]);

  useEffect(() => {
    if (isRendering) {
      wasRenderingRef.current = true;
      return;
    }

    if (
      !inputSource ||
      inputSource.formatId !== formatId ||
      typeof inputSource.data !== 'string' ||
      !width ||
      !height
    ) {
      return;
    }

    const previewKey = `${formatId}:${width}x${height}:${inputSource.data}`;
    const needsPostRenderReset = wasRenderingRef.current;
    wasRenderingRef.current = false;

    if (!needsPostRenderReset && lastPreviewKeyRef.current === previewKey) {
      return;
    }

    // Immediate on first load or when resetting after an export run; debounced during resize/scale edits
    const delay =
      lastPreviewKeyRef.current === null || needsPostRenderReset ? 0 : 100;

    const timeoutId = setTimeout(() => {
      lastPreviewKeyRef.current = previewKey;
      void engine.loadSource(inputSource, width, height).catch(() => {});
    }, delay);

    return () => clearTimeout(timeoutId);
  }, [engine, formatId, inputSource, width, height, isRendering]);
}
