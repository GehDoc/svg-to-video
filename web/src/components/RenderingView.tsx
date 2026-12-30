import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';
import { RendererMonitor } from './RendererMonitor';
import { ProgressOverlay } from './ProgressOverlay';
import { MetaDisplay } from './MetaDisplay';
import { ErrorView } from './ErrorView';
import { type RenderState } from '../hooks/useRenderer';
import type { RenderWarningItem } from '../utils/renderWarnings';
import './RenderingView.scss';

interface RenderingViewProps {
  state: RenderState;
  inputSource: InputSource | null;
  originalDim: { width: number; height: number };
  targetDim: { width: number; height: number };
  rendererRef: React.RefObject<AnimationRendererHandle | null>;
  backgroundColor: string;
  isTransparent: boolean;
  onCancel: () => void;
  onClearError: () => void;
  warnings: readonly RenderWarningItem[];
}

export const RenderingView = ({
  state,
  inputSource,
  originalDim,
  targetDim,
  rendererRef,
  backgroundColor,
  isTransparent,
  onCancel,
  onClearError,
  warnings,
}: RenderingViewProps) => {
  const isError = state.status.startsWith('Error:');

  return (
    <div className="rendering-view">
      {isError ? (
        <ErrorView
          message={state.status}
          detail={state.errorDetail}
          onClose={onClearError}
        />
      ) : (
        <>
          <RendererMonitor
            rendererRef={rendererRef}
            inputSource={inputSource}
            width={targetDim.width}
            height={targetDim.height}
            backgroundColor={backgroundColor}
            isTransparent={isTransparent}
            isRendering={state.isRendering}
          />

          <ProgressOverlay
            status={state.isRendering ? state.status : 'Ready to Export'}
            progress={state.isRendering ? state.progress : undefined}
            onCancel={state.isRendering ? onCancel : undefined}
            warnings={warnings}
          >
            <MetaDisplay
              meta={state.meta}
              dimensions={{
                width: originalDim.width,
                height: originalDim.height,
                targetWidth: targetDim.width,
                targetHeight: targetDim.height,
              }}
            />
          </ProgressOverlay>
        </>
      )}
    </div>
  );
};
