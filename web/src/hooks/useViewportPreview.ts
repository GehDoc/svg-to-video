import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import {
  isInputBinaryData,
  type InputBinaryData,
  type InputSource,
} from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';

export interface ViewportEngine extends AnimationRendererHandle {
  dispose(): void;
}

interface UseViewportPreviewOptions {
  formatId?: string;
  formatIds?: readonly string[];
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  isRendering?: boolean;
}

let nextBinaryIdentity = 0;
const binaryIdentityMap = new WeakMap<InputBinaryData, number>();

function getBinaryDataKey(data: InputBinaryData): string {
  let id = binaryIdentityMap.get(data);
  if (id === undefined) {
    nextBinaryIdentity += 1;
    id = nextBinaryIdentity;
    binaryIdentityMap.set(data, id);
  }
  return `bin:${id}:${data.byteLength}`;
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
    formatIds,
    inputSource,
    width,
    height,
    isRendering,
  }: UseViewportPreviewOptions
): void {
  const lastPreviewKeyRef = useRef<string | null>(null);
  const wasRenderingRef = useRef(false);
  const acceptedFormatsKey = formatIds ? formatIds.join(',') : (formatId ?? '');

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

    const acceptedIds = acceptedFormatsKey ? acceptedFormatsKey.split(',') : [];
    const hasValidData =
      typeof inputSource?.data === 'string' ||
      isInputBinaryData(inputSource?.data);

    if (
      !inputSource ||
      !acceptedIds.includes(inputSource.formatId) ||
      !hasValidData ||
      !width ||
      !height
    ) {
      return;
    }

    const dataKey =
      typeof inputSource.data === 'string'
        ? inputSource.data
        : getBinaryDataKey(inputSource.data);
    const previewKey = `${inputSource.formatId}:${width}x${height}:${dataKey}`;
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
  }, [engine, acceptedFormatsKey, inputSource, width, height, isRendering]);
}
