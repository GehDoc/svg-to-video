import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MediaBunnyEngine, canEncodeWithMediaBunny } from './MediaBunnyEngine';
import type { EncoderCanvas, EncoderOptions } from '../types';
import { makeEncoderOptions } from '../../../test/fixtures';

const mockCanEncodeVideo = vi.fn();
const mockOutputStart = vi.fn().mockResolvedValue(undefined);
const mockOutputFinalize = vi.fn().mockResolvedValue(undefined);
const mockOutputCancel = vi.fn().mockResolvedValue(undefined);
const mockSetMetadataTags = vi.fn();
const mockAddVideoTrack = vi.fn();
const mockCanvasSourceAdd = vi.fn().mockResolvedValue(undefined);
let lastCanvasSourceOptions: Record<string, unknown> | null = null;
let canvasSourceConstructorThrow: Error | null = null;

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
      if (canvasSourceConstructorThrow) {
        const err = canvasSourceConstructorThrow;
        canvasSourceConstructorThrow = null;
        throw err;
      }
      lastCanvasSourceOptions = options;
    }
  }
  class MockQuality {
    constructor(public readonly level: unknown) {}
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

const baseOptions: EncoderOptions = makeEncoderOptions({
  format: 'mov',
  mimeType: 'video/quicktime',
});

const mockCanvas = {} as EncoderCanvas;

describe('MediaBunnyEngine & canEncodeWithMediaBunny', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lastCanvasSourceOptions = null;
    canvasSourceConstructorThrow = null;
    mockCanEncodeVideo.mockResolvedValue(true);
  });

  it('probes prores with latencyMode quality for mov alpha and allows all codecs for opaque mov', async () => {
    mockCanEncodeVideo.mockResolvedValue(false);
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80, quality: 'high' },
        true
      )
    ).resolves.toBe(false);
    expect(mockCanEncodeVideo).toHaveBeenNthCalledWith(1, 'prores', {
      width: 120,
      height: 80,
      quality: { level: 'high' },
      latencyMode: 'quality',
      contentHint: 'detail',
    });
    expect(mockCanEncodeVideo).toHaveBeenNthCalledWith(2, 'prores', {
      width: 120,
      height: 80,
      quality: { level: 'high' },
      latencyMode: 'quality',
    });

    vi.clearAllMocks();
    mockCanEncodeVideo.mockImplementation(async (codec) => codec === 'prores');
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80, quality: 'very-high', frameRate: 60 },
        true
      )
    ).resolves.toBe(true);
    expect(mockCanEncodeVideo).toHaveBeenCalledTimes(1);
    expect(mockCanEncodeVideo).toHaveBeenCalledWith('prores', {
      width: 120,
      height: 80,
      quality: { level: 'very-high' },
      frameRate: 60,
      latencyMode: 'quality',
      contentHint: 'detail',
    });

    vi.clearAllMocks();
    mockCanEncodeVideo.mockResolvedValue(true);
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mov', alphaCodecs: ['prores'] },
        { width: 120, height: 80, quality: 'medium', frameRate: 0 },
        false
      )
    ).resolves.toBe(true);
    expect(mockCanEncodeVideo).toHaveBeenCalledTimes(1);
    expect(mockCanEncodeVideo).toHaveBeenCalledWith('avc', {
      width: 120,
      height: 80,
      quality: { level: 'medium' },
      contentHint: 'detail',
    });
  });

  it('preserves codec preference order and short-circuits on the first supported codec', async () => {
    mockCanEncodeVideo.mockImplementation(
      async (codec) => codec === 'vp9' || codec === 'av1'
    );

    const engine = new MediaBunnyEngine({ container: 'webm' });
    await engine.init(
      { ...baseOptions, format: 'webm', mimeType: 'video/webm' },
      mockCanvas
    );

    // vp8 tried with contentHint + fallback (2 calls), then vp9 succeeds on first call; av1 is never probed
    expect(mockCanEncodeVideo.mock.calls.map((c) => c[0])).toEqual([
      'vp8',
      'vp8',
      'vp9',
    ]);
    expect(lastCanvasSourceOptions?.codec).toBe('vp9');
  });

  it('short-circuits probing and rejects transparent init when alphaCodecs is empty', async () => {
    await expect(
      canEncodeWithMediaBunny(
        { container: 'mp4', alphaCodecs: [] },
        { width: 120, height: 80, quality: 'high' },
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

  it('filters mkv codecs to alphaCodecs and sets latencyMode quality and contentHint detail when isTransparent is true', async () => {
    mockCanEncodeVideo.mockImplementation(async (codec) => codec === 'vp9');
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

    expect(mockCanEncodeVideo).toHaveBeenCalledWith('vp9', {
      width: 120,
      height: 80,
      quality: { level: 'high' },
      frameRate: 30,
      latencyMode: 'quality',
      contentHint: 'detail',
    });
    expect(mockAddVideoTrack).toHaveBeenCalledWith(expect.anything(), {
      frameRate: 30,
    });
    expect(lastCanvasSourceOptions).toMatchObject({
      codec: 'vp9',
      quality: { level: 'high' },
      alpha: 'keep',
      latencyMode: 'quality',
      contentHint: 'detail',
    });
    expect(typeof lastCanvasSourceOptions?.onEncodedPacket).toBe('function');
    expect(mockOutputStart).toHaveBeenCalledTimes(1);
  });

  it('uses all container codecs for opaque init and handles finalize/cancel lifecycle', async () => {
    mockCanEncodeVideo.mockImplementation(async (codec) => codec === 'avc');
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

    expect(mockCanEncodeVideo).toHaveBeenCalledWith('avc', {
      width: 120,
      height: 80,
      quality: { level: 'high' },
      frameRate: 30,
      contentHint: 'detail',
    });
    expect(lastCanvasSourceOptions).toMatchObject({
      codec: 'avc',
      quality: { level: 'high' },
      alpha: 'discard',
      contentHint: 'detail',
    });
    expect(lastCanvasSourceOptions).not.toHaveProperty('latencyMode');

    await engine.addFrame(500, 33);
    expect(mockCanvasSourceAdd).toHaveBeenCalledWith(0.5, 0.033);

    const blob = await engine.finalize();
    expect(blob.type).toBe('video/x-matroska');
    expect(mockOutputFinalize).toHaveBeenCalledTimes(1);

    engine.cancel();
  });

  it('maps quality presets and coerces invalid quality to high in Mediabunny.Quality', async () => {
    const engine = new MediaBunnyEngine({ container: 'mp4' });
    for (const preset of ['low', 'medium', 'high', 'very-high'] as const) {
      await engine.init(
        {
          ...baseOptions,
          format: 'mp4',
          mimeType: 'video/mp4',
          quality: preset,
        },
        mockCanvas
      );
      expect(lastCanvasSourceOptions?.quality).toMatchObject({ level: preset });
      engine.cancel();
    }

    await engine.init(
      {
        ...baseOptions,
        format: 'mp4',
        mimeType: 'video/mp4',
        quality: 'invalid-preset' as unknown as EncoderOptions['quality'],
      },
      mockCanvas
    );
    expect(lastCanvasSourceOptions?.quality).toMatchObject({ level: 'high' });
    engine.cancel();
  });

  it('falls back without contentHint on TypeError during probing or CanvasSource construction', async () => {
    mockCanEncodeVideo.mockImplementation(
      async (_codec, opts?: Record<string, unknown>) => {
        if (opts && 'contentHint' in opts) {
          throw new TypeError('Unsupported contentHint');
        }
        return true;
      }
    );

    const engine = new MediaBunnyEngine({ container: 'mp4' });
    await engine.init(
      { ...baseOptions, format: 'mp4', mimeType: 'video/mp4' },
      mockCanvas
    );

    expect(lastCanvasSourceOptions).not.toHaveProperty('contentHint');

    // Test false-return fallback without contentHint on the same codec
    vi.clearAllMocks();
    mockCanEncodeVideo.mockImplementation(
      async (_codec, opts?: Record<string, unknown>) =>
        !(opts && 'contentHint' in opts)
    );

    await engine.init(
      { ...baseOptions, format: 'mp4', mimeType: 'video/mp4' },
      mockCanvas
    );
    expect(mockCanEncodeVideo).toHaveBeenNthCalledWith(1, 'avc', {
      width: 120,
      height: 80,
      quality: { level: 'high' },
      frameRate: 30,
      contentHint: 'detail',
    });
    expect(mockCanEncodeVideo).toHaveBeenNthCalledWith(2, 'avc', {
      width: 120,
      height: 80,
      quality: { level: 'high' },
      frameRate: 30,
    });
    expect(lastCanvasSourceOptions).not.toHaveProperty('contentHint');

    // Now test CanvasSource constructor TypeError fallback when probing succeeded
    vi.clearAllMocks();
    mockCanEncodeVideo.mockResolvedValue(true);
    canvasSourceConstructorThrow = new TypeError('contentHint rejected');

    await engine.init(
      { ...baseOptions, format: 'mp4', mimeType: 'video/mp4' },
      mockCanvas
    );
    expect(lastCanvasSourceOptions).not.toHaveProperty('contentHint');
  });

  it('defensively fills only missing VideoColorSpaceInit fields in onEncodedPacket without throwing on frozen objects', async () => {
    const engine = new MediaBunnyEngine({ container: 'mp4' });
    await engine.init(
      { ...baseOptions, format: 'mp4', mimeType: 'video/mp4' },
      mockCanvas
    );

    const onEncodedPacket = lastCanvasSourceOptions?.onEncodedPacket as (
      packet: unknown,
      meta: Record<string, unknown> | undefined
    ) => void;

    // 1. Missing colorSpace entirely
    const missingMeta: { decoderConfig: { colorSpace?: VideoColorSpaceInit } } =
      { decoderConfig: {} };
    onEncodedPacket(null, missingMeta);
    expect(missingMeta.decoderConfig.colorSpace).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'bt709',
      fullRange: true,
    });

    // 2. Partial browser-populated fields (must preserve existing fields, including fullRange: false)
    const partialMeta: { decoderConfig: { colorSpace?: VideoColorSpaceInit } } =
      {
        decoderConfig: {
          colorSpace: {
            matrix: 'smpte170m',
            fullRange: false,
          },
        },
      };
    onEncodedPacket(null, partialMeta);
    expect(partialMeta.decoderConfig.colorSpace).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'smpte170m',
      fullRange: false,
    });

    // 3. Frozen colorSpace & frozen decoderConfig (clones cleanly onto mutable meta)
    const frozenDecoderMeta: {
      decoderConfig: { colorSpace?: VideoColorSpaceInit };
    } = {
      decoderConfig: Object.freeze({
        colorSpace: Object.freeze({ primaries: 'bt709' }),
      }),
    };
    onEncodedPacket(null, frozenDecoderMeta);
    expect(frozenDecoderMeta.decoderConfig.colorSpace).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'bt709',
      fullRange: true,
    });

    // 4. Fully frozen meta / undefined meta must not throw
    const fullyFrozenMeta = Object.freeze({
      decoderConfig: Object.freeze({}),
    });
    expect(() => onEncodedPacket(null, fullyFrozenMeta)).not.toThrow();
    expect(() => onEncodedPacket(null, undefined)).not.toThrow();
  });

  it('throws clear errors when no encodable codec is found or probing/start fails', async () => {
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
      canEncodeWithMediaBunny(
        { container: 'webm' },
        { width: 120, height: 80, quality: 'high' }
      )
    ).resolves.toBe(false);
    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: false },
        mockCanvas
      )
    ).rejects.toThrow('probe err');

    mockCanEncodeVideo.mockResolvedValue(true);
    canvasSourceConstructorThrow = new Error('canvas source failed');
    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: false },
        mockCanvas
      )
    ).rejects.toThrow('canvas source failed');
    expect(mockOutputCancel).toHaveBeenCalledTimes(1);

    mockOutputStart.mockRejectedValueOnce(new Error('start failed'));
    await expect(
      engine.init(
        { ...baseOptions, format: 'webm', isTransparent: false },
        mockCanvas
      )
    ).rejects.toThrow('start failed');
    expect(mockOutputCancel).toHaveBeenCalledTimes(2);
  });
});
