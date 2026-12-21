import { describe, it, expect } from 'vitest';
import {
  compositeFrame,
  compositePixelBuffer,
} from '@shared/canvasCompositing';

describe('compositeFrame (real Canvas2D pixel math)', () => {
  it('preserves source alpha across <128 and >=128 pixels and blends edge RGB against matte color', () => {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = 4;
    srcCanvas.height = 1;
    const srcCtx = srcCanvas.getContext('2d', { alpha: true })!;
    // Pixel 0: alpha=0 (fully transparent)
    // Pixel 1: alpha=77 (~0.30, below 128 cutoff — previously boosted above 128!)
    // Pixel 2: alpha=191 (~0.75, above 128 cutoff — blue over red matte)
    // Pixel 3: alpha=255 (fully opaque blue)
    srcCtx.putImageData(
      new ImageData(
        new Uint8ClampedArray([
          0, 0, 255, 0, 0, 0, 255, 77, 0, 0, 255, 191, 0, 0, 255, 255,
        ]),
        4,
        1
      ),
      0,
      0
    );

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = 4;
    dstCanvas.height = 1;
    const dstCtx = dstCanvas.getContext('2d', { alpha: true })!;

    compositeFrame(dstCtx, srcCanvas, 4, 1, '#ff0000', true);

    const out = dstCtx.getImageData(0, 0, 4, 1).data;
    // Pixel 0: transparent
    expect(out[3]).toBe(0);
    // Pixel 1: alpha remains ~77 (< 128), preventing halo promotion
    expect(out[7]).toBeGreaterThanOrEqual(74);
    expect(out[7]).toBeLessThanOrEqual(80);
    expect(out[7]).toBeLessThan(128);
    // Pixel 2: alpha remains ~191 and straight RGB blends ~75% blue + ~25% red
    expect(out[11]).toBeGreaterThanOrEqual(188);
    expect(out[11]).toBeLessThanOrEqual(194);
    expect(out[8]).toBeGreaterThan(50);
    expect(out[8]).toBeLessThan(75);
    expect(out[10]).toBeGreaterThan(175);
    // Pixel 3: opaque blue unchanged
    expect(out[12]).toBe(0);
    expect(out[14]).toBe(255);
    expect(out[15]).toBe(255);
  });

  it('guarantees non-eroded destination alpha when backgroundColor is translucent', () => {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = 1;
    srcCanvas.height = 1;
    const srcCtx = srcCanvas.getContext('2d', { alpha: true })!;
    srcCtx.putImageData(
      new ImageData(new Uint8ClampedArray([0, 0, 255, 191]), 1, 1),
      0,
      0
    );

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = 1;
    dstCanvas.height = 1;
    const dstCtx = dstCanvas.getContext('2d', { alpha: true })!;

    compositeFrame(dstCtx, srcCanvas, 1, 1, 'rgba(255, 0, 0, 0.5)', true);

    const out = dstCtx.getImageData(0, 0, 1, 1).data;
    expect(out[3]).toBeGreaterThanOrEqual(188);
    expect(out[3]).toBeLessThanOrEqual(194);
  });

  it('composites raw RGBA pixel buffers through compositePixelBuffer with alpha-preserving matting', () => {
    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = 2;
    scratchCanvas.height = 1;
    const scratchCtx = scratchCanvas.getContext('2d', { alpha: true })!;

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = 2;
    dstCanvas.height = 1;
    const dstCtx = dstCanvas.getContext('2d', { alpha: true })!;

    const pixels = new Uint8ClampedArray([0, 0, 255, 77, 0, 0, 255, 191])
      .buffer;
    compositePixelBuffer(
      dstCtx,
      2,
      1,
      pixels,
      2,
      1,
      () => ({ canvas: scratchCanvas, ctx: scratchCtx }),
      '#ff0000',
      true
    );

    const out = dstCtx.getImageData(0, 0, 2, 1).data;
    expect(out[3]).toBeLessThan(128);
    expect(out[7]).toBeGreaterThanOrEqual(188);
    expect(out[4]).toBeGreaterThan(50);
  });

  it('applies DEFAULT_GIF_MATTE_COLOR (#ffffff) in compositePixelBuffer when backgroundColor is empty and needsColorKeying is true', () => {
    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = 2;
    scratchCanvas.height = 1;
    const scratchCtx = scratchCanvas.getContext('2d', { alpha: true })!;

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = 2;
    dstCanvas.height = 1;
    const dstCtx = dstCanvas.getContext('2d', { alpha: true })!;

    const pixels = new Uint8ClampedArray([0, 0, 255, 77, 0, 0, 255, 191])
      .buffer;
    compositePixelBuffer(
      dstCtx,
      2,
      1,
      pixels,
      2,
      1,
      () => ({ canvas: scratchCanvas, ctx: scratchCtx }),
      '',
      true
    );

    const out = dstCtx.getImageData(0, 0, 2, 1).data;
    expect(out[3]).toBeLessThan(128);
    expect(out[7]).toBeGreaterThanOrEqual(188);
    // White #ffffff matte increases red & green channels symmetrically (~64)
    expect(out[4]).toBeGreaterThan(50);
    expect(out[5]).toBeGreaterThan(50);
  });
});
