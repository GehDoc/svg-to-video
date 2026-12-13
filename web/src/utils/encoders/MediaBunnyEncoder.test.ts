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

  it('declares mov as opaque in Web Studio with alphaUnsupportedReason and mkv as alpha-capable', () => {
    const mov = MEDIABUNNY_FORMATS.find((f) => f.id === 'mov');
    const mkv = MEDIABUNNY_FORMATS.find((f) => f.id === 'mkv');
    const webm = MEDIABUNNY_FORMATS.find((f) => f.id === 'webm');

    expect(mov?.supportsAlpha).toBe(false);
    expect(mov?.alphaUnsupportedReason).toMatch(/CLI\/MCP/i);
    expect(mkv?.supportsAlpha).toBe(true);
    expect(webm?.supportsAlpha).toBe(true);
  });

  it('rejects transparent init when format declaration disables supportsAlpha', async () => {
    const mov = MEDIABUNNY_FORMATS.find((f) => f.id === 'mov')!;
    const encoder = mov.createEncoder();

    await expect(
      encoder.init({ ...baseOptions, isTransparent: true }, mockCanvas)
    ).rejects.toThrow(/does not support alpha transparency/i);

    expect(mockGetFirstEncodableVideoCodec).not.toHaveBeenCalled();
    expect(mockOutputStart).not.toHaveBeenCalled();
  });

  it('filters mkv codecs to transparentCodecs when isTransparent is true', async () => {
    const mkv = MEDIABUNNY_FORMATS.find((f) => f.id === 'mkv')!;
    const encoder = mkv.createEncoder();

    await encoder.init(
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

  it('throws a specific error when transparentCodecs has no encodable or matching codec', async () => {
    const emptyTransparentEncoder = new MediaBunnyEncoder(
      new Mediabunny.Mp4OutputFormat(),
      {
        supportsAlpha: true,
        transparentCodecs: [],
      }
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
