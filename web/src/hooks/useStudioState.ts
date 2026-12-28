import { useReducer, useCallback } from 'react';
import {
  DEFAULT_STUDIO_CONFIG,
  DEFAULT_SOURCE_STATE,
  type StudioConfig,
  type StudioSourceState,
} from '../types/studio';
import { inputFormatRegistry, type InputSource } from '@shared/inputFormats';
import type { SamplePreset } from '../utils/samples';
import { DEFAULT_FALLBACK_PRESET } from '@shared/dimensionUtils';
import { resolveVideoQuality } from '../utils/encoders/types';
import type { DiscoveredVideoFormat } from '../utils/discoverFormats';

/**
 * Replaces or appends a file extension cleanly, handling empty names,
 * dotless names, and trailing dots without double-dot artifacts.
 */
export function replaceFileExtension(
  fileName: string,
  extension: string
): string {
  const normalizedExt = extension.startsWith('.') ? extension : `.${extension}`;
  const trimmed = fileName.trim();
  if (!trimmed) {
    return `animation${normalizedExt}`;
  }
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot > 0) {
    return `${trimmed.slice(0, lastDot)}${normalizedExt}`;
  }
  return `${trimmed}${normalizedExt}`;
}

/**
 * Selects the best supported fallback format, preferring alpha-capable
 * formats when transparency is requested.
 */
export function selectSupportedFallbackFormat(
  formats: readonly DiscoveredVideoFormat[],
  preferAlpha: boolean
): DiscoveredVideoFormat | undefined {
  if (preferAlpha) {
    const alphaSupported = formats.find(
      (f) => f.isSupported && f.supportsAlpha
    );
    if (alphaSupported) {
      return alphaSupported;
    }
  }
  return formats.find((f) => f.isSupported);
}

function reconcileFormatWithDiscovered(
  config: StudioConfig,
  source: StudioSourceState,
  discoveredFormats: readonly DiscoveredVideoFormat[]
): { config: StudioConfig; source: StudioSourceState } {
  if (discoveredFormats.length === 0) {
    return { config, source };
  }

  const currentFormat = discoveredFormats.find((f) => f.id === config.format);
  if (!currentFormat) {
    return { config, source };
  }

  if (!currentFormat.isSupported) {
    const fallback = selectSupportedFallbackFormat(
      discoveredFormats,
      config.isTransparent
    );
    if (!fallback) {
      return { config, source };
    }
    const nextFileName = replaceFileExtension(
      source.fileName,
      fallback.extension
    );
    const nextIsTransparent = fallback.supportsAlpha
      ? config.isTransparent
      : false;
    return {
      config: {
        ...config,
        format: fallback.id,
        isTransparent: nextIsTransparent,
      },
      source:
        nextFileName === source.fileName
          ? source
          : { ...source, fileName: nextFileName },
    };
  }

  if (!currentFormat.supportsAlpha && config.isTransparent) {
    return {
      config: { ...config, isTransparent: false },
      source,
    };
  }

  return { config, source };
}

export interface StudioState {
  source: StudioSourceState;
  config: StudioConfig;
  discoveredFormats: readonly DiscoveredVideoFormat[];
  renderedUrl: string | null;
  fileSize: string | null;
  isSampleModalOpen: boolean;
  isDragging: boolean;
  supportError: string | null;
  uploadError: string | null;
}

type StudioAction =
  | { type: 'RESET_STUDIO' }
  | { type: 'UPDATE_CONFIG'; patch: Partial<StudioConfig> }
  | { type: 'SET_FILE_NAME'; fileName: string }
  | {
      type: 'LOAD_SOURCE';
      inputSource: InputSource;
      fileName: string;
      detectedDuration?: number;
      detectedFps?: number;
      sourceWarnings?: readonly string[];
      originalDim: {
        width: number;
        height: number;
        isDimensionsDetected: boolean;
      };
    }
  | {
      type: 'LOAD_SAMPLE';
      sample: SamplePreset;
      sourceWarnings?: readonly string[];
      originalDim: {
        width: number;
        height: number;
        isDimensionsDetected: boolean;
      };
    }
  | { type: 'SET_RENDER_RESULT'; url: string | null; size: string | null }
  | { type: 'SET_SAMPLE_MODAL'; open: boolean }
  | { type: 'SET_DRAGGING'; isDragging: boolean }
  | { type: 'SET_SUPPORT_ERROR'; error: string | null }
  | { type: 'SET_UPLOAD_ERROR'; error: string | null }
  | {
      type: 'SYNC_DISCOVERED_FORMATS';
      formats: readonly DiscoveredVideoFormat[];
    };

