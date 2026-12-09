import type { ComponentType, Ref } from 'react';
import type { InputData, InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../types/renderer';

export interface MonitorViewportProps {
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  isRendering?: boolean;
  ref?: Ref<AnimationRendererHandle>;
}

/**
 * Trust-boundary contract: `SamplePreview` components render ONLY static,
 * build-time-bundled `SAMPLES` presets. Untrusted user uploads MUST route
 * through `MonitorViewport` (`SvgRenderer` `<iframe sandbox="allow-scripts">`
 * or `LottieRenderer`).
 */
export interface SamplePreviewProps {
  data: InputData;
  formatId?: string;
  isPlaying: boolean;
  isTransparent?: boolean;
}

/**
 * Web Studio UI adapter contract for a live-previewable input format.
 * Kept in `web/src/inputs/` so `@shared/inputFormats` remains React/DOM-free
 * for Node CLI/MCP distribution.
 */
export interface WebInputAdapter {
  readonly formatId: string;
  readonly testId: string;
  readonly badgeLabel: string;
  readonly MonitorViewport: ComponentType<MonitorViewportProps>;
  readonly SamplePreview: ComponentType<SamplePreviewProps>;
}
