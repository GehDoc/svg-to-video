import * as Mediabunny from 'mediabunny';
import {
  VideoEncoder,
  EncoderOptions,
  BaseFormat,
  BaseFormatOverrides,
  EncoderCanvas,
} from './types';
import { mergeMetadataComments } from '@shared/metadata';
import type { VideoMetadata } from '@shared/metadata';
import pkg from '../../../../package.json';

export interface MediaBunnyEncoderOptions {
  readonly supportsAlpha?: boolean;
  readonly transparentCodecs?: readonly Mediabunny.VideoCodec[];
}

export interface MediaBunnyFormatOptions
  extends BaseFormatOverrides, MediaBunnyEncoderOptions {}

export class MediaBunnyEncoder implements VideoEncoder {
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private target: Mediabunny.BufferTarget | null = null;
  private output: Mediabunny.Output | null = null;
  private source: Mediabunny.CanvasSource | null = null;
  private readonly supportsAlpha: boolean;
  private readonly transparentCodecs?: readonly Mediabunny.VideoCodec[];

  constructor(
    private outputFormat: Mediabunny.OutputFormat,
    encoderOptions: MediaBunnyEncoderOptions = {}
  ) {
    this.supportsAlpha = encoderOptions.supportsAlpha ?? true;
    this.transparentCodecs = encoderOptions.transparentCodecs;
  }

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    if (options.isTransparent && !this.supportsAlpha) {
      throw new Error(
        `Format "${options.format}" does not support alpha transparency in this encoder.`
      );
    }

    const supportedCodecs = this.outputFormat.getSupportedVideoCodecs();
    const candidateCodecs =
      options.isTransparent && this.transparentCodecs
        ? supportedCodecs.filter((codec) =>
            this.transparentCodecs!.includes(codec)
          )
        : supportedCodecs;

    if (candidateCodecs.length === 0) {
      throw new Error(
        options.isTransparent && this.transparentCodecs
          ? 'No supported transparent video codec found for this format and resolution.'
          : 'No supported video codec found.'
      );
    }

    const videoCodec = await Mediabunny.getFirstEncodableVideoCodec(
      candidateCodecs,
      {
        width: options.width,
        height: options.height,
      }
    );

    if (!videoCodec) {
      throw new Error(
        options.isTransparent && this.transparentCodecs
          ? 'No supported transparent video codec found for this format and resolution.'
          : 'No supported video codec found.'
      );
    }

    this.options = options;
    this.canvas = canvas;

    this.target = new Mediabunny.BufferTarget();
    this.output = new Mediabunny.Output({
      format: this.outputFormat,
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
      codec: videoCodec as Mediabunny.VideoCodec,
      bitrate: Mediabunny.QUALITY_HIGH,
      alpha: options.isTransparent ? 'keep' : 'discard',
    });
    this.output.addVideoTrack(this.source);

    await this.output.start();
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

export class MediaBunnyFormat extends BaseFormat {
  private readonly transparentCodecs?: readonly Mediabunny.VideoCodec[];

  constructor(
    id: string,
    private OutputFormatClass: new () => Mediabunny.OutputFormat,
    options: MediaBunnyFormatOptions = {}
  ) {
    super(id, {
      supportsAlpha: options.supportsAlpha,
      alphaUnsupportedReason: options.alphaUnsupportedReason,
    });
    this.transparentCodecs = options.transparentCodecs;
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEncoder(new this.OutputFormatClass(), {
      supportsAlpha: this.supportsAlpha,
      transparentCodecs: this.transparentCodecs,
    });
  }

  override async isSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    try {
      const instance = new this.OutputFormatClass();
      const codecs = instance.getSupportedVideoCodecs();
      const bestCodec = await Mediabunny.getFirstEncodableVideoCodec(
        codecs,
        resolution
      );
      return !!bestCodec;
    } catch {
      return false;
    }
  }
}

export const MEDIABUNNY_FORMATS = [
  new MediaBunnyFormat('mp4', Mediabunny.Mp4OutputFormat),
  new MediaBunnyFormat('webm', Mediabunny.WebMOutputFormat),
  new MediaBunnyFormat('mkv', Mediabunny.MkvOutputFormat, {
    transparentCodecs: ['vp9', 'av1', 'vp8'],
  }),
  new MediaBunnyFormat('mov', Mediabunny.MovOutputFormat, {
    supportsAlpha: false,
    alphaUnsupportedReason:
      'Transparent MOV requires PNG or ProRes 4444 encoding and is available via CLI/MCP; Web Studio exports opaque MOV.',
  }),
];
