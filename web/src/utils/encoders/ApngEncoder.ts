import UPNG from 'upng-js';
import {
  VideoEncoder,
  EncoderOptions,
  BaseFormat,
  EncoderCanvas,
  EncoderCanvasContext,
} from './types';
import {
  injectApngMetadata as sharedInjectApngMetadata,
  setApngNumPlays as sharedSetApngNumPlays,
} from '@shared/apngMetadataInjector';
import pkg from '../../../../package.json';

export interface EncoderFrame {
  data: Uint8Array<ArrayBuffer>; // RGBA
  delay: number; // in milliseconds
}

export class ApngEncoder implements VideoEncoder {
  private frames: EncoderFrame[] = [];
  private options: EncoderOptions | null = null;
  private canvas: EncoderCanvas | null = null;
  private ctx: EncoderCanvasContext | null = null;

  async init(options: EncoderOptions, canvas: EncoderCanvas): Promise<void> {
    this.options = options;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', {
      alpha: options.isTransparent,
    }) as EncoderCanvasContext | null;
    if (!this.ctx) {
      throw new Error('Could not get 2D context');
    }
    this.frames = [];
  }

  async addFrame(_timestampMs: number, durationMs: number): Promise<void> {
    if (!this.ctx || !this.options) return;

    const { width, height } = this.options;
    const imageData = this.ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const expectedBytes = width * height * 4;

    const exactBuffer: ArrayBuffer =
      data.buffer instanceof ArrayBuffer &&
      data.byteOffset === 0 &&
      data.byteLength === expectedBytes &&
      data.buffer.byteLength === expectedBytes
        ? data.buffer
        : new Uint8Array(data).buffer;

    this.frames.push({
      data: new Uint8Array(exactBuffer),
      delay: durationMs,
    });
  }

  async finalize(): Promise<Blob> {
    if (!this.options) throw new Error('Encoder not initialized');
    if (this.frames.length === 0) throw new Error('No frames added');

    const { width, height, mimeType, metadata, loop, sourceLabel } =
      this.options;

    let buffer: Uint8Array<ArrayBuffer>;
    try {
      const buffers = this.frames.map((f) => f.data.buffer);
      const delays = this.frames.map((f) => f.delay);

      // UPNG.encode expects an array of ArrayBuffers (one per frame)
      buffer = new Uint8Array(UPNG.encode(buffers, width, height, 0, delays));
    } finally {
      this.frames = [];
      this.canvas = null;
      this.ctx = null;
      this.options = null;
    }

    if (loop === false) {
      buffer = setApngNumPlays(buffer, 1);
    }

    if (metadata) {
      buffer = injectApngMetadata(buffer, metadata, sourceLabel);
    }

    return new Blob([buffer], { type: mimeType });
  }

  cancel(): void {
    this.frames = [];
    this.canvas = null;
    this.ctx = null;
    this.options = null;
  }

  get needsColorKeying(): boolean {
    return false;
  }
}
export function injectApngMetadata(
  buffer: Uint8Array<ArrayBuffer>,
  metadata?: EncoderOptions['metadata'],
  sourceLabel?: string
): Uint8Array<ArrayBuffer> {
  return sharedInjectApngMetadata(buffer, metadata, pkg.version, sourceLabel);
}

export function setApngNumPlays(
  buffer: Uint8Array<ArrayBuffer>,
  numPlays: number
): Uint8Array<ArrayBuffer> {
  return sharedSetApngNumPlays(buffer, numPlays);
}

export class ApngFormat extends BaseFormat {
  constructor() {
    super('apng');
  }

  createEncoder(): VideoEncoder {
    return new ApngEncoder();
  }
}
