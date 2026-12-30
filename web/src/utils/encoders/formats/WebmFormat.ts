import {
  BaseFormat,
  VideoEncoder,
  type VideoFormatProbeOptions,
} from '../types';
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

  override async isSupported(probe: VideoFormatProbeOptions): Promise<boolean> {
    return canEncodeWithMediaBunny(WEBM_ENGINE_CONFIG, probe, false);
  }

  override async isAlphaSupported(
    probe: VideoFormatProbeOptions
  ): Promise<boolean> {
    return canEncodeWithMediaBunny(WEBM_ENGINE_CONFIG, probe, true);
  }
}
