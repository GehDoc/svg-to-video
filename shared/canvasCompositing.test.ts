import { describe, it, expect, vi } from 'vitest';
import {
  compositeFrame,
  DEFAULT_GIF_MATTE_COLOR,
} from './canvasCompositing.js';

describe('compositeFrame', () => {
  const mockImage = {} as CanvasImageSource;

  it('should clear canvas and draw image directly when no backgroundColor is provided', () => {
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      globalCompositeOperation: 'source-over',
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    compositeFrame(ctx, mockImage, 100, 100);

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).toHaveBeenCalledWith(mockImage, 0, 0, 100, 100);
  });

  it('should fill solid background when backgroundColor is provided and needsColorKeying is false', () => {
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      globalCompositeOperation: 'source-over',
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    compositeFrame(ctx, mockImage, 200, 150, '#123456', false);

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 200, 150);
    expect(ctx.fillStyle).toBe('#123456');
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 200, 150);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).toHaveBeenCalledWith(mockImage, 0, 0, 200, 150);
  });

  it('should perform destination-over + destination-in matting without boosting alpha when needsColorKeying is true', () => {
    const ops: string[] = [];
    const fillStyles: string[] = [];
    let gco = 'multiply';
    let currentFill = '';
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(() => ops.push(`drawImage:${gco}`)),
      fillRect: vi.fn(() => {
        ops.push(`fillRect:${gco}`);
        fillStyles.push(currentFill);
      }),
      get globalCompositeOperation() {
        return gco;
      },
      set globalCompositeOperation(val: string) {
        gco = val;
      },
      get fillStyle() {
        return currentFill;
      },
      set fillStyle(val: string) {
        currentFill = val;
      },
    } as unknown as CanvasRenderingContext2D;

    compositeFrame(ctx, mockImage, 300, 200, '#ff0000', true);

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 300, 200);
    expect(fillStyles).toEqual(['#ff0000', DEFAULT_GIF_MATTE_COLOR]);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    expect(ops).toEqual([
      'drawImage:source-over',
      'fillRect:destination-over',
      'fillRect:destination-over',
      'drawImage:destination-in',
    ]);
  });

  it('falls back to DEFAULT_GIF_MATTE_COLOR when backgroundColor is empty and needsColorKeying is true', () => {
    const fillStyles: string[] = [];
    let currentFill = '';
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      fillRect: vi.fn(() => fillStyles.push(currentFill)),
      globalCompositeOperation: 'source-over',
      get fillStyle() {
        return currentFill;
      },
      set fillStyle(val: string) {
        currentFill = val;
      },
    } as unknown as CanvasRenderingContext2D;

    compositeFrame(ctx, mockImage, 100, 100, '', true);

    expect(fillStyles).toEqual([
      DEFAULT_GIF_MATTE_COLOR,
      DEFAULT_GIF_MATTE_COLOR,
    ]);
  });
});
