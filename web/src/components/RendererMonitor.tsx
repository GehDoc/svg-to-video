import { type RefObject } from 'react';
import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';
import SvgRenderer from './SvgRenderer';
import LottieRenderer from './LottieRenderer';

export const RendererMonitor = ({
  rendererRef,
  inputSource,
  width,
  height,
  backgroundColor,
  isTransparent,
  isRendering,
}: {
  rendererRef: RefObject<AnimationRendererHandle | null>;
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  backgroundColor?: string;
  isTransparent?: boolean;
  isRendering?: boolean;
}) => {
  const formatId = inputSource?.formatId;

  if (!inputSource || formatId === 'svg') {
    return (
      <div className="monitor-wrapper">
        <SvgRenderer
          ref={rendererRef}
          inputSource={inputSource}
          width={width}
          height={height}
          backgroundColor={backgroundColor}
          isTransparent={isTransparent}
          isRendering={isRendering}
        />
      </div>
    );
  }

  if (formatId === 'lottie-json') {
    return (
      <div className="monitor-wrapper">
        <LottieRenderer
          ref={rendererRef}
          inputSource={inputSource}
          width={width}
          height={height}
          backgroundColor={backgroundColor}
          isTransparent={isTransparent}
          isRendering={isRendering}
        />
      </div>
    );
  }

  return (
    <div className="monitor-wrapper" data-testid="unsupported-renderer">
      <p>Unsupported input format: {formatId}</p>
    </div>
  );
};
