import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  GifEncoder,
  GIF_MAX_COLORS_MAP,
  MAX_GIF_BUFFER_BYTES,
  MAX_GIF_FRAME_CENTISECONDS,
  injectGifMetadata,
  applyBayerPalette,
} from './GifEncoder';
import type { EncoderOptions } from './types';
import { makeEncoderOptions } from '../../test/fixtures';
import * as gifenc from 'gifenc';

const mockGifHeader = new Uint8Array([
  0x47,
  0x49,
  0x46,
  0x38,
  0x39,
  0x61,
  0x3b, // Header + trailer 0x3B
]);

describe('injectGifMetadata', () => {
  it('should return original buffer when metadata is undefined or empty', () => {
    expect(injectGifMetadata(mockGifHeader, undefined)).toBe(mockGifHeader);
    expect(injectGifMetadata(mockGifHeader, {})).toBe(mockGifHeader);
  });

  it('should inject title only when title is set', () => {
    const result = injectGifMetadata(mockGifHeader, { title: 'My Title' });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('My Title');
    expect(result[result.length - 1]).toBe(0x3b);
  });

  it('should inject comment only when comment is set', () => {
    const result = injectGifMetadata(mockGifHeader, { comment: 'My Comment' });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('My Comment');
    expect(result[result.length - 1]).toBe(0x3b);
  });

  it('should inject combined title and comment when both are set', () => {
    const result = injectGifMetadata(mockGifHeader, {
      title: 'My Title',
      comment: 'My Comment',
    });
    const text = new TextDecoder().decode(result);
    expect(text).toContain('My Title - My Comment');
    expect(result[result.length - 1]).toBe(0x3b);
  });

  it('should use custom sourceLabel in default attribution comment', () => {
    const result = injectGifMetadata(
      mockGifHeader,
      { comment: 'Lottie clip' },
      'Lottie JSON'
    );
    const text = new TextDecoder().decode(result);
    expect(text).toContain(
      'Lottie clip | Converted from Lottie JSON by svg-to-video'
    );
    expect(result[result.length - 1]).toBe(0x3b);
  });
});

vi.mock('gifenc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('gifenc')>();
  return {
    ...actual,
    quantize: vi.fn(),
    applyPalette: vi.fn(),
    GIFEncoder: vi.fn().mockReturnValue({
      writeFrame: vi.fn(),
      finish: vi.fn(),
      buffer: new Uint8Array(),
    }),
  };
});

