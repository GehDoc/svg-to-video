import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  WebpEncoder,
  WebpFormat,
  MAX_WEBP_BUFFER_BYTES,
  WEBP_QUALITY_MAP,
  resetWebpSupportCache,
} from './WebpEncoder';
import { parseWebpInfo, MAX_WEBP_DIMENSION } from '@shared/webpMuxer';
import type { EncoderOptions } from './types';

function makeMockWebpBlobBytes(
  width = 16,
  height = 16,
  hasAlpha = true
): Uint8Array<ArrayBuffer> {
  const bits =
    ((width - 1) & 0x3fff) |
    (((height - 1) & 0x3fff) << 14) |
    (hasAlpha ? 1 << 28 : 0);
  const vp8l = new Uint8Array(6);
  vp8l[0] = 0x2f;
  vp8l[1] = bits & 0xff;
  vp8l[2] = (bits >> 8) & 0xff;
  vp8l[3] = (bits >> 16) & 0xff;
  vp8l[4] = (bits >> 24) & 0xff;

  const iccp = new Uint8Array([1, 2, 3, 4]);
  const total = 4 + (8 + 10) + (8 + 4) + (8 + 6);
  const out = new Uint8Array(8 + total);
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(out.buffer).setUint32(4, total, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8);

  // VP8X
  out.set([0x56, 0x50, 0x38, 0x58], 12);
  new DataView(out.buffer).setUint32(16, 10, true);
  out[20] = hasAlpha ? 0x30 : 0x20;
  // ICCP
  out.set([0x49, 0x43, 0x43, 0x50], 30);
  new DataView(out.buffer).setUint32(34, 4, true);
  out.set(iccp, 38);
  // VP8L
  out.set([0x56, 0x50, 0x38, 0x4c], 42);
  new DataView(out.buffer).setUint32(46, 6, true);
  out.set(vp8l, 50);

  return out;
}

