import { describe, it, expect } from 'vitest';
import {
  assertCanvasDimensions,
  DEFAULT_FALLBACK_DIMENSIONS,
  DEFAULT_FALLBACK_PRESET,
  evenDimensionFloor,
  formatRequiresEvenDimensions,
  getFinalPoseTimeMs,
  getFrameFilename,
  getFrameTimeMs,
  isValidCanvasDimensions,
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
  resolveCliOutputDimensions,
  resolveWebOutputDimensions,
} from './dimensionUtils.js';

describe('dimensionUtils', () => {
  it('exposes consistent default fallback and canvas bounds', () => {
    expect(DEFAULT_FALLBACK_PRESET).toBe('720p');
    expect(DEFAULT_FALLBACK_DIMENSIONS).toEqual({ width: 1280, height: 720 });
    expect(MAX_CANVAS_DIMENSION).toBe(7680);
    expect(MAX_CANVAS_PIXELS).toBe(7680 * 4320);
  });

  it('validates and asserts canvas dimensions with clear errors', () => {
    expect(isValidCanvasDimensions(1920, 1080)).toBe(true);
    expect(isValidCanvasDimensions(0, 1080)).toBe(false);
    expect(isValidCanvasDimensions(7681, 100)).toBe(false);
    expect(isValidCanvasDimensions(7680, 4321)).toBe(false);

    expect(assertCanvasDimensions(100, 100, 'SVG')).toEqual({
      width: 100,
      height: 100,
    });
    expect(() => assertCanvasDimensions(0, 100, 'SVG')).toThrow(
      'below minimum'
    );
    expect(() => assertCanvasDimensions(7681, 100, 'SVG')).toThrow(
      'exceed safe browser canvas limits'
    );
    expect(() => assertCanvasDimensions(NaN, 100, 'SVG')).toThrow('non-finite');
    expect(() =>
      assertCanvasDimensions(100.5, 100, 'SVG', { requireInteger: true })
    ).toThrow('integer pixel values');
  });

  it('resolves Web output dimensions without collapsing small positive inputs to zero', () => {
    expect(
      resolveWebOutputDimensions(1920, 1080, { preset: '720p', scale: 1 })
    ).toEqual({ width: 1280, height: 720 });
    expect(
      resolveWebOutputDimensions(500, 300, { preset: '1080p', scale: 1 })
    ).toEqual({ width: 1800, height: 1080 });
    expect(
      resolveWebOutputDimensions(49, 49, { preset: '720p', scale: 1 })
    ).toEqual({ width: 720, height: 720 });
    expect(
      resolveWebOutputDimensions(39, 39, { preset: '720p', scale: 1 })
    ).toEqual({ width: 720, height: 720 });
    expect(
      resolveWebOutputDimensions(535, 535, { preset: '1080p', scale: 1 })
    ).toEqual({ width: 1080, height: 1080 });
    expect(
      resolveWebOutputDimensions(1, 1, { preset: 'original', scale: 1 })
    ).toEqual({ width: 2, height: 2 });
    expect(
      resolveWebOutputDimensions(2, 2000, { preset: '720p', scale: 1 })
    ).toEqual({ width: 2, height: 720 });

    // Non-positive or non-finite inputs remain 0x0 so callers reject invalid state
    expect(
      resolveWebOutputDimensions(0, 0, { preset: 'original', scale: 1 })
    ).toEqual({ width: 0, height: 0 });
    expect(
      resolveWebOutputDimensions(NaN, 100, { preset: '1080p', scale: 1 })
    ).toEqual({ width: 0, height: 0 });
  });

  it('aligns CLI 720p/1080p presets with Web Studio proportional fit and supports custom WxH', () => {
    expect(
      resolveCliOutputDimensions({
        resolutionPreset: '1080p',
        origWidth: 500,
        origHeight: 300,
        scaleFactor: 1,
      })
    ).toEqual({ width: 1800, height: 1080, adjustedForCodec: false });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: '720p',
        origWidth: 100,
        origHeight: 100,
        scaleFactor: 1,
      })
    ).toEqual({ width: 720, height: 720, adjustedForCodec: false });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: '720p',
        origWidth: 301,
        origHeight: 700,
        scaleFactor: 1,
        requireEven: true,
      })
    ).toEqual({
      ...resolveWebOutputDimensions(301, 700, { preset: '720p', scale: 1 }),
      adjustedForCodec: true,
    });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: '720p',
        origWidth: 301,
        origHeight: 700,
        scaleFactor: 1,
        requireEven: false,
      })
    ).toEqual({ width: 310, height: 720, adjustedForCodec: false });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: '1920x1080',
        origWidth: 500,
        origHeight: 300,
        scaleFactor: 1,
      })
    ).toEqual({ width: 1920, height: 1080, adjustedForCodec: false });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: '1080p',
        origWidth: 0,
        origHeight: 0,
        scaleFactor: 1,
      })
    ).toEqual({ width: 0, height: 0, adjustedForCodec: false });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: 'original',
        origWidth: 101,
        origHeight: 101,
        scaleFactor: 1,
        requireEven: true,
      })
    ).toEqual({ width: 100, height: 100, adjustedForCodec: true });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: 'original',
        origWidth: 1,
        origHeight: 1,
        scaleFactor: 1,
        requireEven: true,
      })
    ).toEqual({ width: 2, height: 2, adjustedForCodec: true });

    expect(
      resolveCliOutputDimensions({
        resolutionPreset: 'original',
        origWidth: 101,
        origHeight: 101,
        scaleFactor: 1,
        requireEven: false,
      })
    ).toEqual({ width: 101, height: 101, adjustedForCodec: false });

    expect(formatRequiresEvenDimensions('mp4', false)).toBe(true);
    expect(formatRequiresEvenDimensions('gif', true)).toBe(false);
    expect(formatRequiresEvenDimensions('mov', false)).toBe(true);
    expect(formatRequiresEvenDimensions('mov', true)).toBe(false);
    expect(evenDimensionFloor(1)).toBe(2);
    expect(evenDimensionFloor(0)).toBe(0);
  });

  it('computes frame and final-pose timestamps consistently', () => {
    expect(getFrameTimeMs(1, 10)).toBe(0);
    expect(getFrameTimeMs(10, 10)).toBe(900);
    expect(getFrameTimeMs(1, 0)).toBe(0);
    expect(getFinalPoseTimeMs(10, 10)).toBe(900);
    expect(getFinalPoseTimeMs(6, 10)).toBe(500);
    expect(getFinalPoseTimeMs(0, 10)).toBe(0);
  });

  it('zero-pads frame filenames without truncating wider frame numbers', () => {
    expect(getFrameFilename(1, 1)).toBe('1.png');
    expect(getFrameFilename(3, 1)).toBe('3.png');
    expect(getFrameFilename(1, 2)).toBe('01.png');
    expect(getFrameFilename(1, 3)).toBe('001.png');
    expect(getFrameFilename(7, 3)).toBe('007.png');
    expect(getFrameFilename(12, 3)).toBe('012.png');
    expect(getFrameFilename(100, 3)).toBe('100.png');
    expect(getFrameFilename(7, 4)).toBe('0007.png');
    expect(getFrameFilename(1000, 3)).toBe('1000.png');
  });
});
