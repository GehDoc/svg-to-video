import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ApngEncoder,
  APNG_COLOR_COUNT_MAP,
  MAX_APNG_BUFFER_BYTES,
  MAX_APNG_FRAME_DELAY_MS,
  injectApngMetadata,
  setApngNumPlays,
} from './ApngEncoder';
import type { EncoderOptions } from './types';
import { makeEncoderOptions } from '../../test/fixtures';
import UPNG from 'upng-js';

const mockPngHeader = new Uint8Array([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a, // Signature
  0x00,
  0x00,
  0x00,
  0x0d,
  0x49,
  0x48,
  0x44,
  0x52, // IHDR
  0x00,
  0x00,
  0x00,
  0x0a,
  0x00,
  0x00,
  0x00,
  0x0a,
  0x08,
  0x06,
  0x00,
  0x00,
  0x00,
  0x8d,
  0x32,
  0xcf,
  0xbd, // ...data...
  0x00,
  0x00,
  0x00,
  0x00,
  0x49,
  0x45,
  0x4e,
  0x44,
  0xae,
  0x42,
  0x60,
  0x82, // IEND
]);

vi.mock('upng-js', () => ({
  default: {
    encode: vi
      .fn()
      .mockReturnValue(
        new Uint8Array([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00,
          0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x0a, 0x00, 0x00,
          0x00, 0x0a, 0x08, 0x06, 0x00, 0x00, 0x00, 0x8d, 0x32, 0xcf, 0xbd,
          0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60,
          0x82,
        ]).buffer
      ),
  },
}));

describe('injectApngMetadata', () => {
  it('should return original buffer when metadata is undefined or has no fields', () => {
    expect(injectApngMetadata(mockPngHeader, undefined)).toBe(mockPngHeader);
    expect(injectApngMetadata(mockPngHeader, {})).toBe(mockPngHeader);
  });

  it('should inject Title tEXt chunk when title only is set', () => {
    const result = injectApngMetadata(mockPngHeader, { title: 'My Title' });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('Title');
    expect(text).toContain('My Title');
    expect(text).toContain('Description');
    expect(text).not.toContain('My Comment');
  });

  it('should inject Description tEXt chunk when comment only is set', () => {
    const result = injectApngMetadata(mockPngHeader, { comment: 'My Comment' });
    const text = new TextDecoder().decode(result);
    expect(text).not.toContain('Title');
    expect(text).toContain('Description');
    expect(text).toContain('My Comment');
  });

  it('should inject both Title and Description tEXt chunks when both are set', () => {
    const result = injectApngMetadata(mockPngHeader, {
      title: 'My Title',
      comment: 'My Comment',
    });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('Title');
    expect(text).toContain('My Title');
    expect(text).toContain('Description');
    expect(text).toContain('My Comment');
  });
});

