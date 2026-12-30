import { useCallback, useMemo, useRef, useEffect } from 'react';
import type { AnimationRendererHandle } from '../types/renderer';
import {
  useRenderer,
  calculateFinalDimensions,
  MAX_WEB_DIMENSION,
  MAX_WEB_PIXELS,
  type RenderSettings,
} from '../hooks/useRenderer';
import {
  DEFAULT_FALLBACK_DIMENSIONS,
  DEFAULT_FALLBACK_PRESET,
  MAX_DURATION_SECONDS,
  MAX_FPS,
  MAX_TOTAL_FRAMES,
  MIN_VIDEO_DIMENSION,
} from '@shared/dimensionUtils';
import { isOpaqueHexColor } from '@shared/cssUtils';
import { getMimeTypeById } from '../utils/discoverFormats';
import { resolveVideoQuality } from '../utils/encoders/types';
import { getMaxInputBytesForProvider } from '../utils/inputFiles';
import {
  clearLottieValidationCache,
  inputFormatRegistry,
  type InputSource,
} from '@shared/inputFormats';
import { detectUnsupportedWebSmilAttributes } from '@shared/analyzeSvgAnimation';
import type { SamplePreset } from '../utils/samples';
import { useDiscoveredFormats } from '../hooks/useDiscoveredFormats';
import { Header } from './Header';
import { HeroStrip } from './HeroStrip';
import { ConfigPanel } from './ConfigPanel';
import { MonitorPanel } from './MonitorPanel';
import { SampleModal } from './SampleModal/SampleModal';
import { SeoContent } from './SeoContent';
import { SiteFooter } from './SiteFooter';
import { BackToTopButton } from './BackToTopButton/BackToTopButton';
import { BACK_TO_TOP_LABEL, STUDIO_SECTIONS } from '../utils/constants';
import { ErrorView } from './ErrorView';
import { trackEvent } from '../utils/analytics';
import { trackFileLoad } from '../utils/tracking/fileTracking';
import { deriveOutputFileName, useStudioState } from '../hooks/useStudioState';
import { evaluateRenderWarnings } from '../utils/renderWarnings';

