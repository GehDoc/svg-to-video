import { BaseFormat, VideoEncoder } from '../types';
import {
  MediaBunnyEngine,
  type MediaBunnyEngineConfig,
  canEncodeWithMediaBunny,
} from '../engines/MediaBunnyEngine';

const MOV_ENGINE_CONFIG: MediaBunnyEngineConfig = {
  container: 'mov',
  // IsobmffMuxer only stores alpha channels for Apple ProRes 4444 ('ap4h'/'ap4x').
  alphaCodecs: ['prores'],
};

/** QuickTime (MOV) container format backed by MediaBunnyEngine in Web Studio. */
export class MovFormat extends BaseFormat {
  constructor() {
    super('mov');
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEngine(MOV_ENGINE_CONFIG);
  }

  override async isSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return canEncodeWithMediaBunny(MOV_ENGINE_CONFIG, resolution, false);
  }

  override async isAlphaSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return canEncodeWithMediaBunny(MOV_ENGINE_CONFIG, resolution, true);
  }
}
