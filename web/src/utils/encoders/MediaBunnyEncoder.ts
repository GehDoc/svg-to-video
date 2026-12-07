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

export class MediaBunnyEncoder implements VideoEncoder {
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private target: Mediabunny.BufferTarget | null = null;
  private output: Mediabunny.Output | null = null;
  private source: Mediabunny.CanvasSource | null = null;

  constructor(private outputFormat: Mediabunny.OutputFormat) {}

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    this.options = options;
    this.canvas = canvas;

    const videoCodec = await Mediabunny.getFirstEncodableVideoCodec(
      this.outputFormat.getSupportedVideoCodecs(),
      {
        width: options.width,
        height: options.height,
      }
    );

    if (!videoCodec) {
      throw new Error('No supported video codec found.');
    }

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
  constructor(
    id: string,
    private OutputFormatClass: new () => Mediabunny.OutputFormat
  ) {
    super(id);
  }

  createEncoder(): VideoEncoder {
    return new MediaBunnyEncoder(new this.OutputFormatClass());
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
  new MediaBunnyFormat('mkv', Mediabunny.MkvOutputFormat),
  new MediaBunnyFormat('mov', Mediabunny.MovOutputFormat),
];
