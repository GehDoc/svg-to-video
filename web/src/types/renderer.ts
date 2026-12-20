import type { InputSource } from '@shared/inputFormats';

export type CapturedFrame =
  | { kind: 'bitmap'; bitmap: ImageBitmap }
  | { kind: 'pixels'; width: number; height: number; buffer: ArrayBuffer };

export interface AnimationRendererHandle {
  loadSource: (
    source: InputSource,
    width: number,
    height: number
  ) => Promise<void>;
  seek: (timeMs: number) => Promise<void>;
  capture: (
    method: 'optimal' | 'high-fidelity',
    transparent: boolean
  ) => Promise<ImageBitmap>;
  captureFrame?: (
    method: 'optimal' | 'high-fidelity',
    transparent: boolean
  ) => Promise<CapturedFrame>;
  isReady: () => boolean;
}
