import * as Mediabunny from 'mediabunny';
import {
  resolveVideoQuality,
  type VideoEncoder,
  type EncoderOptions,
  type EncoderCanvas,
  type VideoFormatProbeOptions,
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

const DEFAULT_SRGB_COLOR_SPACE: VideoColorSpaceInit = {
  primaries: 'bt709',
  transfer: 'iec61966-2-1',
  matrix: 'bt709',
  fullRange: true,
};

function fillMissingColorSpace(
  meta: EncodedVideoChunkMetadata | undefined
): void {
  const decoderConfig = meta?.decoderConfig;
  if (!decoderConfig || typeof decoderConfig !== 'object') {
    return;
  }

  const existing = decoderConfig.colorSpace;
  if (
    existing?.primaries != null &&
    existing.transfer != null &&
    existing.matrix != null &&
    existing.fullRange != null
  ) {
    return;
  }

  const mergedColorSpace: VideoColorSpaceInit = {
    primaries: existing?.primaries ?? DEFAULT_SRGB_COLOR_SPACE.primaries,
    transfer: existing?.transfer ?? DEFAULT_SRGB_COLOR_SPACE.transfer,
    matrix: existing?.matrix ?? DEFAULT_SRGB_COLOR_SPACE.matrix,
    fullRange: existing?.fullRange ?? DEFAULT_SRGB_COLOR_SPACE.fullRange,
  };

  try {
    decoderConfig.colorSpace = mergedColorSpace;
  } catch {
    try {
      meta.decoderConfig = {
        ...decoderConfig,
        colorSpace: mergedColorSpace,
      };
    } catch {
      // Ignore frozen or read-only metadata objects emitted by strict drivers
    }
  }
}

async function canEncodeCodec(
  codec: Mediabunny.VideoCodec,
  probeOptions: {
    width: number;
    height: number;
    quality: Mediabunny.Quality;
    frameRate?: number;
    latencyMode?: 'quality';
  }
): Promise<{ supported: boolean; supportsContentHint: boolean }> {
  try {
    if (
      await Mediabunny.canEncodeVideo(codec, {
        ...probeOptions,
        contentHint: 'detail',
      })
    ) {
      return { supported: true, supportsContentHint: true };
    }
  } catch (err) {
    if (!(err instanceof TypeError)) {
      throw err;
    }
  }

  const supported = await Mediabunny.canEncodeVideo(codec, probeOptions);
  return { supported, supportsContentHint: false };
}

async function resolveEncodableCodec(
  config: MediaBunnyEngineConfig,
  probe: VideoFormatProbeOptions,
  isTransparent: boolean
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

  const probeOptions = {
    width: probe.width,
    height: probe.height,
    quality: new Mediabunny.Quality(resolveVideoQuality(probe.quality)),
    ...(Number.isFinite(probe.frameRate) && probe.frameRate! > 0
      ? { frameRate: probe.frameRate }
      : {}),
    ...(isTransparent ? { latencyMode: 'quality' as const } : {}),
  };

  for (const codec of candidateCodecs) {
    const result = await canEncodeCodec(codec, probeOptions);
    if (result.supported) {
      return {
        outputFormat,
        videoCodec: codec,
        supportsContentHint: result.supportsContentHint,
      };
    }
  }

  return {
    outputFormat,
    videoCodec: null,
    supportsContentHint: false,
  };
}

/**
 * Probes whether Mediabunny can encode video for the given container, resolution,
 * quality preset, and optional framerate (optionally constrained to alpha-capable codecs).
 */
export async function canEncodeWithMediaBunny(
  config: MediaBunnyEngineConfig,
  probe: VideoFormatProbeOptions,
  isTransparent = false
): Promise<boolean> {
  try {
    const { videoCodec } = await resolveEncodableCodec(
      config,
      probe,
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
    const quality = resolveVideoQuality(options.quality);
    const { outputFormat, videoCodec, supportsContentHint } =
      await resolveEncodableCodec(
        this.config,
        {
          width: options.width,
          height: options.height,
          quality,
          frameRate: options.fps,
        },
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

    const baseSourceOptions: Mediabunny.VideoEncodingConfig = {
      codec: videoCodec,
      quality: new Mediabunny.Quality(quality),
      alpha: options.isTransparent ? 'keep' : 'discard',
      ...(options.isTransparent ? { latencyMode: 'quality' as const } : {}),
      onEncodedPacket: (_packet, meta) => {
        fillMissingColorSpace(meta);
      },
    };

    try {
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

      if (supportsContentHint) {
        try {
          this.source = new Mediabunny.CanvasSource(canvas, {
            ...baseSourceOptions,
            contentHint: 'detail',
          });
        } catch (err) {
          if (!(err instanceof TypeError)) {
            throw err;
          }
          this.source = new Mediabunny.CanvasSource(canvas, baseSourceOptions);
        }
      } else {
        this.source = new Mediabunny.CanvasSource(canvas, baseSourceOptions);
      }

      this.output.addVideoTrack(
        this.source,
        Number.isFinite(options.fps) && options.fps > 0
          ? { frameRate: options.fps }
          : undefined
      );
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
