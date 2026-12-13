import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MediaBunnyEngine, canEncodeWithMediaBunny } from './MediaBunnyEngine';
import type { EncoderCanvas, EncoderOptions } from '../types';

const mockGetFirstEncodableVideoCodec = vi.fn();
const mockOutputStart = vi.fn().mockResolvedValue(undefined);
const mockOutputFinalize = vi.fn().mockResolvedValue(undefined);
const mockOutputCancel = vi.fn().mockResolvedValue(undefined);
const mockSetMetadataTags = vi.fn();
const mockAddVideoTrack = vi.fn();
const mockCanvasSourceAdd = vi.fn().mockResolvedValue(undefined);
let lastCanvasSourceOptions: Record<string, unknown> | null = null;

vi.mock('mediabunny', () => {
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
    QUALITY_HIGH: 1,
    getFirstEncodableVideoCodec: (...args: unknown[]) =>
      mockGetFirstEncodableVideoCodec(...args),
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
    mockGetFirstEncodableVideoCodec.mockResolvedValue('vp9');
  });

  it('probes prores for mov alpha and allows all codecs for opaque mov', async () => {
    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce(null);
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80 },
        true
      )
    ).resolves.toBe(false);
    expect(mockGetFirstEncodableVideoCodec).toHaveBeenCalledWith(['prores'], {
      width: 120,
      height: 80,
    });

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce('prores');
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80 },
        true
      )
    ).resolves.toBe(true);

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce('avc');
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80 },
        false
      )
    ).resolves.toBe(true);
    expect(mockGetFirstEncodableVideoCodec).toHaveBeenLastCalledWith(
      ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'],
      { width: 120, height: 80 }
    );
  });

  it('short-circuits probing and rejects transparent init when alphaCodecs is empty', async () => {
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mp4', alphaCodecs: [] },
        { width: 120, height: 80 },
        true
      )
    ).resolves.toBe(false);
    expect(mockGetFirstEncodableVideoCodec).not.toHaveBeenCalled();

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

  it('filters mkv codecs to alphaCodecs when isTransparent is true', async () => {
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
      },
      mockCanvas
    );

    expect(mockGetFirstEncodableVideoCodec).toHaveBeenCalledWith(
      ['vp9', 'av1', 'vp8'],
      { width: 120, height: 80 }
    );
    expect(lastCanvasSourceOptions).toEqual({
      codec: 'vp9',
      bitrate: 1,
      alpha: 'keep',
    });
    expect(mockOutputStart).toHaveBeenCalledTimes(1);
  });

  it('uses all container codecs for opaque init and handles finalize/cancel lifecycle', async () => {
    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce('avc');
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

    expect(mockGetFirstEncodableVideoCodec).toHaveBeenCalledWith(
      ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'],
      { width: 120, height: 80 }
    );
    expect(lastCanvasSourceOptions).toEqual({
      codec: 'avc',
      bitrate: 1,
      alpha: 'discard',
    });

    await engine.addFrame(500, 33);
    expect(mockCanvasSourceAdd).toHaveBeenCalledWith(0.5, 0.033);

    const blob = await engine.finalize();
    expect(blob.type).toBe('video/x-matroska');
    expect(mockOutputFinalize).toHaveBeenCalledTimes(1);

    engine.cancel();
  });

  it('throws clear errors when no encodable codec is found or canEncode throws', async () => {
    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce(null);
    const engine = new MediaBunnyEngine({ container: 'webm' });

    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: true },
        mockCanvas
      )
    ).rejects.toThrow(
      'No supported transparent video codec found for this format and resolution.'
    );

    mockGetFirstEncodableVideoCodec.mockRejectedValueOnce(
      new Error('probe err')
    );
    await expect(
      canEncodeWithMediaBunny({ container: 'webm' }, { width: 120, height: 80 })
    ).resolves.toBe(false);

    mockOutputStart.mockRejectedValueOnce(new Error('start failed'));
    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: false },
        mockCanvas
      )
    ).rejects.toThrow('start failed');
    expect(mockOutputCancel).toHaveBeenCalledTimes(1);
  });
});