const initialStudioState: StudioState = {
  source: { ...DEFAULT_SOURCE_STATE },
  config: { ...DEFAULT_STUDIO_CONFIG },
  discoveredFormats: Object.freeze([]),
  renderedUrl: null,
  fileSize: null,
  isSampleModalOpen: false,
  isDragging: false,
  supportError: null,
  uploadError: null,
};

function studioReducer(state: StudioState, action: StudioAction): StudioState {
  switch (action.type) {
    case 'RESET_STUDIO': {
      const reconciled = reconcileFormatWithDiscovered(
        { ...DEFAULT_STUDIO_CONFIG },
        { ...DEFAULT_SOURCE_STATE },
        state.discoveredFormats
      );
      return {
        source: reconciled.source,
        config: reconciled.config,
        discoveredFormats: state.discoveredFormats,
        renderedUrl: null,
        fileSize: null,
        isSampleModalOpen: false,
        isDragging: false,
        supportError: null,
        uploadError: null,
      };
    }

    case 'UPDATE_CONFIG':
      return {
        ...state,
        config: {
          ...state.config,
          ...action.patch,
          ...('quality' in action.patch
            ? { quality: resolveVideoQuality(action.patch.quality) }
            : {}),
        },
      };

    case 'SET_FILE_NAME':
      return {
        ...state,
        source: {
          ...state.source,
          fileName: action.fileName,
        },
      };

    case 'LOAD_SOURCE': {
      const resolvedFps =
        action.detectedFps !== undefined &&
        Number.isFinite(action.detectedFps) &&
        action.detectedFps > 0
          ? Math.min(60, Math.max(1, Math.round(action.detectedFps)))
          : state.config.fps;
      const resolvedPreset = !action.originalDim.isDimensionsDetected
        ? DEFAULT_FALLBACK_PRESET
        : state.source.inputSource !== null &&
            !state.source.originalDim.isDimensionsDetected
          ? 'original'
          : state.config.preset;
      const nextSource: StudioSourceState = {
        inputSource: action.inputSource,
        fileName: action.fileName,
        detectedDuration: action.detectedDuration,
        sourceWarnings: action.sourceWarnings
          ? Object.freeze([...action.sourceWarnings])
          : DEFAULT_SOURCE_STATE.sourceWarnings,
        originalDim: action.originalDim,
      };
      const nextConfig: StudioConfig = {
        ...state.config,
        duration:
          action.detectedDuration && action.detectedDuration > 0
            ? action.detectedDuration
            : state.config.duration,
        fps: resolvedFps,
        preset: resolvedPreset,
      };
      const reconciled = reconcileFormatWithDiscovered(
        nextConfig,
        nextSource,
        state.discoveredFormats
      );
      return {
        ...state,
        source: reconciled.source,
        config: reconciled.config,
        renderedUrl: null,
        fileSize: null,
        supportError: null,
        uploadError: null,
      };
    }

    case 'LOAD_SAMPLE': {
      const { sample, originalDim } = action;
      const inputExt =
        inputFormatRegistry.get(sample.formatId)?.capability.extensions[0] ??
        `.${sample.formatId}`;
      const nextSource: StudioSourceState = {
        inputSource: {
          formatId: sample.formatId,
          data: sample.data,
          fileName: `${sample.id}${inputExt}`,
        },
        fileName: `${sample.id}.${sample.format}`,
        detectedDuration: sample.duration,
        sourceWarnings: action.sourceWarnings
          ? Object.freeze([...action.sourceWarnings])
          : DEFAULT_SOURCE_STATE.sourceWarnings,
        originalDim,
      };
      const nextConfig: StudioConfig = {
        ...state.config,
        duration: sample.duration,
        fps: sample.fps,
        format: sample.format,
        isTransparent: sample.isTransparent,
        preset: !originalDim.isDimensionsDetected
          ? DEFAULT_FALLBACK_PRESET
          : (sample.preset ?? 'original'),
        scale: sample.scale ?? 1,
      };
      const reconciled = reconcileFormatWithDiscovered(
        nextConfig,
        nextSource,
        state.discoveredFormats
      );
      return {
        ...state,
        source: reconciled.source,
        config: reconciled.config,
        renderedUrl: null,
        fileSize: null,
        isSampleModalOpen: false,
        supportError: null,
        uploadError: null,
      };
    }

    case 'SET_RENDER_RESULT':
      return {
        ...state,
        renderedUrl: action.url,
        fileSize: action.size,
      };

    case 'SET_SAMPLE_MODAL':
      return {
        ...state,
        isSampleModalOpen: action.open,
      };

    case 'SET_DRAGGING':
      return {
        ...state,
        isDragging: action.isDragging,
      };

    case 'SET_SUPPORT_ERROR':
      return {
        ...state,
        supportError: action.error,
      };

    case 'SET_UPLOAD_ERROR':
      return {
        ...state,
        uploadError: action.error,
      };

    case 'SYNC_DISCOVERED_FORMATS': {
      if (action.formats.length === 0 && state.discoveredFormats.length === 0) {
        return state;
      }
      const nextDiscovered = Object.freeze([...action.formats]);
      const reconciled = reconcileFormatWithDiscovered(
        state.config,
        state.source,
        nextDiscovered
      );
      return {
        ...state,
        discoveredFormats: nextDiscovered,
        config: reconciled.config,
        source: reconciled.source,
      };
    }

    default:
      return state;
  }
}

