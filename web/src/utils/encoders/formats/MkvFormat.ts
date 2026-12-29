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

const MKV_ENGINE_CONFIG: MediaBunnyEngineConfig = {
  container: 'mkv',
  // Standard Matroska alpha interoperability requires VP9/AV1/VP8 rather than H.264.
  alphaCodecs: ['vp9', 'av1', 'vp8'],
};

/** Matroska (MKV) container format backed by MediaBunnyEngine in Web Studio. */
export class MkvFormat extends BaseFormat {
  constructor() {
    super('mkv');
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEngine(MKV_ENGINE_CONFIG);
  }

  override async isSupported(probe: VideoFormatProbeOptions): Promise<boolean> {
    return canEncodeWithMediaBunny(MKV_ENGINE_CONFIG, probe, false);
  }

  override async isAlphaSupported(
    probe: VideoFormatProbeOptions
  ): Promise<boolean> {
    return canEncodeWithMediaBunny(MKV_ENGINE_CONFIG, probe, true);
  }
}