describe('GifEncoder', () => {
  let encoder: GifEncoder;
  const mockOptions = makeEncoderOptions({
    width: 10,
    height: 10,
    fps: 10,
    isTransparent: true,
    mimeType: 'image/gif',
    format: 'gif',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    encoder = new GifEncoder();

    // Mock Canvas Context
    const mockCtx = {
      getImageData: vi.fn().mockReturnValue({
        data: new Uint8ClampedArray(10 * 10 * 4),
      }),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(mockCtx);
  });

  it('should reserve index 0 for transparent color and quantize opaque pixels with rgb565', async () => {
    const opaquePalette: number[][] = Array.from({ length: 255 }, () => [
      255, 0, 0, 255,
    ]);
    vi.mocked(gifenc.quantize).mockReturnValue(opaquePalette);
    vi.mocked(gifenc.applyPalette).mockReturnValue(new Uint8Array(100));

    // Mock Canvas Context with some opaque pixels (alpha = 255)
    const frameData = new Uint8ClampedArray(10 * 10 * 4);
    for (let i = 0; i < frameData.length; i += 4) {
      frameData[i] = 255;
      frameData[i + 1] = 0;
      frameData[i + 2] = 0;
      frameData[i + 3] = i < 200 ? 0 : 255; // 50 transparent pixels, 50 opaque pixels
    }
    const mockCtx = {
      getImageData: vi.fn().mockReturnValue({ data: frameData }),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(mockCtx);

    const canvas = document.createElement('canvas');
    canvas.width = 10;
    canvas.height = 10;
    await encoder.init(mockOptions, canvas);
    await encoder.addFrame(0, 100);

    await expect(encoder.finalize()).resolves.toBeDefined();

    // Verify quantize was called with default high (192) colors and rgb565 format
    expect(gifenc.quantize).toHaveBeenCalledWith(
      expect.any(Uint8ClampedArray),
      192,
      { format: 'rgb565' }
    );

    // Verify GIFEncoder was called with transparentIndex 0 and palette prepended with [0,0,0,0]
    const mockGifObj = vi.mocked(gifenc.GIFEncoder)();
    expect(mockGifObj.writeFrame).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      10,
      10,
      expect.objectContaining({
        transparent: true,
        transparentIndex: 0,
        palette: expect.arrayContaining([[0, 0, 0, 0]]),
      })
    );
  });

  it('should handle completely transparent frames without calling quantize', async () => {
    // Canvas with all alpha = 0
    const frameData = new Uint8ClampedArray(10 * 10 * 4); // all zeroes
    const mockCtx = {
      getImageData: vi.fn().mockReturnValue({ data: frameData }),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(mockCtx);

    const canvas = document.createElement('canvas');
    await encoder.init(mockOptions, canvas);
    await encoder.addFrame(0, 100);

    await encoder.finalize();

    expect(gifenc.quantize).not.toHaveBeenCalled();

    const mockGifObj = vi.mocked(gifenc.GIFEncoder)();
    expect(mockGifObj.writeFrame).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      10,
      10,
      expect.objectContaining({
        transparent: true,
        transparentIndex: 0,
        palette: [[0, 0, 0, 0]],
      })
    );
  });

  it('should quantize default high (192) colors with rgb565 when isTransparent is false', async () => {
    const fullPalette: number[][] = Array.from({ length: 192 }, () => [
      0, 255, 0, 255,
    ]);
    vi.mocked(gifenc.quantize).mockReturnValue(fullPalette);
    vi.mocked(gifenc.applyPalette).mockReturnValue(new Uint8Array(100));

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);
    await encoder.addFrame(0, 100);

    await encoder.finalize();

    expect(gifenc.quantize).toHaveBeenCalledWith(
      expect.any(Uint8ClampedArray),
      192,
      { format: 'rgb565' }
    );

    const mockGifObj = vi.mocked(gifenc.GIFEncoder)();
    expect(mockGifObj.writeFrame).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      10,
      10,
      expect.not.objectContaining({
        transparent: true,
      })
    );
  });

  it('maps quality presets to distinct palette sizes and clamps transparent very-high to 255 colors', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 10;
    canvas.height = 10;

    const opaqueData = new Uint8ClampedArray(10 * 10 * 4).fill(255);
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: vi.fn().mockReturnValue({ data: opaqueData }),
    });

    for (const preset of ['low', 'medium', 'high', 'very-high'] as const) {
      const expectedOpaque = GIF_MAX_COLORS_MAP[preset];
      const expectedTransparent = Math.min(expectedOpaque, 255);

      vi.mocked(gifenc.quantize).mockReturnValue(
        Array.from({ length: expectedOpaque }, () => [10, 20, 30, 255])
      );
      await encoder.init(
        { ...mockOptions, isTransparent: false, quality: preset },
        canvas
      );
      await encoder.addFrame(0, 100);
      await encoder.finalize();
      expect(gifenc.quantize).toHaveBeenLastCalledWith(
        expect.any(Uint8ClampedArray),
        expectedOpaque,
        { format: 'rgb565' }
      );

      vi.mocked(gifenc.quantize).mockReturnValue(
        Array.from({ length: expectedTransparent }, () => [10, 20, 30, 255])
      );
      await encoder.init(
        { ...mockOptions, isTransparent: true, quality: preset },
        canvas
      );
      await encoder.addFrame(0, 100);
      await encoder.finalize();
      expect(gifenc.quantize).toHaveBeenLastCalledWith(
        expect.any(Uint8ClampedArray),
        expectedTransparent,
        { format: 'rgb565' }
      );
    }

    // Invalid quality falls back to high (192)
    vi.mocked(gifenc.quantize).mockReturnValue(
      Array.from({ length: 192 }, () => [10, 20, 30, 255])
    );
    await encoder.init(
      {
        ...mockOptions,
        isTransparent: false,
        quality: 'bogus' as unknown as EncoderOptions['quality'],
      },
      canvas
    );
    await encoder.addFrame(0, 100);
    await encoder.finalize();
    expect(gifenc.quantize).toHaveBeenLastCalledWith(
      expect.any(Uint8ClampedArray),
      192,
      { format: 'rgb565' }
    );
  });

  it('should call injectGifMetadata during finalize when metadata is provided', async () => {
    const palette: number[][] = Array.from({ length: 256 }, () => [
      0, 0, 0, 255,
    ]);
    vi.mocked(gifenc.quantize).mockReturnValue(palette);
    vi.mocked(gifenc.applyPalette).mockReturnValue(new Uint8Array(100));

    // Mock GIF buffer ending with trailer 0x3B
    const initialBuffer = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b,
    ]);
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: vi.fn(),
      finish: vi.fn(),
      buffer: initialBuffer.buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn(),
    }));

    const metadata = { title: 'Hello', comment: 'World' };
    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, metadata }, canvas);
    await encoder.addFrame(0, 100);

    const blob = await encoder.finalize();
    const resultBuffer = new Uint8Array(await blob.arrayBuffer());

    // Content check: "Hello - World"
    const text = new TextDecoder().decode(resultBuffer);
    expect(text).toContain('Hello - World');
  });

  it('should pass repeat: -1 when loop option is false', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b]).buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, loop: false }, canvas);
    await encoder.addFrame(0, 100);

    await encoder.finalize();

    expect(mockWriteFrame).toHaveBeenCalledWith(
      expect.anything(),
      10,
      10,
      expect.objectContaining({ repeat: -1 })
    );
  });

  it('should pass repeat: 0 when loop option is true or omitted', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b]).buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, loop: true }, canvas);
    await encoder.addFrame(0, 100);

    await encoder.finalize();

    expect(mockWriteFrame).toHaveBeenCalledWith(
      expect.anything(),
      10,
      10,
      expect.objectContaining({ repeat: 0 })
    );
  });

  it('should defer frame write until next distinct frame or finalize and emit per-frame palettes without repeat after frame 0', async () => {
    const mockWriteFrame = vi.fn();
    const mockFinish = vi.fn();
    const expectedBytes = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x3b,
    ]);
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: mockFinish,
      buffer: new ArrayBuffer(64),
      bytes: vi.fn().mockReturnValue(expectedBytes),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));

    const transparentFrame = new Uint8ClampedArray(10 * 10 * 4);
    const opaqueFrame = new Uint8ClampedArray(10 * 10 * 4).fill(255);
    const mockGetImageData = vi
      .fn()
      .mockReturnValueOnce({ data: transparentFrame })
      .mockReturnValueOnce({ data: opaqueFrame });
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: mockGetImageData,
    });

    vi.mocked(gifenc.quantize).mockReturnValue([[255, 255, 255, 255]]);

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, loop: false }, canvas);

    // Frame 0: completely transparent -> held in pendingFrame until next distinct frame or finalize
    await encoder.addFrame(0, 100);
    expect(mockWriteFrame).not.toHaveBeenCalled();

    // Frame 1: opaque -> flushes Frame 0 (with repeat: -1) and queues Frame 1
    await encoder.addFrame(100, 100);
    expect(mockWriteFrame).toHaveBeenCalledTimes(1);
    expect(mockWriteFrame).toHaveBeenNthCalledWith(
      1,
      expect.any(Uint8Array),
      10,
      10,
      expect.objectContaining({
        palette: [[0, 0, 0, 0]],
        repeat: -1,
        transparent: true,
        transparentIndex: 0,
      })
    );
    expect(gifenc.quantize).toHaveBeenCalledTimes(1);

    const blob = await encoder.finalize();
    expect(mockWriteFrame).toHaveBeenCalledTimes(2);
    const secondCallOpts = mockWriteFrame.mock.calls[1][3];
    expect(secondCallOpts.palette).toEqual([
      [0, 0, 0, 0],
      [255, 255, 255, 255],
    ]);
    expect(secondCallOpts.repeat).toBeUndefined();
    expect(mockFinish).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(expectedBytes);
  });

  it('should throw in finalize when no frames were added and discard unflushed frame on cancel', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new ArrayBuffer(0),
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));

    const canvas = document.createElement('canvas');
    await encoder.init(mockOptions, canvas);

    await expect(encoder.finalize()).rejects.toThrow('No frames added');

    await encoder.init(mockOptions, canvas);
    await encoder.addFrame(0, 100);
    encoder.cancel();

    expect(mockWriteFrame).not.toHaveBeenCalled();
    await expect(encoder.finalize()).rejects.toThrow('Encoder not initialized');
  });

  it('accumulates centisecond frame durations without drift at 24fps and 60fps and clamps extreme delays', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b]).buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));
    vi.mocked(gifenc.quantize).mockReturnValue([[0, 0, 0, 255]]);

    let frameCounter = 0;
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: vi.fn(() => {
        const data = new Uint8ClampedArray(10 * 10 * 4).fill(255);
        data[0] = frameCounter++ & 0xff;
        return { data };
      }),
    });

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);

    await expect(encoder.addFrame(0, 0)).rejects.toThrow(
      /Invalid GIF frame duration/
    );

    // 24fps: 6 distinct frames = 250ms exact
    const dur24 = 1000 / 24;
    for (let i = 0; i < 6; i++) {
      await encoder.addFrame(i * dur24, dur24);
    }
    await encoder.finalize();
    const delays24 = mockWriteFrame.mock.calls.map((c) => c[3].delay);
    expect(delays24).toEqual([40, 40, 50, 40, 40, 40]);
    expect(delays24.reduce((a, b) => a + b, 0)).toBe(250);

    // 60fps: 3 distinct frames = 50ms exact
    mockWriteFrame.mockClear();
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);
    const dur60 = 1000 / 60;
    for (let i = 0; i < 3; i++) {
      await encoder.addFrame(i * dur60, dur60);
    }
    await encoder.finalize();
    const delays60 = mockWriteFrame.mock.calls.map((c) => c[3].delay);
    expect(delays60).toEqual([20, 10, 20]);
    expect(delays60.reduce((a, b) => a + b, 0)).toBe(50);

    // Extreme single-frame duration clamped to uint16 centisecond ceiling
    mockWriteFrame.mockClear();
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);
    await encoder.addFrame(0, 999_999);
    await encoder.finalize();
    expect(mockWriteFrame.mock.calls[0][3].delay).toBe(
      MAX_GIF_FRAME_CENTISECONDS * 10
    );
  });

  it('enforces MAX_GIF_BUFFER_BYTES on flush and cancels encoder on overflow', async () => {
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: vi.fn(),
      finish: vi.fn(),
      buffer: new ArrayBuffer(0),
      bytes: vi.fn(),
      bytesView: vi
        .fn()
        .mockReturnValue(new Uint8Array(MAX_GIF_BUFFER_BYTES + 1)),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));
    vi.mocked(gifenc.quantize).mockReturnValue([[0, 0, 0, 255]]);

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);
    await encoder.addFrame(0, 100);

    await expect(encoder.finalize()).rejects.toThrow(
      new RegExp(
        `${Math.round(MAX_GIF_BUFFER_BYTES / (1024 * 1024))} MiB limit`
      )
    );
    await expect(encoder.finalize()).rejects.toThrow('Encoder not initialized');
  });

  it('coalesces identical consecutive animation frames without re-quantizing', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b]).buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));
    vi.mocked(gifenc.quantize).mockReturnValue([[10, 20, 30, 255]]);

    const frameA = new Uint8ClampedArray(10 * 10 * 4).fill(10);
    const frameB = new Uint8ClampedArray(10 * 10 * 4).fill(200);
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData: vi
        .fn()
        .mockReturnValueOnce({ data: frameA })
        .mockReturnValueOnce({ data: new Uint8ClampedArray(frameA) })
        .mockReturnValueOnce({ data: new Uint8ClampedArray(frameA) })
        .mockReturnValueOnce({ data: frameB }),
    });

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);

    await encoder.addFrame(0, 100);
    await encoder.addFrame(100, 100);
    await encoder.addFrame(200, 150);
    await encoder.addFrame(350, 50);
    await encoder.finalize();

    expect(gifenc.quantize).toHaveBeenCalledTimes(2);
    expect(mockWriteFrame).toHaveBeenCalledTimes(2);
    expect(mockWriteFrame.mock.calls[0][3].delay).toBe(350);
    expect(mockWriteFrame.mock.calls[1][3].delay).toBe(50);
  });

  it('coalesces trailing hold frames into matching last animation frame and skips extra quantization', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b]).buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));
    vi.mocked(gifenc.quantize).mockReturnValue([[40, 50, 60, 255]]);

    const frameA = new Uint8ClampedArray(10 * 10 * 4).fill(40);
    const getImageData = vi
      .fn()
      .mockReturnValueOnce({ data: frameA })
      .mockReturnValueOnce({ data: new Uint8ClampedArray(frameA) });
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData,
    });

    const canvas = document.createElement('canvas');
    await encoder.init({ ...mockOptions, isTransparent: false }, canvas);

    await encoder.addFrame(0, 100);
    encoder.prepareHold();
    await encoder.addHoldFrame(100, 100);
    await encoder.addHoldFrame(200, 200);
    await encoder.addHoldFrame(400, 300);
    await encoder.finalize();

    // getImageData called once for addFrame + once on first addHoldFrame; skipped for trailing hold ticks
    expect(getImageData).toHaveBeenCalledTimes(2);
    expect(gifenc.quantize).toHaveBeenCalledTimes(1);
    expect(mockWriteFrame).toHaveBeenCalledTimes(1);
    expect(mockWriteFrame.mock.calls[0][3].delay).toBe(700);
  });

  it('captures a distinct hold pose once and splits hold delays exceeding MAX_GIF_FRAME_CENTISECONDS', async () => {
    const mockWriteFrame = vi.fn();
    vi.mocked(gifenc.GIFEncoder).mockImplementation(() => ({
      writeFrame: mockWriteFrame,
      finish: vi.fn(),
      buffer: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x3b]).buffer,
      bytes: vi.fn(),
      bytesView: vi.fn(),
      writeHeader: vi.fn(),
      reset: vi.fn(),
      stream: vi.fn() as never,
    }));
    vi.mocked(gifenc.quantize).mockReturnValue([[90, 90, 90, 255]]);

    const frameA = new Uint8ClampedArray(10 * 10 * 4).fill(10);
    const holdPose = new Uint8ClampedArray(10 * 10 * 4).fill(90);
    const getImageData = vi
      .fn()
      .mockReturnValueOnce({ data: frameA })
      .mockReturnValueOnce({ data: holdPose });
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      getImageData,
    });

    const canvas = document.createElement('canvas');
    await encoder.init(
      { ...mockOptions, isTransparent: false, loop: false },
      canvas
    );

    await encoder.addFrame(0, 100);
    encoder.prepareHold();
    await encoder.addHoldFrame(100, 400_000);
    await encoder.addHoldFrame(400_100, 400_000);
    await encoder.finalize();

    expect(getImageData).toHaveBeenCalledTimes(2);
    expect(gifenc.quantize).toHaveBeenCalledTimes(2);
    expect(mockWriteFrame).toHaveBeenCalledTimes(3);
    expect(mockWriteFrame.mock.calls[0][3]).toEqual(
      expect.objectContaining({ delay: 100, repeat: -1 })
    );
    expect(mockWriteFrame.mock.calls[1][3].delay).toBe(
      MAX_GIF_FRAME_CENTISECONDS * 10
    );
    expect(mockWriteFrame.mock.calls[1][3].repeat).toBeUndefined();
    expect(mockWriteFrame.mock.calls[2][3].delay).toBe(
      800_000 - MAX_GIF_FRAME_CENTISECONDS * 10
    );
    expect(mockWriteFrame.mock.calls[2][3].repeat).toBeUndefined();
    expect(mockWriteFrame.mock.calls[2][3].palette).toBe(
      mockWriteFrame.mock.calls[1][3].palette
    );
  });
});