export const Studio = () => {
  const rendererRef = useRef<AnimationRendererHandle>(null);
  const studioLayoutRef = useRef<HTMLElement>(null);
  const {
    state: studioState,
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
  } = useStudioState();

  const {
    source,
    config,
    discoveredFormats: stateDiscoveredFormats,
    renderedUrl,
    fileSize,
    isSampleModalOpen,
    isDragging,
    supportError,
    uploadError,
  } = studioState;
  const { inputSource, originalDim } = source;
  const {
    duration,
    hold,
    fps,
    preset,
    scale,
    backgroundColor,
    format,
    quality,
    isTransparent,
    captureMethod,
    metadata,
    loop,
  } = config;

  const { render, cancel, clearError, state } = useRenderer(rendererRef);

  const mimeType = useMemo(() => getMimeTypeById(format), [format]);
  const outputFileName = useMemo(
    () => deriveOutputFileName(inputSource, format, stateDiscoveredFormats),
    [inputSource, format, stateDiscoveredFormats]
  );

  const effectivePreset = !originalDim.isDimensionsDetected
    ? DEFAULT_FALLBACK_PRESET
    : preset;
  const targetDim = useMemo(() => {
    return calculateFinalDimensions(originalDim.width, originalDim.height, {
      preset: effectivePreset,
      scale,
    });
  }, [originalDim, effectivePreset, scale]);

  const probeDimensions = useMemo(
    () =>
      targetDim.width > 0 && targetDim.height > 0
        ? targetDim
        : DEFAULT_FALLBACK_DIMENSIONS,
    [targetDim]
  );

  const discoveredFormats = useDiscoveredFormats(
    probeDimensions,
    true,
    resolveVideoQuality(quality),
    fps
  );

  useEffect(() => {
    syncDiscoveredFormats(discoveredFormats);
  }, [discoveredFormats, syncDiscoveredFormats]);

  useEffect(() => {
    if (!inputSource) {
      return;
    }

    const { width, height } = targetDim;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < MIN_VIDEO_DIMENSION ||
      height < MIN_VIDEO_DIMENSION
    ) {
      setSupportError(
        `Target resolution ${width}x${height} is invalid (minimum ${MIN_VIDEO_DIMENSION}x${MIN_VIDEO_DIMENSION}).`
      );
      return;
    }

    if (
      width > MAX_WEB_DIMENSION ||
      height > MAX_WEB_DIMENSION ||
      width * height > MAX_WEB_PIXELS
    ) {
      setSupportError(
        `Target resolution ${width}x${height} exceeds safe browser canvas memory limits (${MAX_WEB_DIMENSION}px max side). Reduce Scale or select 1080p/720p.`
      );
      return;
    }

    const currentFormatObj = stateDiscoveredFormats.find(
      (f) => f.id === format
    );
    if (currentFormatObj) {
      setSupportError(
        currentFormatObj.isSupported ||
          stateDiscoveredFormats.some((f) => f.isSupported)
          ? null
          : `The selected format is not supported at ${width}x${height} in this browser.`
      );
    }
  }, [stateDiscoveredFormats, format, targetDim, inputSource, setSupportError]);

  const validationError = useMemo(() => {
    if (!inputSource) return supportError;
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > MAX_DURATION_SECONDS
    ) {
      return `Duration must be greater than 0s and at most ${MAX_DURATION_SECONDS}s`;
    }
    if (!Number.isFinite(hold) || hold < 0 || hold > MAX_DURATION_SECONDS) {
      return `Hold duration must be between 0s and ${MAX_DURATION_SECONDS}s`;
    }
    if (!Number.isFinite(fps) || fps < 1) return 'FPS must be at least 1';
    if (fps > MAX_FPS) return `FPS cannot exceed ${MAX_FPS}`;
    if (Math.ceil(duration * fps) + Math.ceil(hold * fps) > MAX_TOTAL_FRAMES) {
      return `Total frame count exceeds limit (${MAX_TOTAL_FRAMES})`;
    }
    const activeFormat = stateDiscoveredFormats.find((f) => f.id === format);
    if (
      isTransparent &&
      activeFormat?.needsColorKeying &&
      backgroundColor &&
      !isOpaqueHexColor(backgroundColor)
    ) {
      return 'Edge matte color must be an opaque hex RGB color (e.g. #ffffff)';
    }
    return supportError;
  }, [
    inputSource,
    duration,
    hold,
    fps,
    isTransparent,
    stateDiscoveredFormats,
    format,
    backgroundColor,
    supportError,
  ]);

  const warnings = useMemo(() => {
    if (!inputSource) return [];
    return evaluateRenderWarnings({
      sourceWarnings: source.sourceWarnings,
      width: targetDim.width,
      height: targetDim.height,
      duration,
      hold,
      fps,
    });
  }, [
    inputSource,
    source.sourceWarnings,
    targetDim.width,
    targetDim.height,
    duration,
    hold,
    fps,
  ]);

  const scrollToStudioSection = useCallback((elementId: string) => {
    // Only auto-scroll when CSS stacks #studio vertically (mobile); on side-by-side desktop both panels are already visible.
    const studioEl = studioLayoutRef.current;
    if (
      !studioEl ||
      window.getComputedStyle(studioEl).flexDirection !== 'column'
    ) {
      return;
    }
    const behavior: ScrollBehavior = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches
      ? 'auto'
      : 'smooth';
    requestAnimationFrame(() => {
      document
        .getElementById(elementId)
        ?.scrollIntoView({ behavior, block: 'start' });
    });
  }, []);

  const handleStartRender = useCallback(async () => {
    if (!inputSource || validationError) return;
    setRenderResult(null, null);
    scrollToStudioSection('studio-monitor');

    const settings: RenderSettings = {
      duration,
      fps,
      preset: effectivePreset,
      scale,
      backgroundColor,
      format,
      quality,
      isTransparent,
      captureMethod,
      hold,
      metadata,
      loop,
    };
    try {
      const url = await render(inputSource, settings);
      if (url) {
        const response = await fetch(url);
        const blob = await response.blob();
        setRenderResult(url, `${(blob.size / (1024 * 1024)).toFixed(2)} MB`);
      }
    } catch {
      /* error handled by state */
    }
  }, [
    inputSource,
    validationError,
    duration,
    fps,
    effectivePreset,
    scale,
    backgroundColor,
    format,
    quality,
    isTransparent,
    captureMethod,
    hold,
    render,
    metadata,
    loop,
    setRenderResult,
    scrollToStudioSection,
  ]);

  const handleDownload = useCallback(() => {
    if (renderedUrl) {
      trackEvent('download-result', {
        format,
        inputFormat: inputSource?.formatId ?? 'unknown',
        isTransparent,
      });
      const a = document.createElement('a');
      a.href = renderedUrl;
      a.download = outputFileName;
      a.click();
    }
  }, [renderedUrl, outputFileName, format, inputSource, isTransparent]);

  const handleBack = useCallback(() => {
    trackEvent('back-to-studio', { format, isTransparent });
    setRenderResult(null, null);
    scrollToStudioSection('studio-source');
  }, [format, isTransparent, setRenderResult, scrollToStudioSection]);

  const handleHome = useCallback(
    (location: 'header' | 'config-source' = 'header') => {
      trackEvent('click-home', { location });
      if (state.isRendering) {
        cancel();
      }
      clearError();
      clearLottieValidationCache();
      resetStudio();
    },
    [state.isRendering, cancel, clearError, resetStudio]
  );

  const handleOpenSamples = useCallback(
    (location: 'config-source' = 'config-source') => {
      trackEvent('open-samples', { location });
      setSampleModalOpen(true);
    },
    [setSampleModalOpen]
  );

  const handleCloseSamples = useCallback(() => {
    setSampleModalOpen(false);
  }, [setSampleModalOpen]);

  const collectSourceWarnings = useCallback(
    (
      formatId: string,
      data: InputSource['data'],
      baseWarnings?: readonly string[]
    ): string[] => {
      const seen = new Set<string>();
      const merged: string[] = [];
      const add = (warning: string) => {
        if (warning && !seen.has(warning)) {
          seen.add(warning);
          merged.push(warning);
        }
      };
      for (const w of baseWarnings ?? []) add(w);
      if (formatId === 'svg' && typeof data === 'string') {
        try {
          for (const w of detectUnsupportedWebSmilAttributes(data)) add(w);
        } catch {
          /* ignore parse errors during warning inspection */
        }
      }
      return merged;
    },
    []
  );

  const handleSelectSample = useCallback(
    (sample: SamplePreset) => {
      const provider = inputFormatRegistry.get(sample.formatId);
      let dim: {
        width: number;
        height: number;
        isDimensionsDetected: boolean;
        aspectRatio?: 'square' | 'landscape' | 'portrait' | 'unknown';
        probeError?: boolean;
      } = {
        width: DEFAULT_FALLBACK_DIMENSIONS.width,
        height: DEFAULT_FALLBACK_DIMENSIONS.height,
        isDimensionsDetected: false,
        aspectRatio: 'unknown',
      };
      let detectedDuration: number | undefined;
      let probeWarnings: readonly string[] | undefined;

      if (provider) {
        try {
          const probeResult = provider.probe(sample.data);
          dim = {
            width: probeResult.width,
            height: probeResult.height,
            isDimensionsDetected: probeResult.isDimensionsDetected,
            aspectRatio: probeResult.aspectRatio,
          };
          detectedDuration = probeResult.duration;
          probeWarnings = probeResult.warnings;
        } catch {
          dim.probeError = true;
        }
      }

      const sourceWarnings = collectSourceWarnings(
        sample.formatId,
        sample.data,
        probeWarnings
      );
      loadSample(sample, dim, sourceWarnings);
      trackFileLoad(
        'sample',
        dim,
        detectedDuration ?? sample.duration,
        sample.formatId
      );
    },
    [collectSourceWarnings, loadSample]
  );

  const prevRenderedUrlRef = useRef<string | null>(null);
  useEffect(() => {
    const prevUrl = prevRenderedUrlRef.current;
    if (prevUrl && prevUrl !== renderedUrl && prevUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevUrl);
    }
    prevRenderedUrlRef.current = renderedUrl;
  }, [renderedUrl]);

  useEffect(() => {
    return () => {
      if (prevRenderedUrlRef.current?.startsWith('blob:')) {
        URL.revokeObjectURL(prevRenderedUrlRef.current);
        prevRenderedUrlRef.current = null;
      }
    };
  }, []);

  const handleInputSourceChange = useCallback(
    (nextSource: InputSource, method: 'file-picker' | 'drag-and-drop') => {
      const provider = inputFormatRegistry.get(nextSource.formatId);
      if (!provider) {
        setUploadError(`Unsupported input format: ${nextSource.formatId}`);
        return;
      }

      const maxPayloadBytes = getMaxInputBytesForProvider(provider);
      const validation = provider.validate(nextSource.data, {
        maxPayloadBytes,
      });
      if (!validation.valid) {
        setUploadError(validation.reason || 'Invalid animation input.');
        return;
      }

      let dim: {
        width: number;
        height: number;
        isDimensionsDetected: boolean;
        aspectRatio?: 'square' | 'landscape' | 'portrait' | 'unknown';
        probeError?: boolean;
      } = {
        width: DEFAULT_FALLBACK_DIMENSIONS.width,
        height: DEFAULT_FALLBACK_DIMENSIONS.height,
        isDimensionsDetected: false,
        aspectRatio: 'unknown',
      };
      let detectedDuration: number | undefined;
      let detectedFps: number | undefined;
      let probeWarnings: readonly string[] | undefined = validation.warnings;

      try {
        const probeResult = provider.probe(nextSource.data, {
          maxPayloadBytes,
        });
        dim = {
          width: probeResult.width,
          height: probeResult.height,
          isDimensionsDetected: probeResult.isDimensionsDetected,
          aspectRatio: probeResult.aspectRatio,
        };
        detectedDuration = probeResult.duration;
        detectedFps =
          provider.capability.hasNativeFps && probeResult.nativeFps
            ? probeResult.nativeFps
            : undefined;
        probeWarnings = [
          ...(validation.warnings ?? []),
          ...(probeResult.warnings ?? []),
        ];
      } catch {
        dim.probeError = true;
      }

      const sourceWarnings = collectSourceWarnings(
        nextSource.formatId,
        nextSource.data,
        probeWarnings
      );
      loadSource(
        nextSource,
        dim,
        detectedDuration,
        detectedFps,
        sourceWarnings
      );
      trackFileLoad(method, dim, detectedDuration, nextSource.formatId);
    },
    [collectSourceWarnings, loadSource, setUploadError]
  );

  return (
    <div className="app-container" id="top">
      <Header
        onHome={() => handleHome('header')}
        isRenderSuccess={!!renderedUrl}
      />
      <main id="main-content">
        <div className="studio-viewport-fold">
          <HeroStrip />
          <section
            id="studio"
            ref={studioLayoutRef}
            className="studio-layout"
            aria-label="Web Studio Workspace"
          >
            <ConfigPanel
              inputSource={inputSource}
              onInputSourceChange={handleInputSourceChange}
              duration={duration}
              onDurationChange={(d) => updateConfig({ duration: d })}
              hold={hold}
              onHoldChange={(h) => updateConfig({ hold: h })}
              fps={fps}
              onFpsChange={(f) => updateConfig({ fps: f })}
              preset={preset}
              onPresetChange={(p) => updateConfig({ preset: p })}
              scale={scale}
              onScaleChange={(s) => updateConfig({ scale: s })}
              backgroundColor={backgroundColor}
              onBackgroundColorChange={(c) =>
                updateConfig({ backgroundColor: c })
              }
              format={format}
              onFormatChange={(f) => updateConfig({ format: f })}
              quality={quality}
              onQualityChange={(q) =>
                updateConfig({ quality: resolveVideoQuality(q) })
              }
              isTransparent={isTransparent}
              onIsTransparentChange={(t) => updateConfig({ isTransparent: t })}
              captureMethod={captureMethod}
              onCaptureMethodChange={(m) => updateConfig({ captureMethod: m })}
              isDragging={isDragging}
              onIsDraggingChange={setIsDragging}
              state={state}
              onStartRender={handleStartRender}
              validationError={validationError}
              originalDim={originalDim}
              targetDim={targetDim}
              renderedUrl={renderedUrl}
              metadata={metadata}
              onMetadataChange={(m) => updateConfig({ metadata: m })}
              loop={loop}
              onLoopChange={(l) => updateConfig({ loop: l })}
              detectedDuration={source.detectedDuration}
              onOpenSamples={() => handleOpenSamples('config-source')}
              onClearSvg={() => handleHome('config-source')}
              onUploadError={setUploadError}
              warnings={warnings}
              discoveredFormats={stateDiscoveredFormats}
            />
            <MonitorPanel
              inputSource={inputSource}
              renderedUrl={renderedUrl}
              state={state}
              fileName={outputFileName}
              fileSize={fileSize}
              onDownload={handleDownload}
              onBack={handleBack}
              originalDim={originalDim}
              targetDim={targetDim}
              rendererRef={rendererRef}
              backgroundColor={backgroundColor}
              isTransparent={isTransparent}
              onCancel={cancel}
              onClearError={clearError}
              mimeType={mimeType}
              format={format}
              loop={loop}
              onSelectSample={handleSelectSample}
            />
          </section>
        </div>
        <SeoContent />
      </main>
      <SampleModal
        isOpen={isSampleModalOpen}
        onClose={handleCloseSamples}
        onSelectSample={handleSelectSample}
      />
      {uploadError && (
        <ErrorView message={uploadError} onClose={() => setUploadError(null)} />
      )}
      <SiteFooter />
      <BackToTopButton
        href={`#${STUDIO_SECTIONS.studio.id}`}
        label={BACK_TO_TOP_LABEL}
        revealWhen={{ elementId: STUDIO_SECTIONS.why.titleId }}
        footerId="site-footer"
      />
    </div>
  );
};
