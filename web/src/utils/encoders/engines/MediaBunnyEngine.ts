import * as Mediabunny from 'mediabunny';
import type { VideoEncoder, EncoderOptions, EncoderCanvas } from '../types';
import { mergeMetadataComments } from '@shared/metadata';
import type { VideoMetadata } from '@shared/metadata';
import pkg from '../../../../../package.json';

export type MediaBunnyContainer = 'mp4' | 'webm' | 'mkv' | 'mov';

export type MediaBunnyCodec = 'avc' | 'hevc' | 'vp9' | 'av1' | 'vp8' | 'prores';

export interface MediaBunnyEngineConfig {
  readonly container: MediaBunnyContainer;
  /** Container codecs safe for alpha muxing; defaults to all container codecs when omitted. */
  readonly alphaCodecs?: readonly MediaBunnyCodec[];
}

const CONTAINER_OUTPUT_FACTORIES: Record<
  MediaBunnyContainer,
  () => Mediabunny.OutputFormat
> = {
  mp4: () => new Mediabunny.Mp4OutputFormat(),
  webm: () => new Mediabunny.WebMOutputFormat(),
  mkv: () => new Mediabunny.MkvOutputFormat(),
  mov: () => new Mediabunny.MovOutputFormat(),
};

function selectCandidateCodecs(
  outputFormat: Mediabunny.OutputFormat,
  isTransparent: boolean,
  alphaCodecs?: readonly MediaBunnyCodec[]
): Mediabunny.VideoCodec[] {
  const supported = outputFormat.getSupportedVideoCodecs();
  if (!isTransparent || !alphaCodecs) {
    return supported;
  }
  const allowed = new Set<string>(alphaCodecs);
  return supported.filter((codec) => allowed.has(codec));
}

async function resolveEncodableCodec(
  config: MediaBunnyEngineConfig,
  resolution: { width: number; height: number },
  isTransparent: boolean
): Promise<{
  outputFormat: Mediabunny.OutputFormat;
  videoCodec: Mediabunny.VideoCodec | null;
}> {
  const createOutputFormat = CONTAINER_OUTPUT_FACTORIES[config.container];
  const outputFormat = createOutputFormat();
  const candidateCodecs = selectCandidateCodecs(
    outputFormat,
    isTransparent,
    config.alphaCodecs
  );
  if (candidateCodecs.length === 0) {
    return { outputFormat, videoCodec: null };
  }
  const videoCodec = await Mediabunny.getFirstEncodableVideoCodec(
    candidateCodecs,
    resolution
  );
  return { outputFormat, videoCodec };
}

/**
 * Probes whether Mediabunny can encode video for the given container and resolution
 * (optionally constrained to alpha-capable codecs) in the current browser environment.
 */
export async function canEncodeWithMediaBunny(
  config: MediaBunnyEngineConfig,
  resolution: { width: number; height: number },
  isTransparent = false
): Promise<boolean> {
  try {
    const { videoCodec } = await resolveEncodableCodec(
      config,
      resolution,
      isTransparent
    );
    return !!videoCodec;
  } catch {
    return false;
  }
}

/**
 * Anti-corruption VideoEncoder adapter encapsulating all Mediabunny output,
 * codec selection, and WebCodecs muxing details.
 */
export class MediaBunnyEngine implements VideoEncoder {
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private target: Mediabunny.BufferTarget | null = null;
  private output: Mediabunny.Output | null = null;
  private source: Mediabunny.CanvasSource | null = null;

  constructor(private readonly config: MediaBunnyEngineConfig) {}

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    const { outputFormat, videoCodec } = await resolveEncodableCodec(
      this.config,
      { width: options.width, height: options.height },
      options.isTransparent
    );

    if (!videoCodec) {
      throw new Error(
        options.isTransparent
          ? 'No supported transparent video codec found for this format and resolution.'
          : 'No supported video codec found.'
      );
    }

    this.options = options;
    this.canvas = canvas;

    this.target = new Mediabunny.BufferTarget();
    this.output = new Mediabunny.Output({
      format: outputFormat,
      target: this.target,
    });

    const metadata: VideoMetadata = {};
    if (options.metadata?.title?.trim()) {
      metadata.title = options.metadata.title.trim();
    }
    metadata.comment = mergeMetadataComments(
      options.metadata?.comment?.trim(),
      pkg.version,
      options.sourceLabel
    );
    this.output.setMetadataTags(metadata);

    this.source = new Mediabunny.CanvasSource(canvas, {
      codec: videoCodec,
      bitrate: Mediabunny.QUALITY_HIGH,
      alpha: options.isTransparent ? 'keep' : 'discard',
    });
    this.output.addVideoTrack(this.source);

    try {
      await this.output.start();
    } catch (err) {
      this.cancel();
      throw err;
    }
  }

  async addFrame(timestampMs: number, durationMs: number): Promise<void> {
    if (!this.source) return;
    // MediaBunny expects seconds
    await this.source.add(timestampMs / 1000, durationMs / 1000);
  }

  async finalize(): Promise<Blob> {
    if (!this.output || !this.target || !this.options) {
      throw new Error('Encoder not initialized');
    }

    const mimeType = this.options.mimeType;

    try {
      await this.output.finalize();
      const resultBuffer = this.target.buffer;
      if (!resultBuffer) throw new Error('Output buffer is empty');

      return new Blob([resultBuffer], {
        type: mimeType,
      });
    } finally {
      this.output = null;
      this.target = null;
      this.source = null;
      this.canvas = null;
      this.options = null;
    }
  }

  cancel(): void {
    void this.output?.cancel().catch(() => {});
    this.output = null;
    this.target = null;
    this.source = null;
    this.canvas = null;
    this.options = null;
  }

  get needsColorKeying(): boolean {
    return false;
  }
}
