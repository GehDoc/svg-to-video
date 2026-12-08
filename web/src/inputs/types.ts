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

export interface SamplePreviewProps {
  data: InputData;
  formatId?: string;
  isPlaying: boolean;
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