describe('ApngEncoder', () => {
  let encoder: ApngEncoder;
  const mockOptions = makeEncoderOptions({
    width: 10,
    height: 10,
    fps: 10,
    isTransparent: true,
    mimeType: 'image/png',
    format: 'apng',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    encoder = new ApngEncoder();

    // Mock Canvas Context
    const mockCtx = {
      getImageData: vi.fn().mockReturnValue({
        data: new Uint8ClampedArray(10 * 10 * 4),
      }),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(mockCtx);
  });

  it('should call injectApngMetadata during finalize', async () => {
    const metadata = { title: 'Hello', comment: 'World' };
    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, metadata }, canvas);
    await encoder.addFrame(0, 100);

    const blob = await encoder.finalize();
    const resultBuffer = new Uint8Array(await blob.arrayBuffer());

    const text = new TextDecoder().decode(resultBuffer);
    expect(text).toContain('Title');
    expect(text).toContain('Hello');
  });

  it('should throw in finalize when no frames were added and release buffers after finalize/cancel', async () => {
    const canvas = document.createElement('canvas');
    await encoder.init(mockOptions, canvas);

    await expect(encoder.finalize()).rejects.toThrow('No frames added');

    await encoder.init(mockOptions, canvas);
    await encoder.addFrame(0, 100);
    await encoder.finalize();

    // State was cleared in finalize(), so subsequent finalize() fails cleanly
    await expect(encoder.finalize()).rejects.toThrow('Encoder not initialized');

    await encoder.init(mockOptions, canvas);
    await encoder.addFrame(0, 100);
    encoder.cancel();
    await expect(encoder.finalize()).rejects.toThrow('Encoder not initialized');
  });

  it('should patch acTL num_plays when loop is false', () => {
    // Construct a mock APNG with signature + IHDR + acTL chunk (length 8) + IEND
    const testApng = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a, // Signature
      // acTL chunk: length 8, 'acTL', num_frames = 5, num_plays = 0, crc (placeholder)
      0x00,
      0x00,
      0x00,
      0x08,
      0x61,
      0x63,
      0x54,
      0x4c, // 'acTL'
      0x00,
      0x00,
      0x00,
      0x05, // num_frames = 5
      0x00,
      0x00,
      0x00,
      0x00, // num_plays = 0 (infinite)
      0x00,
      0x00,
      0x00,
      0x00, // CRC
    ]);

    const patched = setApngNumPlays(testApng, 1);
    const view = new DataView(
      patched.buffer,
      patched.byteOffset,
      patched.byteLength
    );
    // Offset for acTL: 8 bytes sig + 4 bytes length + 4 bytes type + 4 bytes num_frames = 20
    expect(view.getUint32(20, false)).toBe(1);
  });

  it('enforces MAX_APNG_BUFFER_BYTES before calling getImageData on overflow', async () => {
    // 4096 x 4096 x 4 = 64 MiB per frame; 4 frames = 256 MiB, 5th overflows
    const frameBytes = 4096 * 4096 * 4;
    const mockGetImageData = vi.fn().mockReturnValue({
      data: new Uint8ClampedArray(frameBytes),
    });
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: mockGetImageData,
    });

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, width: 4096, height: 4096 }, canvas);

    for (let i = 0; i < 4; i++) {
      await encoder.addFrame(i * 100, 100);
    }
    expect(mockGetImageData).toHaveBeenCalledTimes(4);

    await expect(encoder.addFrame(400, 100)).rejects.toThrow(
      new RegExp(
        `${Math.round(MAX_APNG_BUFFER_BYTES / (1024 * 1024))} MiB limit`
      )
    );
    // Overflow checked prior to getImageData allocation
    expect(mockGetImageData).toHaveBeenCalledTimes(4);
    await expect(encoder.finalize()).rejects.toThrow('Encoder not initialized');
  });

  it('collapses hold frames onto the hold frame delay and splits delays above 65535ms', async () => {
    const mockGetImageData = vi.fn().mockReturnValue({
      data: new Uint8ClampedArray(10 * 10 * 4).fill(255),
    });
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: mockGetImageData,
    });

    const canvas = document.createElement('canvas');
    await encoder.init(mockOptions, canvas);
    await encoder.addFrame(0, 100);

    encoder.prepareHold();
    await encoder.addHoldFrame(100, 30_000);
    await encoder.addHoldFrame(30_100, 30_000);
    await encoder.addHoldFrame(60_100, 10_000); // Total hold = 70_000ms (> 65535)

    // 1 animation frame + 1 captured hold frame (subsequent hold frames collapsed)
    expect(mockGetImageData).toHaveBeenCalledTimes(2);

    await encoder.finalize();
    const encodeCall = vi.mocked(UPNG.encode).mock.calls[0];
    const buffers = encodeCall[0];
    const delays = encodeCall[4];
    expect(buffers).toHaveLength(3);
    expect(buffers[1]).toBe(buffers[2]);
    expect(delays).toEqual([
      100,
      MAX_APNG_FRAME_DELAY_MS,
      70_000 - MAX_APNG_FRAME_DELAY_MS,
    ]);
  });

  it('accumulates fractional frame durations without drift and rejects invalid durations', async () => {
    const canvas = document.createElement('canvas');
    await encoder.init(mockOptions, canvas);

    await expect(encoder.addFrame(0, 0)).rejects.toThrow(
      /Invalid aPNG frame duration/
    );

    const frameDur = 1000 / 24;
    for (let i = 0; i < 6; i++) {
      await encoder.addFrame(i * frameDur, frameDur);
    }

    await encoder.finalize();
    const delays = vi.mocked(UPNG.encode).mock.calls[0][4];
    expect(delays).toEqual([42, 41, 42, 42, 41, 42]);
    expect(delays!.reduce((a, b) => a + b, 0)).toBe(250);
  });

  it('roundtrips collapsed >65535ms hold frames through real UPNG encode/decode without uint16 wrap', async () => {
    const actualUpng = (await vi.importActual('upng-js')) as
      typeof import('upng-js') | { default: typeof import('upng-js') };
    const realUpng = 'default' in actualUpng ? actualUpng.default : actualUpng;
    vi.mocked(UPNG.encode).mockImplementationOnce((...args) =>
      realUpng.encode(...args)
    );

    const px = new Uint8ClampedArray(20 * 20 * 4);
    for (let i = 0; i < px.length; i += 4) {
      px[i] = (i * 7) & 255;
      px[i + 1] = (i * 13) & 255;
      px[i + 2] = (i * 29) & 255;
      px[i + 3] = 255;
    }
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: vi.fn().mockReturnValue({ data: px }),
    });

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, width: 20, height: 20 }, canvas);
    await encoder.addFrame(0, 100);
    encoder.prepareHold();
    await encoder.addHoldFrame(100, 40_000);
    await encoder.addHoldFrame(40_100, 30_000);

    const blob = await encoder.finalize();
    const decoded = realUpng.decode(await blob.arrayBuffer());
    const totalDelay = decoded.frames.reduce((sum, f) => sum + f.delay, 0);
    expect(decoded.frames).toHaveLength(3);
    expect(totalDelay).toBe(70_100);
  });

  it('rejects non-finite/NaN dimensions and extreme or splitting-bypassing durations in O(1)', async () => {
    const canvas = document.createElement('canvas');
    await expect(
      encoder.init({ ...mockOptions, width: Number.NaN }, canvas)
    ).rejects.toThrow(/non-finite and invalid/i);

    await encoder.init(mockOptions, canvas);
    await expect(encoder.addFrame(0, Number.POSITIVE_INFINITY)).rejects.toThrow(
      /Invalid aPNG frame duration/
    );
    await expect(encoder.addFrame(0, 1e12)).rejects.toThrow(
      /Invalid aPNG frame duration/
    );

    // 4096x4096 = 64 MiB per frame => max 4 UPNG frame entries within 256 MiB budget.
    // Splitting a long hold into >4 chunks must fail before allocating/looping.
    const frameBytes = 4096 * 4096 * 4;
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: vi.fn().mockReturnValue({
        data: new Uint8ClampedArray(frameBytes),
      }),
    });
    await encoder.init({ ...mockOptions, width: 4096, height: 4096 }, canvas);
    await encoder.addFrame(0, 100);
    encoder.prepareHold();
    await encoder.addHoldFrame(100, 100);
    await expect(encoder.addHoldFrame(200, 300_000)).rejects.toThrow(
      /256 MiB limit/
    );
    await expect(encoder.finalize()).rejects.toThrow('Encoder not initialized');
  });

  it('passes aligned cnum values to UPNG.encode and roundtrips quantized & lossless APNGs', async () => {
    const mockGetImageData = vi.fn().mockReturnValue({
      data: new Uint8ClampedArray(10 * 10 * 4).fill(255),
    });
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: mockGetImageData,
    });
    const canvas = document.createElement('canvas');

    for (const preset of ['low', 'medium', 'high', 'very-high'] as const) {
      vi.mocked(UPNG.encode).mockClear();
      await encoder.init({ ...mockOptions, quality: preset }, canvas);
      await encoder.addFrame(0, 100);
      await encoder.finalize();
      expect(UPNG.encode).toHaveBeenCalledWith(
        expect.any(Array),
        10,
        10,
        APNG_COLOR_COUNT_MAP[preset],
        [100]
      );
    }

    // Invalid quality falls back to high (256)
    vi.mocked(UPNG.encode).mockClear();
    await encoder.init(
      {
        ...mockOptions,
        quality: 'invalid' as unknown as EncoderOptions['quality'],
      },
      canvas
    );
    await encoder.addFrame(0, 100);
    await encoder.finalize();
    expect(UPNG.encode).toHaveBeenCalledWith(
      expect.any(Array),
      10,
      10,
      256,
      [100]
    );

    // Real UPNG roundtrip for quantized (low/medium/high -> ctype 3) and lossless (very-high -> ctype 6)
    const actualUpng = (await vi.importActual('upng-js')) as
      typeof import('upng-js') | { default: typeof import('upng-js') };
    const realUpng = 'default' in actualUpng ? actualUpng.default : actualUpng;
    const gradientPx = new Uint8ClampedArray(24 * 24 * 4);
    for (let i = 0; i < gradientPx.length; i += 4) {
      const idx = i / 4;
      gradientPx[i] = (idx * 5) & 255;
      gradientPx[i + 1] = (idx * 11) & 255;
      gradientPx[i + 2] = (idx * 17) & 255;
      gradientPx[i + 3] = idx % 3 === 0 ? 128 : 255;
    }
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: vi.fn().mockReturnValue({ data: gradientPx }),
    });

    for (const [preset, expectedCtype] of [
      ['low', 3],
      ['medium', 3],
      ['high', 3],
      ['very-high', 6],
    ] as const) {
      vi.mocked(UPNG.encode).mockImplementationOnce((...args) =>
        realUpng.encode(...args)
      );
      await encoder.init(
        {
          ...mockOptions,
          width: 24,
          height: 24,
          loop: false,
          quality: preset,
          metadata: { title: 'Preset Test', comment: 'Roundtrip' },
        },
        canvas
      );
      await encoder.addFrame(0, 100);
      await encoder.addFrame(100, 100);
      const blob = await encoder.finalize();
      const decoded = realUpng.decode(await blob.arrayBuffer());
      expect(decoded.ctype).toBe(expectedCtype);
      expect(decoded.tabs.acTL?.num_plays).toBe(1);
      expect(decoded.tabs.tEXt?.Title).toBe('Preset Test');
      expect(decoded.tabs.tEXt?.Description).toContain('Roundtrip');
    }
  });
});
