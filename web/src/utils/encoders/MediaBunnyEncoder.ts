import * as Mediabunny from 'mediabunny';
import {
  VideoEncoder,
  EncoderOptions,
  BaseFormat,
  EncoderCanvas,
} from './types';
import { mergeMetadataComments } from '@shared/metadata';
import type { VideoMetadata } from '@shared/metadata';
import pkg from '../../../../package.json';

export type MediaBunnyCodecSelector = (
  outputFormat: Mediabunny.OutputFormat,
  isTransparent: boolean
) => readonly Mediabunny.VideoCodec[];

export class MediaBunnyEncoder implements VideoEncoder {
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private target: Mediabunny.BufferTarget | null = null;
  private output: Mediabunny.Output | null = null;
  private source: Mediabunny.CanvasSource | null = null;

  constructor(
    private outputFormat: Mediabunny.OutputFormat,
    private selectVideoCodecs: MediaBunnyCodecSelector = (fmt) =>
      fmt.getSupportedVideoCodecs()
  ) {}

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    const candidateCodecs = this.selectVideoCodecs(
      this.outputFormat,
      options.isTransparent
    );

    const videoCodec =
      candidateCodecs.length > 0
        ? await Mediabunny.getFirstEncodableVideoCodec([...candidateCodecs], {
            width: options.width,
            height: options.height,
          })
        : null;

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

export abstract class MediaBunnyFormat extends BaseFormat {
  constructor(
    id: string,
    private OutputFormatClass: new () => Mediabunny.OutputFormat
  ) {
    super(id);
  }

  protected getVideoCodecs(
    outputFormat: Mediabunny.OutputFormat,
    _isTransparent: boolean
  ): readonly Mediabunny.VideoCodec[] {
    return outputFormat.getSupportedVideoCodecs();
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEncoder(
      new this.OutputFormatClass(),
      (outputFormat, isTransparent) =>
        this.getVideoCodecs(outputFormat, isTransparent)
    );
  }

  private async hasEncodableCodec(
    resolution: { width: number; height: number },
    isTransparent: boolean
  ): Promise<boolean> {
    try {
      const instance = new this.OutputFormatClass();
      const codecs = this.getVideoCodecs(instance, isTransparent);
      if (codecs.length === 0) return false;
      const bestCodec = await Mediabunny.getFirstEncodableVideoCodec(
        [...codecs],
        resolution
      );
      return !!bestCodec;
    } catch {
      return false;
    }
  }

  override async isSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    return this.hasEncodableCodec(resolution, false);
  }

  override async isAlphaSupported(resolution: {
    width: number;
    height: number;
  }): Promise<boolean> {
    if (!this.supportsAlpha) return false;
    return this.hasEncodableCodec(resolution, true);
  }
}

export class Mp4Format extends MediaBunnyFormat {
  constructor() {
    super('mp4', Mediabunny.Mp4OutputFormat);
  }

  protected override getVideoCodecs(
    outputFormat: Mediabunny.OutputFormat,
    isTransparent: boolean
  ): readonly Mediabunny.VideoCodec[] {
    return isTransparent ? [] : outputFormat.getSupportedVideoCodecs();
  }
}

export class WebmFormat extends MediaBunnyFormat {
  constructor() {
    super('webm', Mediabunny.WebMOutputFormat);
  }
}

const MKV_TRANSPARENT_CODECS: ReadonlySet<Mediabunny.VideoCodec> = new Set([
  'vp9',
  'av1',
  'vp8',
]);

export class MkvFormat extends MediaBunnyFormat {
  constructor() {
    super('mkv', Mediabunny.MkvOutputFormat);
  }

  protected override getVideoCodecs(
    outputFormat: Mediabunny.OutputFormat,
    isTransparent: boolean
  ): readonly Mediabunny.VideoCodec[] {
    const codecs = outputFormat.getSupportedVideoCodecs();
    return isTransparent
      ? codecs.filter((codec) => MKV_TRANSPARENT_CODECS.has(codec))
      : codecs;
  }
}

export class MovFormat extends MediaBunnyFormat {
  constructor() {
    super('mov', Mediabunny.MovOutputFormat);
  }

  protected override getVideoCodecs(
    outputFormat: Mediabunny.OutputFormat,
    isTransparent: boolean
  ): readonly Mediabunny.VideoCodec[] {
    const codecs = outputFormat.getSupportedVideoCodecs();
    // IsobmffMuxer only stores alpha channels for Apple ProRes 4444 ('ap4h'/'ap4x').
    return isTransparent
      ? codecs.filter((codec) => codec === 'prores')
      : codecs;
  }
}

export const MEDIABUNNY_FORMATS: MediaBunnyFormat[] = [
  new Mp4Format(),
  new WebmFormat(),
  new MkvFormat(),
  new MovFormat(),
];
