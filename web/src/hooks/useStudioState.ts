import { useReducer, useCallback } from 'react';
import {
  DEFAULT_STUDIO_CONFIG,
  DEFAULT_SOURCE_STATE,
  type StudioConfig,
  type StudioSourceState,
} from '../types/studio';
import {
  extractInputBaseName,
  inputFormatRegistry,
  type InputSource,
} from '@shared/inputFormats';
import type { SamplePreset } from '../utils/samples';
import { DEFAULT_FALLBACK_PRESET } from '@shared/dimensionUtils';
import { resolveVideoQuality } from '../utils/encoders/types';
import {
  getFormatById,
  type DiscoveredVideoFormat,
} from '../utils/discoverFormats';

/**
 * Derives the target download filename on demand from the active input source
 * and resolved output format so format fallbacks never require rewriting stale names.
 */
export function deriveOutputFileName(
  inputSource: InputSource | null,
  formatId: string,
  discoveredFormats: readonly DiscoveredVideoFormat[] = []
): string {
  let baseName = 'animation';
  if (inputSource?.fileName) {
    const provider = inputFormatRegistry.get(inputSource.formatId);
    const extracted = provider
      ? provider.getBaseName(inputSource.fileName)
      : extractInputBaseName(inputSource.fileName);
    if (extracted.trim()) {
      baseName = extracted.trim();
    }
  }

  const formatInfo =
    discoveredFormats.find((f) => f.id === formatId) ?? getFormatById(formatId);
  const extension = formatInfo?.extension ?? `.${formatId}`;
  return `${baseName}${extension}`;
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
  discoveredFormats: readonly DiscoveredVideoFormat[]
): StudioConfig {
  if (discoveredFormats.length === 0) {
    return config;
  }

  const currentFormat = discoveredFormats.find((f) => f.id === config.format);
  if (!currentFormat) {
    return config;
  }

  if (!currentFormat.isSupported) {
    const fallback = selectSupportedFallbackFormat(
      discoveredFormats,
      config.isTransparent
    );
    if (!fallback) {
      return config;
    }
    const nextIsTransparent = fallback.supportsAlpha
      ? config.isTransparent
      : false;
    return {
      ...config,
      format: fallback.id,
      isTransparent: nextIsTransparent,
    };
  }

  if (!currentFormat.supportsAlpha && config.isTransparent) {
    return {
      ...config,
      isTransparent: false,
    };
  }

  return config;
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
  | {
      type: 'LOAD_SOURCE';
      inputSource: InputSource;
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
      return {
        source: { ...DEFAULT_SOURCE_STATE },
        config: reconcileFormatWithDiscovered(
          { ...DEFAULT_STUDIO_CONFIG },
          state.discoveredFormats
        ),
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
      return {
        ...state,
        source: nextSource,
        config: reconcileFormatWithDiscovered(
          nextConfig,
          state.discoveredFormats
        ),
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
      return {
        ...state,
        source: nextSource,
        config: reconcileFormatWithDiscovered(
          nextConfig,
          state.discoveredFormats
        ),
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
      return {
        ...state,
        discoveredFormats: nextDiscovered,
        config: reconcileFormatWithDiscovered(state.config, nextDiscovered),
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
  const loadSource = useCallback(
    (
      inputSource: InputSource,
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