describe('WebpEncoder & WebpFormat', () => {
  beforeEach(() => {
    resetWebpSupportCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports capability metadata from shared formatCapabilities', () => {
    const format = new WebpFormat();
    expect(format.id).toBe('webp');
    expect(format.extension).toBe('.webp');
    expect(format.mimeType).toBe('image/webp');
    expect(format.supportsAlpha).toBe(true);
    expect(format.supportsMetadata).toBe(true);
    expect(format.supportsLoop).toBe(true);
    expect(format.needsColorKeying).toBe(false);
  });

  it('probes OffscreenCanvas support with getContext("2d") and caches result', async () => {
    const convertToBlob = vi
      .fn()
      .mockResolvedValue(new Blob([new Uint8Array(4)], { type: 'image/webp' }));
    const getContext = vi.fn().mockReturnValue({});

    class MockOffscreenCanvas {
      width: number;
      height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext = getContext;
      convertToBlob = convertToBlob;
    }

    vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
    const format = new WebpFormat();

    expect(await format.isSupported({ width: 800, height: 600 })).toBe(true);
    expect(await format.isSupported({ width: 1280, height: 720 })).toBe(true);
    expect(getContext).toHaveBeenCalledTimes(1);
    expect(convertToBlob).toHaveBeenCalledTimes(1);

    // Dimensions exceeding WebP 16383 limit return false immediately
    expect(
      await format.isSupported({ width: MAX_WEBP_DIMENSION + 1, height: 100 })
    ).toBe(false);
  });

  it('returns false in isSupported when browser falls back to image/png', async () => {
    class PngFallbackOffscreenCanvas {
      width = 1;
      height = 1;
      getContext() {
        return {};
      }
      async convertToBlob() {
        return new Blob([new Uint8Array(4)], { type: 'image/png' });
      }
    }
    vi.stubGlobal('OffscreenCanvas', PngFallbackOffscreenCanvas);
    const format = new WebpFormat();
    expect(await format.isSupported({ width: 100, height: 100 })).toBe(false);
  });

  it('encodes frames via OffscreenCanvas.convertToBlob, eliminates duration drift, and injects XMP metadata', async () => {
    const mockFrameBytes = makeMockWebpBlobBytes(32, 32, true);
    const convertToBlob = vi
      .fn()
      .mockImplementation(
        async () => new Blob([mockFrameBytes], { type: 'image/webp' })
      );
    const mockCanvas = {
      getContext: vi.fn().mockReturnValue({}),
      convertToBlob,
    } as unknown as OffscreenCanvas;

    const encoder = new WebpEncoder();
    await encoder.init(
      {
        width: 32,
        height: 32,
        fps: 60,
        duration: 0.05,
        isTransparent: true,
        mimeType: 'image/webp',
        format: 'webp',
        loop: false,
        sourceLabel: 'SVG',
        metadata: { title: 'WebP Studio Test', comment: 'Smooth' },
      },
      mockCanvas
    );

    // 3 frames at 60fps = 16.6667ms each -> total 50ms without drift (17 + 16 + 17 = 50)
    await encoder.addFrame(0, 1000 / 60);
    await encoder.addFrame(16.67, 1000 / 60);
    await encoder.addFrame(33.33, 1000 / 60);

    expect(convertToBlob).toHaveBeenCalledWith({
      type: 'image/webp',
      quality: 0.9,
    });

    const blob = await encoder.finalize();
    expect(blob.type).toBe('image/webp');

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const info = parseWebpInfo(bytes);
    expect(info.width).toBe(32);
    expect(info.height).toBe(32);
    expect(info.hasAlpha).toBe(true);
    expect(info.isAnimated).toBe(true);
    expect(info.frameCount).toBe(3);
    expect(info.loopCount).toBe(1);
    expect(info.xmpTitle).toBe('WebP Studio Test');
    expect(info.xmpComment).toContain(
      'Smooth | Converted from SVG by svg-to-video'
    );
  });

  it('supports HTMLCanvasElement.toBlob fallback on main thread and maps quality presets', async () => {
    const mockFrameBytes = makeMockWebpBlobBytes(16, 16, true);
    const toBlob = vi.fn((cb: (b: Blob | null) => void) =>
      cb(new Blob([mockFrameBytes], { type: 'image/webp' }))
    );
    const mockHtmlCanvas = {
      getContext: vi.fn().mockReturnValue({}),
      toBlob,
    } as unknown as HTMLCanvasElement;

    const encoder = new WebpEncoder();
    for (const preset of ['low', 'medium', 'high', 'very-high'] as const) {
      toBlob.mockClear();
      await encoder.init(
        {
          width: 16,
          height: 16,
          fps: 10,
          duration: 0.2,
          isTransparent: true,
          mimeType: 'image/webp',
          format: 'webp',
          loop: true,
          quality: preset,
          sourceLabel: 'Lottie JSON',
        },
        mockHtmlCanvas
      );

      await encoder.addFrame(0, 100);
      expect(toBlob).toHaveBeenCalledWith(
        expect.any(Function),
        'image/webp',
        WEBP_QUALITY_MAP[preset]
      );
      const blob = await encoder.finalize();
      const info = parseWebpInfo(new Uint8Array(await blob.arrayBuffer()));
      expect(info.frameCount).toBe(1);
      expect(info.loopCount).toBe(0);
      expect(info.xmpComment).toContain(
        'Converted from Lottie JSON by svg-to-video'
      );
    }

    // Invalid quality falls back to default 0.9
    const convertToBlob = vi
      .fn()
      .mockResolvedValue(new Blob([mockFrameBytes], { type: 'image/webp' }));
    await encoder.init(
      {
        width: 16,
        height: 16,
        fps: 10,
        duration: 0.1,
        isTransparent: false,
        mimeType: 'image/webp',
        format: 'webp',
        quality: 'invalid' as unknown as EncoderOptions['quality'],
        sourceLabel: 'SVG',
      },
      {
        getContext: vi.fn().mockReturnValue({}),
        convertToBlob,
      } as unknown as OffscreenCanvas
    );
    await encoder.addFrame(0, 100);
    expect(convertToBlob).toHaveBeenCalledWith({
      type: 'image/webp',
      quality: 0.9,
    });
    encoder.cancel();
  });

  it('fails fast if convertToBlob returns non-WebP MIME type', async () => {
    const mockCanvas = {
      getContext: vi.fn().mockReturnValue({}),
      convertToBlob: vi
        .fn()
        .mockResolvedValue(
          new Blob([new Uint8Array(4)], { type: 'image/png' })
        ),
    } as unknown as OffscreenCanvas;

    const encoder = new WebpEncoder();
    await encoder.init(
      {
        width: 16,
        height: 16,
        fps: 10,
        duration: 0.1,
        isTransparent: true,
        mimeType: 'image/webp',
        format: 'webp',
        sourceLabel: 'SVG',
      },
      mockCanvas
    );

    await expect(encoder.addFrame(0, 100)).rejects.toThrow(
      /failed to encode WebP frame/
    );
    await expect(encoder.addFrame(0, Number.NaN)).rejects.toThrow(
      /Invalid WebP frame duration/
    );
    await expect(
      encoder.init(
        {
          width: 16.5,
          height: 16,
          fps: 10,
          duration: 0.1,
          isTransparent: false,
          mimeType: 'image/webp',
          format: 'webp',
          sourceLabel: 'SVG',
        },
        mockCanvas
      )
    ).rejects.toThrow(/exceed 16383px limit/);
    expect(
      await new WebpFormat().isSupported({ width: Number.NaN, height: 16 })
    ).toBe(false);
    expect(
      await new WebpFormat().isSupported({ width: 16.5, height: 16 })
    ).toBe(false);
    expect(MAX_WEBP_BUFFER_BYTES).toBe(256 * 1024 * 1024);
  });
});
