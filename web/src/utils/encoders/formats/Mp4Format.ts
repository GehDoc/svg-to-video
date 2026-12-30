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

const MP4_ENGINE_CONFIG: MediaBunnyEngineConfig = {
  container: 'mp4',
  alphaCodecs: [],
};

/** MP4 container format backed by MediaBunnyEngine in Web Studio. */
export class Mp4Format extends BaseFormat {
  constructor() {
    super('mp4');
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEngine(MP4_ENGINE_CONFIG);
  }

  override async isSupported(probe: VideoFormatProbeOptions): Promise<boolean> {
    return canEncodeWithMediaBunny(MP4_ENGINE_CONFIG, probe, false);
  }
}
