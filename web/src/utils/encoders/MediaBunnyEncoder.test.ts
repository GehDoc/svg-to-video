import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MediaBunnyEncoder, MEDIABUNNY_FORMATS } from './MediaBunnyEncoder';
import type { EncoderCanvas, EncoderOptions } from './types';
import * as Mediabunny from 'mediabunny';

const mockGetFirstEncodableVideoCodec = vi.fn();
const mockOutputStart = vi.fn().mockResolvedValue(undefined);
const mockOutputFinalize = vi.fn().mockResolvedValue(undefined);
const mockOutputCancel = vi.fn().mockResolvedValue(undefined);
const mockSetMetadataTags = vi.fn();
const mockAddVideoTrack = vi.fn();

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
    add = vi.fn().mockResolvedValue(undefined);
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

describe('MediaBunnyFormat & MediaBunnyEncoder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetFirstEncodableVideoCodec.mockResolvedValue('vp9');
  });

  it('probes prores for mov alpha and filters out non-prores codecs when transparent', async () => {
    const mov = MEDIABUNNY_FORMATS.find((f) => f.id === 'mov')!;

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce(null);
    await expect(
      mov.isAlphaSupported({ width: 120, height: 80 })
    ).resolves.toBe(false);
    expect(mockGetFirstEncodableVideoCodec).toHaveBeenCalledWith(['prores'], {
      width: 120,
      height: 80,
    });

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce('prores');
    await expect(
      mov.isAlphaSupported({ width: 120, height: 80 })
    ).resolves.toBe(true);

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce(null);
    await expect(
      mov
        .createEncoder()
        .init({ ...baseOptions, isTransparent: true }, mockCanvas)
    ).rejects.toThrow(
      'No supported transparent video codec found for this format and resolution.'
    );
    expect(mockOutputStart).not.toHaveBeenCalled();

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce('avc');
    await mov
      .createEncoder()
      .init({ ...baseOptions, isTransparent: false }, mockCanvas);
    expect(mockGetFirstEncodableVideoCodec).toHaveBeenLastCalledWith(
      ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'],
      { width: 120, height: 80 }
    );
    expect(mockOutputStart).toHaveBeenCalledTimes(1);
  });

  it('rejects mp4 alpha without probing WebCodecs', async () => {
    const mp4 = MEDIABUNNY_FORMATS.find((f) => f.id === 'mp4')!;

    await expect(
      mp4.isAlphaSupported({ width: 120, height: 80 })
    ).resolves.toBe(false);
    expect(mockGetFirstEncodableVideoCodec).not.toHaveBeenCalled();

    await expect(
      mp4.createEncoder().init(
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
  });

  it('filters mkv codecs to alpha-capable codecs when isTransparent is true', async () => {
    const mkv = MEDIABUNNY_FORMATS.find((f) => f.id === 'mkv')!;
    const encoder = mkv.createEncoder();

    await expect(
      mkv.isAlphaSupported({ width: 120, height: 80 })
    ).resolves.toBe(true);
    expect(mockGetFirstEncodableVideoCodec).toHaveBeenCalledWith(
      ['vp9', 'av1', 'vp8'],
      { width: 120, height: 80 }
    );

    await encoder.init(
      {
        ...baseOptions,
        format: 'mkv',
        mimeType: 'video/x-matroska',
        isTransparent: true,
      },
      mockCanvas
    );

    expect(mockGetFirstEncodableVideoCodec).toHaveBeenLastCalledWith(
      ['vp9', 'av1', 'vp8'],
      { width: 120, height: 80 }
    );
    expect(mockOutputStart).toHaveBeenCalledTimes(1);
  });

  it('allows all container codecs for opaque mkv exports', async () => {
    const mkv = MEDIABUNNY_FORMATS.find((f) => f.id === 'mkv')!;
    const encoder = mkv.createEncoder();

    await encoder.init(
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
  });

  it('throws a specific error when codec selector returns no encodable or matching transparent codec', async () => {
    const emptyTransparentEncoder = new MediaBunnyEncoder(
      new Mediabunny.Mp4OutputFormat(),
      (_fmt, isTransparent) => (isTransparent ? [] : ['avc'])
    );

    await expect(
      emptyTransparentEncoder.init(
        { ...baseOptions, format: 'mkv', isTransparent: true },
        mockCanvas
      )
    ).rejects.toThrow(
      'No supported transparent video codec found for this format and resolution.'
    );
    expect(mockGetFirstEncodableVideoCodec).not.toHaveBeenCalled();

    mockGetFirstEncodableVideoCodec.mockResolvedValueOnce(null);
    const mkv = MEDIABUNNY_FORMATS.find((f) => f.id === 'mkv')!;
    await expect(
      mkv
        .createEncoder()
        .init(
          { ...baseOptions, format: 'mkv', isTransparent: true },
          mockCanvas
        )
    ).rejects.toThrow(
      'No supported transparent video codec found for this format and resolution.'
    );
    expect(mockOutputStart).not.toHaveBeenCalled();
  });

  it('keeps default MediaBunnyEncoder constructor backwards-compatible', async () => {
    const encoder = new MediaBunnyEncoder(new Mediabunny.WebMOutputFormat());
    await encoder.init(
      { ...baseOptions, format: 'webm', isTransparent: true },
      mockCanvas
    );
    expect(mockOutputStart).toHaveBeenCalledTimes(1);
  });
});
