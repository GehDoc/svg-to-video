import { type CSSProperties, type RefObject } from 'react';
import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';
import { getWebInputAdapter } from '../inputs/registry';
import './RendererMonitor.scss';

export interface RendererMonitorProps {
  rendererRef: RefObject<AnimationRendererHandle | null>;
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  backgroundColor?: string;
  isTransparent?: boolean;
  isRendering?: boolean;
}

export const RendererMonitor = ({
  rendererRef,
  inputSource,
  width,
  height,
  backgroundColor,
  isTransparent,
  isRendering,
}: RendererMonitorProps) => {
  const formatId = inputSource?.formatId ?? 'svg';
  const adapter = getWebInputAdapter(formatId);

  if (!adapter) {
    return (
      <div className="monitor-wrapper" data-testid="unsupported-renderer">
        <p>Unsupported input format: {formatId}</p>
      </div>
    );
  }

  const resolvedWidth =
    typeof width === 'number' && Number.isFinite(width) && width > 0
      ? width
      : 0;
  const resolvedHeight =
    typeof height === 'number' && Number.isFinite(height) && height > 0
      ? height
      : 0;
  const hasDimensions = resolvedWidth > 0 && resolvedHeight > 0;
  const rawRatio = hasDimensions ? resolvedWidth / resolvedHeight : 1;
  const safeRatio = Number.isFinite(rawRatio) && rawRatio > 0 ? rawRatio : 1;
  const viewportStyle = {
    '--monitor-bg': backgroundColor || 'var(--bg)',
    '--monitor-w': `${hasDimensions ? resolvedWidth : 0}px`,
    '--monitor-h': `${hasDimensions ? resolvedHeight : 0}px`,
    '--monitor-aspect': hasDimensions
      ? `${resolvedWidth} / ${resolvedHeight}`
      : '1',
    '--monitor-ratio': `${safeRatio}`,
  } as CSSProperties;

  return (
    <div className="monitor-wrapper">
      <div className="renderer-monitor" data-testid={adapter.testId}>
        <p className="monitor-label">Live Monitor</p>
        <div
          className={`monitor-viewport ${isTransparent ? 'monitor-viewport--transparent' : ''}`.trim()}
          style={viewportStyle}
        >
          <adapter.MonitorViewport
            ref={rendererRef}
            inputSource={inputSource}
            width={width}
            height={height}
            isRendering={isRendering}
          />
        </div>
      </div>
    </div>
  );
};
