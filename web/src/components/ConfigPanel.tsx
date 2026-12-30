import { useMemo, useRef, type ChangeEvent, useCallback } from 'react';
import {
  calculateFinalDimensions,
  type ResolutionPreset,
  type RenderState,
} from '../hooks/useRenderer';
import { useDiscoveredFormats } from '../hooks/useDiscoveredFormats';
import {
  type DiscoveredVideoFormat,
  getFormatById,
} from '../utils/discoverFormats';
import {
  isVideoQualityPreset,
  resolveVideoQuality,
  type VideoQualityPreset,
} from '../utils/encoders/types';
import { Dropzone } from './Dropzone';
import type { VideoMetadata } from '../../../shared/metadata';
import { inputFormatRegistry, type InputSource } from '@shared/inputFormats';
import {
  DEFAULT_FALLBACK_DIMENSIONS,
  DEFAULT_FALLBACK_PRESET,
  MAX_FPS,
} from '@shared/dimensionUtils';
import {
  detectInputProviderForFile,
  getMaxInputBytesForProvider,
  isMismatchedBinaryTextPayload,
  isSupportedInputFile,
} from '../utils/inputFiles';
import { Button } from './Button/Button';
import { FormatSelector } from './FormatSelector/FormatSelector';
import { FaExclamationTriangle, FaLayerGroup, FaTimes } from 'react-icons/fa';
import { StickyHeader } from './StickyHeader/StickyHeader';
import type { RenderWarningItem } from '../utils/renderWarnings';
import './ConfigPanel.scss';

interface ConfigPanelProps {
  inputSource: InputSource | null;
  onInputSourceChange: (
    source: InputSource,
    method: 'file-picker' | 'drag-and-drop'
  ) => void;
  duration: number;
  onDurationChange: (d: number) => void;
  hold: number;
  onHoldChange: (h: number) => void;
  fps: number;
  onFpsChange: (f: number) => void;
  preset: ResolutionPreset;
  onPresetChange: (p: ResolutionPreset) => void;
  scale: number;
  onScaleChange: (s: number) => void;
  backgroundColor: string;
  onBackgroundColorChange: (c: string) => void;
  format: string;
  onFormatChange: (f: string) => void;
  quality: VideoQualityPreset;
  onQualityChange: (q: VideoQualityPreset) => void;
  isTransparent: boolean;
  onIsTransparentChange: (t: boolean) => void;
  captureMethod: 'optimal' | 'high-fidelity';
  onCaptureMethodChange: (m: 'optimal' | 'high-fidelity') => void;
  isDragging: boolean;
  onIsDraggingChange: (d: boolean) => void;
  state: RenderState;
  onStartRender: () => void;
  validationError: string | null;
  originalDim: {
    width?: number;
    height?: number;
    isDimensionsDetected: boolean;
  };
  targetDim?: { width: number; height: number };
  renderedUrl: string | null;
  metadata: VideoMetadata;
  onMetadataChange: (m: VideoMetadata) => void;
  loop?: boolean;
  onLoopChange?: (loop: boolean) => void;
  detectedDuration?: number;
  onOpenSamples?: () => void;
  onClearSvg?: () => void;
  onUploadError?: (error: string | null) => void;
  warnings: readonly RenderWarningItem[];
  discoveredFormats?: readonly DiscoveredVideoFormat[];
}

