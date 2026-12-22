import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  MediaBunnyEngine,
  canEncodeWithMediaBunny,
  pinMissingDecoderColorSpace,
} from './MediaBunnyEngine';
import type { EncoderCanvas, EncoderOptions } from '../types';

const mockCanEncodeVideo = vi.fn();
const mockOutputStart = vi.fn().mockResolvedValue(undefined);
const mockOutputFinalize = vi.fn().mockResolvedValue(undefined);
const mockOutputCancel = vi.fn().mockResolvedValue(undefined);
const mockSetMetadataTags = vi.fn();
const mockAddVideoTrack = vi.fn();
const mockCanvasSourceAdd = vi.fn().mockResolvedValue(undefined);
let lastCanvasSourceOptions: Record<string, unknown> | null = null;

vi.mock('mediabunny', () => {
  class MockQuality {
    constructor(public readonly level: unknown) {}
  }
  class MockOutputFormat {
    getSupportedVideoCodecs() {
      return ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'];
    }
  }
  class MockBufferTarget {
    buffer = new ArrayBuffer(8);
  }
  class MockOutput {
    setMetadataTags = mockSetMetadataTags;
    addVideoTrack = mockAddVideoTrack;
    start = mockOutputStart;
    finalize = mockOutputFinalize;
    cancel = mockOutputCancel;
  }
  class MockCanvasSource {
    add = mockCanvasSourceAdd;
    constructor(_canvas: unknown, options: Record<string, unknown>) {
      lastCanvasSourceOptions = options;
    }
  }
  return {
    Mp4OutputFormat: class extends MockOutputFormat {},
    WebMOutputFormat: class extends MockOutputFormat {
      override getSupportedVideoCodecs() {
        return ['vp8', 'vp9', 'av1'];
      }
    },
    MkvOutputFormat: class extends MockOutputFormat {},
    MovOutputFormat: class extends MockOutputFormat {},
    BufferTarget: MockBufferTarget,
    Output: MockOutput,
    CanvasSource: MockCanvasSource,
    Quality: MockQuality,
    canEncodeVideo: (...args: unknown[]) => mockCanEncodeVideo(...args),
  };
});

const baseOptions: EncoderOptions = {
  width: 120,
  height: 80,
  fps: 30,
  duration: 1,
  isTransparent: false,
  format: 'mov',
  mimeType: 'video/quicktime',
  sourceLabel: 'SVG',
};

const mockCanvas = {} as EncoderCanvas;

