import * as Mediabunny from 'mediabunny';
import {
  resolveVideoQuality,
  type VideoEncoder,
  type EncoderOptions,
  type EncoderCanvas,
  type VideoQualityPreset,
} from '../types';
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

const DEFAULT_SRGB_BT709_COLOR_SPACE: VideoColorSpaceInit = {
  primaries: 'bt709',
  transfer: 'iec61966-2-1',
  matrix: 'bt709',
  fullRange: true,
};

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

/**
 * Fills only missing/null colorimetry fields on WebCodecs decoder metadata so
 * container muxers write explicit colorimetry without overwriting populated
 * encoder values (e.g., if a browser/hardware encoder selected BT.601).
 */
export function pinMissingDecoderColorSpace(
  meta: EncodedVideoChunkMetadata | undefined
): void {
  if (!meta?.decoderConfig) return;
  const existing = meta.decoderConfig.colorSpace;
  if (
    existing &&
    existing.primaries != null &&
    existing.transfer != null &&
    existing.matrix != null &&
    existing.fullRange != null
  ) {
    return;
  }

  const completed: VideoColorSpaceInit = {
    primaries: existing?.primaries ?? DEFAULT_SRGB_BT709_COLOR_SPACE.primaries,
    transfer: existing?.transfer ?? DEFAULT_SRGB_BT709_COLOR_SPACE.transfer,
    matrix: existing?.matrix ?? DEFAULT_SRGB_BT709_COLOR_SPACE.matrix,
    fullRange: existing?.fullRange ?? DEFAULT_SRGB_BT709_COLOR_SPACE.fullRange,
  };

  try {
    meta.decoderConfig.colorSpace = completed;
  } catch {
    // Some WebCodecs implementations freeze decoderConfig; clone defensively if possible.
    try {
      meta.decoderConfig = {
        ...meta.decoderConfig,
        colorSpace: completed,
      };
    } catch {
      // Ignore if meta itself is non-writable
    }
  }
}

async function probeCodecSupport(
  codec: Mediabunny.VideoCodec,
  resolution: { width: number; height: number },
  quality: Mediabunny.Quality,
  isTransparent: boolean
): Promise<{ supported: boolean; supportsContentHint: boolean }> {
  const baseProbeOptions = {
    width: resolution.width,
    height: resolution.height,
    quality,
    ...(isTransparent ? { latencyMode: 'quality' as const } : {}),
  };

  try {
    if (
      await Mediabunny.canEncodeVideo(codec, {
        ...baseProbeOptions,
        contentHint: 'detail',
      })
    ) {
      return { supported: true, supportsContentHint: true };
    }
  } catch {
    // Fall back to probing without contentHint if rejected by the browser
  }

  try {
    if (await Mediabunny.canEncodeVideo(codec, baseProbeOptions)) {
      return { supported: true, supportsContentHint: false };
    }
  } catch {
    return { supported: false, supportsContentHint: false };
  }

  return { supported: false, supportsContentHint: false };
}

async function resolveEncodableCodec(
  config: MediaBunnyEngineConfig,
  resolution: { width: number; height: number },
  isTransparent: boolean,
  qualityPreset: VideoQualityPreset = 'high'
): Promise<{
  outputFormat: Mediabunny.OutputFormat;
  videoCodec: Mediabunny.VideoCodec | null;
  supportsContentHint: boolean;
}> {
  const createOutputFormat = CONTAINER_OUTPUT_FACTORIES[config.container];
  const outputFormat = createOutputFormat();
  const candidateCodecs = selectCandidateCodecs(
    outputFormat,
    isTransparent,
    config.alphaCodecs
  );
  if (candidateCodecs.length === 0) {
    return {
      outputFormat,
      videoCodec: null,
      supportsContentHint: false,
    };
  }

  const quality = new Mediabunny.Quality(qualityPreset);
  for (const codec of candidateCodecs) {
    const { supported, supportsContentHint } = await probeCodecSupport(
      codec,
      resolution,
      quality,
      isTransparent
    );
    if (supported) {
      return { outputFormat, videoCodec: codec, supportsContentHint };
    }
  }

  return {
    outputFormat,
    videoCodec: null,
    supportsContentHint: false,
  };
}

/**
 * Probes whether Mediabunny can encode video for the given container and resolution
 * (optionally constrained to alpha-capable codecs) in the current browser environment.
 */
export async function canEncodeWithMediaBunny(
  config: MediaBunnyEngineConfig,
  resolution: { width: number; height: number },
  isTransparent = false,
  qualityPreset: VideoQualityPreset = 'high'
): Promise<boolean> {
  try {
    const { videoCodec } = await resolveEncodableCodec(
      config,
      resolution,
      isTransparent,
      qualityPreset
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
    const qualityPreset = resolveVideoQuality(options.quality);
    const { outputFormat, videoCodec, supportsContentHint } =
      await resolveEncodableCodec(
        this.config,
        { width: options.width, height: options.height },
        options.isTransparent,
        qualityPreset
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
      quality: new Mediabunny.Quality(qualityPreset),
      alpha: options.isTransparent ? 'keep' : 'discard',
      ...(supportsContentHint ? { contentHint: 'detail' } : {}),
      onEncodedPacket: (_packet, meta) => {
        pinMissingDecoderColorSpace(meta);
      },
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
