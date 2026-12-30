import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';
import { SuccessView } from './SuccessView';
import { RenderingView } from './RenderingView';
import { LandingView } from './LandingView';
import { type RenderState } from '../hooks/useRenderer';
import { type SamplePreset } from '../utils/samples';
import type { RenderWarningItem } from '../utils/renderWarnings';
import './MonitorPanel.scss';

interface MonitorPanelProps {
  inputSource: InputSource | null;
  renderedUrl: string | null;
  state: RenderState;
  fileName: string;
  fileSize: string | null;
  mimeType: string;
  format?: string;
  loop?: boolean;
  onDownload: () => void;
  onBack: () => void;
  originalDim: { width: number; height: number };
  targetDim: { width: number; height: number };
  rendererRef: React.RefObject<AnimationRendererHandle | null>;
  backgroundColor: string;
  isTransparent: boolean;
  onCancel: () => void;
  onClearError: () => void;
  onSelectSample?: (sample: SamplePreset) => void;
  warnings: readonly RenderWarningItem[];
}

export const MonitorPanel = ({
  inputSource,
  renderedUrl,
  state,
  fileName,
  fileSize,
  mimeType,
  format,
  loop,
  onDownload,
  onBack,
  originalDim,
  targetDim,
  rendererRef,
  backgroundColor,
  isTransparent,
  onCancel,
  onClearError,
  onSelectSample,
  warnings,
}: MonitorPanelProps) => {
  return (
    <section id="studio-monitor" className="monitor-panel">
      {renderedUrl ? (
        <SuccessView
          fileName={fileName}
          fileSize={fileSize}
          renderedUrl={renderedUrl}
          mimeType={mimeType}
          format={format}
          inputFormat={inputSource?.formatId ?? 'unknown'}
          isTransparent={isTransparent}
          loop={loop}
          onDownload={onDownload}
          onBack={onBack}
        />
      ) : inputSource || state.isRendering ? (
        <RenderingView
          state={state}
          inputSource={inputSource}
          originalDim={originalDim}
          targetDim={targetDim}
          rendererRef={rendererRef}
          backgroundColor={backgroundColor}
          isTransparent={isTransparent}
          onCancel={onCancel}
          onClearError={onClearError}
          warnings={warnings}
        />
      ) : (
        <LandingView onSelectSample={onSelectSample} />
      )}
    </section>
  );
};