describe('MediaBunnyEngine & canEncodeWithMediaBunny', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lastCanvasSourceOptions = null;
    mockCanEncodeVideo.mockResolvedValue(true);
  });

  it('probes prores for mov alpha with latencyMode quality and allows all codecs for opaque mov', async () => {
    mockCanEncodeVideo.mockResolvedValue(false);
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80 },
        true
      )
    ).resolves.toBe(false);
    expect(mockCanEncodeVideo).toHaveBeenCalledWith(
      'prores',
      expect.objectContaining({
        width: 120,
        height: 80,
        latencyMode: 'quality',
        contentHint: 'detail',
      })
    );

    mockCanEncodeVideo.mockReset();
    mockCanEncodeVideo.mockImplementation(
      async (codec: string) => codec === 'prores'
    );
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80 },
        true
      )
    ).resolves.toBe(true);

    mockCanEncodeVideo.mockReset();
    mockCanEncodeVideo.mockImplementation(
      async (codec: string) => codec === 'avc'
    );
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80 },
        false
      )
    ).resolves.toBe(true);
    expect(mockCanEncodeVideo).toHaveBeenCalledWith(
      'avc',
      expect.objectContaining({
        width: 120,
        height: 80,
        contentHint: 'detail',
      })
    );
  });

  it('falls back when contentHint is rejected by browser probe', async () => {
    mockCanEncodeVideo.mockImplementation(
      async (_codec: string, opts: { contentHint?: string }) => {
        if (opts.contentHint) {
          throw new TypeError('Unsupported contentHint');
        }
        return true;
      }
    );

    const engine = new MediaBunnyEngine({ container: 'mp4', alphaCodecs: [] });
    await engine.init(
      { ...baseOptions, format: 'mp4', mimeType: 'video/mp4', quality: 'low' },
      mockCanvas
    );

    expect(lastCanvasSourceOptions).toMatchObject({
      codec: 'avc',
      alpha: 'discard',
      quality: { level: 'low' },
    });
    expect(lastCanvasSourceOptions?.contentHint).toBeUndefined();
  });

  it('short-circuits probing and rejects transparent init when alphaCodecs is empty', async () => {
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mp4', alphaCodecs: [] },
        { width: 120, height: 80 },
        true
      )
    ).resolves.toBe(false);
    expect(mockCanEncodeVideo).not.toHaveBeenCalled();

    const engine = new MediaBunnyEngine({ container: 'mp4', alphaCodecs: [] });
    await expect(
      engine.init(
        {
          ...baseOptions,
          format: 'mp4',
          mimeType: 'video/mp4',
          isTransparent: true,
        },
        mockCanvas
      )
    ).rejects.toThrow(
      'No supported transparent video codec found for this format and resolution.'
    );
    expect(mockOutputStart).not.toHaveBeenCalled();
  });

  it('filters mkv codecs to alphaCodecs when isTransparent is true and passes Quality preset', async () => {
    mockCanEncodeVideo.mockImplementation(
      async (codec: string) => codec === 'vp9'
    );
    const engine = new MediaBunnyEngine({
      container: 'mkv',
      alphaCodecs: ['vp9', 'av1', 'vp8'],
    });

    await engine.init(
      {
        ...baseOptions,
        format: 'mkv',
        mimeType: 'video/x-matroska',
        isTransparent: true,
        quality: 'very-high',
      },
      mockCanvas
    );

    expect(mockCanEncodeVideo).toHaveBeenCalledWith(
      'vp9',
      expect.objectContaining({
        width: 120,
        height: 80,
        latencyMode: 'quality',
        quality: { level: 'very-high' },
      })
    );
    expect(lastCanvasSourceOptions).toMatchObject({
      codec: 'vp9',
      quality: { level: 'very-high' },
      alpha: 'keep',
      contentHint: 'detail',
    });
    expect(typeof lastCanvasSourceOptions?.onEncodedPacket).toBe('function');
    expect(mockOutputStart).toHaveBeenCalledTimes(1);
  });

  it('uses all container codecs for opaque init and handles finalize/cancel lifecycle', async () => {
    mockCanEncodeVideo.mockImplementation(
      async (codec: string) => codec === 'avc'
    );
    const engine = new MediaBunnyEngine({
      container: 'mkv',
      alphaCodecs: ['vp9', 'av1', 'vp8'],
    });

    await engine.init(
      {
        ...baseOptions,
        format: 'mkv',
        mimeType: 'video/x-matroska',
        isTransparent: false,
      },
      mockCanvas
    );

    expect(lastCanvasSourceOptions).toMatchObject({
      codec: 'avc',
      quality: { level: 'high' },
      alpha: 'discard',
      contentHint: 'detail',
    });

    await engine.addFrame(500, 33);
    expect(mockCanvasSourceAdd).toHaveBeenCalledWith(0.5, 0.033);

    const blob = await engine.finalize();
    expect(blob.type).toBe('video/x-matroska');
    expect(mockOutputFinalize).toHaveBeenCalledTimes(1);

    engine.cancel();
  });

  it('throws clear errors when no encodable codec is found or canEncode throws', async () => {
    mockCanEncodeVideo.mockResolvedValue(false);
    const engine = new MediaBunnyEngine({ container: 'webm' });

    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: true },
        mockCanvas
      )
    ).rejects.toThrow(
      'No supported transparent video codec found for this format and resolution.'
    );

    mockCanEncodeVideo.mockRejectedValue(new Error('probe err'));
    await expect(
      canEncodeWithMediaBunny({ container: 'webm' }, { width: 120, height: 80 })
    ).resolves.toBe(false);

    mockCanEncodeVideo.mockResolvedValue(true);
    mockOutputStart.mockRejectedValueOnce(new Error('start failed'));
    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: false },
        mockCanvas
      )
    ).rejects.toThrow('start failed');
    expect(mockOutputCancel).toHaveBeenCalledTimes(1);
  });

  it('pins missing decoderConfig colorSpace fields without overwriting populated fields and handles frozen objects', () => {
    const missingMeta = {
      decoderConfig: { codec: 'vp09.00.10.08' },
    } as unknown as EncodedVideoChunkMetadata;
    pinMissingDecoderColorSpace(missingMeta);
    expect(missingMeta.decoderConfig?.colorSpace).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'bt709',
      fullRange: true,
    });

    const partialMeta = {
      decoderConfig: {
        codec: 'avc1.64001f',
        colorSpace: { matrix: 'smpte170m', fullRange: false },
      },
    } as unknown as EncodedVideoChunkMetadata;
    pinMissingDecoderColorSpace(partialMeta);
    expect(partialMeta.decoderConfig?.colorSpace).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'smpte170m',
      fullRange: false,
    });

    const frozenMeta = {
      decoderConfig: Object.freeze({
        codec: 'vp09.00.10.08',
        colorSpace: Object.freeze({ primaries: 'bt709' }),
      }),
    } as unknown as EncodedVideoChunkMetadata;
    pinMissingDecoderColorSpace(frozenMeta);
    expect(frozenMeta.decoderConfig?.colorSpace).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'bt709',
      fullRange: true,
    });
  });
});