describe('applyBayerPalette', () => {
  it('should map transparent pixels to index 0 when isTransparent is true', () => {
    const palette = [
      [0, 0, 0, 0],
      [255, 0, 0],
    ];
    // 2x2 image: pixel 0 transparent, pixel 1 opaque red
    const frameData = new Uint8ClampedArray([
      0,
      0,
      0,
      0, // transparent
      255,
      0,
      0,
      255, // red
      0,
      0,
      0,
      50, // transparent (< 128)
      255,
      0,
      0,
      200, // red (>= 128)
    ]);
    const colorCache = new Map<number, number>();
    const indices = applyBayerPalette(
      frameData,
      2,
      2,
      palette,
      true,
      colorCache
    );

    expect(indices[0]).toBe(0);
    expect(indices[1]).toBe(1);
    expect(indices[2]).toBe(0);
    expect(indices[3]).toBe(1);
  });

  it('should strictly test alpha threshold boundary at 127 vs 128', () => {
    const palette = [
      [0, 0, 0, 0],
      [255, 0, 0],
    ];
    // 2x1 image: pixel 0 with alpha=127 (transparent), pixel 1 with alpha=128 (opaque)
    const frameData = new Uint8ClampedArray([
      255,
      0,
      0,
      127, // boundary: < 128 should map to 0
      255,
      0,
      0,
      128, // boundary: >= 128 should map to 1
    ]);
    const colorCache = new Map<number, number>();
    const indices = applyBayerPalette(
      frameData,
      2,
      1,
      palette,
      true,
      colorCache
    );

    expect(indices[0]).toBe(0);
    expect(indices[1]).toBe(1);
  });

  it('should apply ordered dithering to smooth gradients', () => {
    const palette = [
      [0, 0, 0],
      [255, 255, 255],
    ];
    // A mid-gray image (128, 128, 128)
    const frameData = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < frameData.length; i += 4) {
      frameData[i] = 128;
      frameData[i + 1] = 128;
      frameData[i + 2] = 128;
      frameData[i + 3] = 255;
    }
    const colorCache = new Map<number, number>();
    const indices = applyBayerPalette(
      frameData,
      8,
      8,
      palette,
      false,
      colorCache
    );

    // Dithering creates a pattern containing both index 0 (black) and index 1 (white)
    const hasZero = indices.some((idx) => idx === 0);
    const hasOne = indices.some((idx) => idx === 1);
    expect(hasZero).toBe(true);
    expect(hasOne).toBe(true);
  });
});
