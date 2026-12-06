import type { InputSource } from '@shared/inputFormats';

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
  isReady: () => boolean;
}
