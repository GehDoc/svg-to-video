import { BaseFormat, VideoEncoder } from '../types';
import {
  MediaBunnyEngine,
  type MediaBunnyEngineConfig,
  canEncodeWithMediaBunny,
} from '../engines/MediaBunnyEngine';

const WEBM_ENGINE_CONFIG: MediaBunnyEngineConfig = {
  container: 'webm',
};

/** WebM container format backed by MediaBunnyEngine in Web Studio. */
export class WebmFormat extends BaseFormat {
  constructor() {
    super('webm');
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEngine(WEBM_ENGINE_CONFIG);
  }

  override async isSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return canEncodeWithMediaBunny(WEBM_ENGINE_CONFIG, resolution, false);
  }

  override async isAlphaSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return canEncodeWithMediaBunny(WEBM_ENGINE_CONFIG, resolution, true);
  }
}