export function useStudioState() {
  const [state, dispatch] = useReducer(studioReducer, initialStudioState);

  const resetStudio = useCallback(() => dispatch({ type: 'RESET_STUDIO' }), []);
  const updateConfig = useCallback(
    (patch: Partial<StudioConfig>) =>
      dispatch({ type: 'UPDATE_CONFIG', patch }),
    []
  );
  const setFileName = useCallback(
    (fileName: string) => dispatch({ type: 'SET_FILE_NAME', fileName }),
    []
  );
  const loadSource = useCallback(
    (
      inputSource: InputSource,
      fileName: string,
      originalDim: {
        width: number;
        height: number;
        isDimensionsDetected: boolean;
      },
      detectedDuration?: number,
      detectedFps?: number,
      sourceWarnings?: readonly string[]
    ) =>
      dispatch({
        type: 'LOAD_SOURCE',
        inputSource,
        fileName,
        originalDim,
        detectedDuration,
        detectedFps,
        sourceWarnings,
      }),
    []
  );
  const loadSample = useCallback(
    (
      sample: SamplePreset,
      originalDim: {
        width: number;
        height: number;
        isDimensionsDetected: boolean;
      },
      sourceWarnings?: readonly string[]
    ) => dispatch({ type: 'LOAD_SAMPLE', sample, originalDim, sourceWarnings }),
    []
  );
  const setRenderResult = useCallback(
    (url: string | null, size: string | null = null) =>
      dispatch({ type: 'SET_RENDER_RESULT', url, size }),
    []
  );
  const setSampleModalOpen = useCallback(
    (open: boolean) => dispatch({ type: 'SET_SAMPLE_MODAL', open }),
    []
  );
  const setIsDragging = useCallback(
    (isDragging: boolean) => dispatch({ type: 'SET_DRAGGING', isDragging }),
    []
  );
  const setSupportError = useCallback(
    (error: string | null) => dispatch({ type: 'SET_SUPPORT_ERROR', error }),
    []
  );
  const setUploadError = useCallback(
    (error: string | null) => dispatch({ type: 'SET_UPLOAD_ERROR', error }),
    []
  );
  const syncDiscoveredFormats = useCallback(
    (formats: readonly DiscoveredVideoFormat[]) =>
      dispatch({ type: 'SYNC_DISCOVERED_FORMATS', formats }),
    []
  );

  return {
    state,
    resetStudio,
    updateConfig,
    setFileName,
    loadSource,
    loadSample,
    setRenderResult,
    setSampleModalOpen,
    setIsDragging,
    setSupportError,
    setUploadError,
    syncDiscoveredFormats,
  };
}