export const ConfigPanel = ({
  inputSource,
  onInputSourceChange,
  duration,
  onDurationChange,
  hold,
  onHoldChange,
  fps,
  onFpsChange,
  preset,
  onPresetChange,
  scale,
  onScaleChange,
  backgroundColor,
  onBackgroundColorChange,
  format,
  onFormatChange,
  quality,
  onQualityChange,
  isTransparent,
  onIsTransparentChange,
  captureMethod,
  onCaptureMethodChange,
  isDragging,
  onIsDraggingChange,
  state,
  onStartRender,
  validationError,
  originalDim,
  targetDim,
  renderedUrl,
  metadata,
  onMetadataChange,
  loop = true,
  onLoopChange,
  detectedDuration,
  onOpenSamples,
  onClearSvg,
  onUploadError,
  warnings,
  discoveredFormats,
}: ConfigPanelProps) => {
  const isRenderingOrSuccess = state.isRendering || !!renderedUrl;
  const hasSource = Boolean(inputSource);
  const isOptionsDisabled = isRenderingOrSuccess || !hasSource;
  const hasLongDurationWarning = useMemo(
    () => warnings.some((w) => w.id === 'long-duration'),
    [warnings]
  );

  const inputCapability = useMemo(
    () =>
      inputSource
        ? inputFormatRegistry.get(inputSource.formatId)?.capability
        : undefined,
    [inputSource]
  );
  const supportsCaptureMethod = inputCapability?.supportsCaptureMethod ?? true;

  const effectivePreset = !originalDim.isDimensionsDetected
    ? DEFAULT_FALLBACK_PRESET
    : preset;
  const effectiveTargetDim = useMemo(
    () =>
      targetDim ||
      (originalDim.width &&
      originalDim.height &&
      originalDim.width > 0 &&
      originalDim.height > 0
        ? calculateFinalDimensions(originalDim.width, originalDim.height, {
            preset: effectivePreset,
            scale,
          })
        : null),
    [targetDim, originalDim.width, originalDim.height, effectivePreset, scale]
  );

  const localDiscoveredFormats = useDiscoveredFormats(
    effectiveTargetDim ?? DEFAULT_FALLBACK_DIMENSIONS,
    !discoveredFormats,
    resolveVideoQuality(quality),
    fps
  );
  const formats = discoveredFormats ?? localDiscoveredFormats;

  const discoveredFormat = useMemo(
    () => formats.find((f) => f.id === format),
    [formats, format]
  );
  const currentFormatInfo = useMemo(
    () => discoveredFormat ?? getFormatById(format),
    [discoveredFormat, format]
  );
  // Keep alpha disabled until runtime discovery confirms WebCodecs/format support.
  const supportsAlphaForCurrentFormat =
    discoveredFormat?.supportsAlpha ?? false;
  const isEdgeMatteActive = Boolean(
    isTransparent && currentFormatInfo?.needsColorKeying
  );
  const isBackgroundDisabled =
    isOptionsDisabled ||
    (isTransparent && !currentFormatInfo?.needsColorKeying);
  const backgroundHintText = isEdgeMatteActive
    ? 'Edge Matte Color: semi-transparent pixels blend against this color when using binary color-keyed transparency.'
    : isTransparent
      ? 'Disabled when Transparent Background is active for alpha-capable formats.'
      : 'Solid canvas background color behind the animation.';
  const loopDisabledTitle = !currentFormatInfo?.supportsLoop
    ? 'Looping is only supported for animated image formats (WebP, aPNG, GIF).'
    : undefined;

  const processFile = (file: File, method: 'file-picker' | 'drag-and-drop') => {
    const provider = detectInputProviderForFile(file);
    if (!provider) return;

    const maxBytes = getMaxInputBytesForProvider(provider);
    if (typeof file.size === 'number' && file.size > maxBytes) {
      onUploadError?.(
        `${provider.capability.label} file "${file.name}" (${Math.round(file.size / (1024 * 1024))} MiB) exceeds maximum supported size (${Math.round(maxBytes / (1024 * 1024))} MiB).`
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result;
      if (result === null || result === undefined) return;
      if (
        !provider.capability.isBinary &&
        typeof result === 'string' &&
        isMismatchedBinaryTextPayload(result)
      ) {
        onUploadError?.(
          `File "${file.name}" contains binary archive bytes under a text extension. Keep the original .lottie or .tgs extension.`
        );
        return;
      }
      onInputSourceChange(
        {
          formatId: provider.capability.id,
          data: result,
          fileName: file.name,
        },
        method
      );
    };
    if (provider.capability.isBinary) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) processFile(e.target.files[0], 'file-picker');
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onIsDraggingChange(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile && isSupportedInputFile(droppedFile)) {
      processFile(droppedFile, 'drag-and-drop');
    }
  };

  const handleFormatChange = useCallback(
    (newFormatId: string) => {
      const discovered = formats.find((f) => f.id === newFormatId);
      onFormatChange(newFormatId);
      if (discovered && !discovered.supportsAlpha) {
        onIsTransparentChange(false);
      }
    },
    [formats, onFormatChange, onIsTransparentChange]
  );

  const configContentRef = useRef<HTMLDivElement>(null);
  const warningsSectionRef = useRef<HTMLElement>(null);

  const scrollToWarnings = useCallback(() => {
    const el = warningsSectionRef.current;
    if (!el) return;
    const behavior: ScrollBehavior = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches
      ? 'auto'
      : 'smooth';
    const container = configContentRef.current;
    if (container && container.scrollHeight > container.clientHeight + 1) {
      const containerRect = container.getBoundingClientRect();
      const sectionRect = el.getBoundingClientRect();
      const targetTop = Math.max(
        0,
        container.scrollTop + (sectionRect.top - containerRect.top)
      );
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ top: targetTop, behavior });
      } else {
        container.scrollTop = targetTop;
      }
      return;
    }
    el.scrollIntoView?.({ behavior, block: 'start' });
  }, []);

  return (
    <aside className="config-panel">
      <div
        ref={configContentRef}
        className="config-content"
        tabIndex={0}
        aria-label="Configuration sections"
      >
        <section
          id="studio-source"
          className={`config-section ${isRenderingOrSuccess ? 'is-locked' : ''}`}
          aria-disabled={isRenderingOrSuccess}
        >
          <StickyHeader as="h2" aria-disabled={isRenderingOrSuccess}>
            1. Source
          </StickyHeader>
          <Dropzone
            inputSource={inputSource}
            isDragging={isDragging}
            setIsDragging={onIsDraggingChange}
            onFileChange={handleFileChange}
            onDrop={handleDrop}
            disabled={isRenderingOrSuccess}
          />
          <div className="source-actions">
            {onOpenSamples && (
              <Button
                variant="secondary"
                className="source-action-btn"
                onClick={onOpenSamples}
                disabled={isRenderingOrSuccess}
                type="button"
                aria-label="Browse sample animations"
              >
                <FaLayerGroup size={12} className="btn-icon" /> Browse Samples
              </Button>
            )}
            {onClearSvg && (
              <Button
                variant="secondary"
                className="source-action-btn source-action-btn--clear"
                onClick={onClearSvg}
                disabled={!hasSource || isRenderingOrSuccess}
                type="button"
                aria-label="Clear active animation and return to home screen"
              >
                <FaTimes size={12} className="btn-icon" /> Clear File
              </Button>
            )}
          </div>
        </section>

        <section
          className={`config-section ${isOptionsDisabled ? 'is-locked' : ''}`}
          aria-disabled={isOptionsDisabled}
        >
          <StickyHeader as="h2" aria-disabled={isOptionsDisabled}>
            2. Format
          </StickyHeader>
          <FormatSelector
            formats={formats}
            value={format}
            onChange={handleFormatChange}
            disabled={isOptionsDisabled}
          />

          <div className="input-group">
            <label htmlFor="quality">Quality</label>
            <select
              id="quality"
              value={resolveVideoQuality(quality)}
              onChange={(e: ChangeEvent<HTMLSelectElement>) => {
                const nextQuality = e.target.value;
                if (isVideoQualityPreset(nextQuality)) {
                  onQualityChange(nextQuality);
                }
              }}
              disabled={isOptionsDisabled}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High (Default)</option>
              <option value="very-high">Very High</option>
            </select>
            <p
              className="hint-text hint-text--info"
              aria-disabled={isOptionsDisabled}
            >
              High (Default) balances visual fidelity and file size; Very High
              uses maximum palette/lossless aPNG or peak bitrate.
            </p>
          </div>

          <div className="input-group">
            <div className="checkbox-wrapper">
              <input
                type="checkbox"
                id="loop-animation"
                checked={loop}
                onChange={(e) => onLoopChange?.(e.target.checked)}
                disabled={isOptionsDisabled || !currentFormatInfo?.supportsLoop}
                title={loopDisabledTitle}
              />
              <label htmlFor="loop-animation" title={loopDisabledTitle}>
                Loop Animation
              </label>
            </div>
          </div>

          <div className="input-group">
            <label htmlFor="resolution">Resolution</label>
            <select
              id="resolution"
              value={effectivePreset}
              onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                onPresetChange(e.target.value as ResolutionPreset)
              }
              disabled={isOptionsDisabled || !originalDim.isDimensionsDetected}
            >
              <option value="original">Original Size</option>
              <option value="720p">720p (Fit)</option>
              <option value="1080p">1080p (Fit)</option>
            </select>
            {hasSource &&
              originalDim.isDimensionsDetected &&
              effectiveTargetDim && (
                <p
                  className="hint-text hint-text--info"
                  aria-disabled={isOptionsDisabled}
                >
                  Target resolution: {effectiveTargetDim.width} x{' '}
                  {effectiveTargetDim.height} px
                </p>
              )}
            {hasSource && !originalDim.isDimensionsDetected && (
              <p
                className="hint-text"
                aria-disabled={
                  isOptionsDisabled || !originalDim.isDimensionsDetected
                }
              >
                Warning: Could not detect input dimensions. Defaulting to{' '}
                {DEFAULT_FALLBACK_PRESET}.
              </p>
            )}
          </div>

          {effectivePreset === 'original' && (
            <div className="input-group">
              <label htmlFor="scale">Scale ({scale}x)</label>
              <input
                type="range"
                id="scale"
                min="1"
                max="4"
                step="0.5"
                value={scale}
                onChange={(e) => onScaleChange(parseFloat(e.target.value))}
                disabled={isOptionsDisabled}
              />
            </div>
          )}

          <div className="grid-3">
            <div className="input-group">
              <div className="duration-label-wrapper">
                <label htmlFor="duration">Dur. (s)</label>
                {detectedDuration !== undefined &&
                  detectedDuration > 0 &&
                  detectedDuration !== duration && (
                    <button
                      type="button"
                      className="reset-duration-btn"
                      onClick={() => onDurationChange(detectedDuration)}
                      disabled={isOptionsDisabled}
                      title={`Reset to detected duration (${detectedDuration}s)`}
                    >
                      ↺ Reset
                    </button>
                  )}
              </div>
              <input
                type="number"
                id="duration"
                className={hasLongDurationWarning ? 'input-warning' : ''}
                value={isNaN(duration) ? '' : duration}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  onDurationChange(isNaN(val) ? 0 : val);
                }}
                min={0.1}
                step={0.1}
                disabled={isOptionsDisabled}
              />
            </div>
            <div className="input-group">
              <label htmlFor="hold">Hold (s)</label>
              <input
                type="number"
                id="hold"
                className={hasLongDurationWarning ? 'input-warning' : ''}
                value={isNaN(hold) ? '' : hold}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  onHoldChange(isNaN(val) ? 0 : val);
                }}
                min={0}
                step={0.5}
                disabled={isOptionsDisabled}
              />
            </div>
            <div className="input-group">
              <label htmlFor="fps">FPS</label>
              <input
                type="number"
                id="fps"
                value={isNaN(fps) ? '' : fps}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  onFpsChange(isNaN(val) ? 0 : val);
                }}
                min={1}
                max={MAX_FPS}
                disabled={isOptionsDisabled}
              />
            </div>
          </div>
        </section>

        <section
          className={`config-section ${isOptionsDisabled ? 'is-locked' : ''}`}
          aria-disabled={isOptionsDisabled}
        >
          <StickyHeader as="h2" aria-disabled={isOptionsDisabled}>
            3. Canvas
          </StickyHeader>
          <div className="input-group">
            <div className="checkbox-wrapper">
              <input
                type="checkbox"
                id="transparent"
                checked={isTransparent}
                onChange={(e) => onIsTransparentChange(e.target.checked)}
                disabled={isOptionsDisabled || !supportsAlphaForCurrentFormat}
              />
              <label htmlFor="transparent">Transparent Background</label>
            </div>
            {!supportsAlphaForCurrentFormat && (
              <p
                className="hint-text hint-text--info"
                aria-disabled={isOptionsDisabled}
              >
                Transparency only supported for formats with alpha channel
                support.
              </p>
            )}
          </div>
          <div className="input-group">
            <label htmlFor="bg-color">
              {isEdgeMatteActive ? 'Edge Matte Color' : 'Background'}
            </label>
            <div className="color-picker-wrapper">
              <input
                type="color"
                id="bg-color"
                value={backgroundColor}
                onChange={(e) => onBackgroundColorChange(e.target.value)}
                disabled={isBackgroundDisabled}
              />
              <input
                type="text"
                value={backgroundColor}
                onChange={(e) => onBackgroundColorChange(e.target.value)}
                disabled={isBackgroundDisabled}
                className="color-text-input"
                aria-label="Background color hex code"
              />
            </div>
            <p
              className="hint-text hint-text--info"
              aria-disabled={isBackgroundDisabled}
            >
              {backgroundHintText}
            </p>
          </div>
          <div className="input-group">
            <label htmlFor="capture-method">Capture Method</label>
            <select
              id="capture-method"
              value={captureMethod}
              onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                onCaptureMethodChange(
                  e.target.value as 'optimal' | 'high-fidelity'
                )
              }
              disabled={isOptionsDisabled || !supportsCaptureMethod}
            >
              <option
                value="optimal"
                title="Bakes key animation properties into frames for faster rendering."
              >
                Optimal (Fast)
              </option>
              <option
                value="high-fidelity"
                title="Bakes all computed SVG and CSS properties into frames for maximum accuracy."
              >
                High Fidelity (Slow)
              </option>
            </select>
            <p
              className="hint-text hint-text--info"
              aria-disabled={isOptionsDisabled || !supportsCaptureMethod}
            >
              {!supportsCaptureMethod
                ? 'Capture Method only applies to SVG inputs.'
                : captureMethod === 'optimal'
                  ? 'Optimal (Fast): Bakes key animation properties into frames. Faster export for standard SVGs.'
                  : 'High Fidelity (Slow): Bakes all computed SVG and CSS properties into frames for maximum visual accuracy.'}
            </p>
          </div>
        </section>

        <section
          className={`config-section ${isOptionsDisabled ? 'is-locked' : ''}`}
          aria-disabled={isOptionsDisabled}
        >
          <StickyHeader as="h2" aria-disabled={isOptionsDisabled}>
            4. Metadata
          </StickyHeader>
          <div className="input-group">
            <label htmlFor="meta-title">Title</label>
            <input
              type="text"
              id="meta-title"
              value={metadata.title || ''}
              onChange={(e) =>
                onMetadataChange({ ...metadata, title: e.target.value })
              }
              disabled={
                isOptionsDisabled || !currentFormatInfo?.supportsMetadata
              }
              placeholder="Video title"
            />
          </div>
          <div className="input-group">
            <label htmlFor="meta-comment">Comment</label>
            <textarea
              id="meta-comment"
              value={metadata.comment || ''}
              onChange={(e) =>
                onMetadataChange({ ...metadata, comment: e.target.value })
              }
              disabled={
                isOptionsDisabled || !currentFormatInfo?.supportsMetadata
              }
              placeholder="Additional notes"
              rows={2}
              className="textarea-input"
            />
          </div>
        </section>

        {warnings.length > 0 && (
          <section
            ref={warningsSectionRef}
            id="studio-warnings"
            className={`config-section ${isRenderingOrSuccess ? 'is-locked' : ''}`}
            aria-disabled={isRenderingOrSuccess}
          >
            <StickyHeader as="h2" aria-disabled={isRenderingOrSuccess}>
              5. Warnings
            </StickyHeader>
            <div role="status" aria-label="Warnings">
              <ul className="config-warnings-list">
                {warnings.map((warning) => (
                  <li key={warning.id}>{warning.message}</li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>

      <StickyHeader
        as="div"
        className={`render-actions ${isRenderingOrSuccess ? 'is-locked' : ''}`.trim()}
      >
        {validationError && (
          <p className="validation-error" role="alert">
            {validationError}
          </p>
        )}
        <div className="render-actions-row">
          <Button
            variant="primary"
            className="render-export-btn"
            onClick={onStartRender}
            disabled={!hasSource || isRenderingOrSuccess || !!validationError}
          >
            {state.isRendering
              ? 'Processing...'
              : `Export ${format.toUpperCase()}`}
          </Button>
          {warnings.length > 0 && (
            <button
              type="button"
              className="render-warnings-jump-btn"
              onClick={scrollToWarnings}
              aria-label={`View ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'}`}
              title={`View ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'}`}
            >
              <FaExclamationTriangle size={14} aria-hidden="true" />
              <span>{warnings.length}</span>
            </button>
          )}
        </div>
      </StickyHeader>
    </aside>
  );
};
