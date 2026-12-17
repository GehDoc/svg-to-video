/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { calculateFinalDimensions } from './useRenderer';
import { parseSvgDimensions } from '@shared/analyzeSvgAnimation.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from '@shared/dimensionUtils.js';

describe('useRenderer helpers', () => {
  describe('parseSvgDimensions', () => {
    it('should parse width and height attributes', () => {
      const svg = '<svg width="100" height="200"></svg>';
      expect(parseSvgDimensions(svg)).toEqual({
        width: 100,
        height: 200,
        isDimensionsDetected: true,
      });
    });

    it('should parse viewBox if width and height are percentage values', () => {
      const svg =
        '<svg width="100%" height="100%" viewBox="0 0 400 400"></svg>';
      expect(parseSvgDimensions(svg)).toEqual({
        width: 400,
        height: 400,
        isDimensionsDetected: true,
      });
    });

    it('should parse viewBox if attributes are missing', () => {
      const svg = '<svg viewBox="0 0 100 200"></svg>';
      expect(parseSvgDimensions(svg)).toEqual({
        width: 100,
        height: 200,
        isDimensionsDetected: true,
      });
    });

    it('should fallback to default dimensions', () => {
      const svg = '<svg></svg>';
      const result = parseSvgDimensions(svg);
      expect(result.width).toBe(DEFAULT_FALLBACK_DIMENSIONS.width);
      expect(result.height).toBe(DEFAULT_FALLBACK_DIMENSIONS.height);
      expect(result.isDimensionsDetected).toBe(false);
    });
  });

  describe('calculateFinalDimensions', () => {
    it('should calculate 720p resolution', () => {
      expect(
        calculateFinalDimensions(1920, 1080, { preset: '720p', scale: 1 })
      ).toEqual({ width: 1280, height: 720 });
    });

    it('should apply scale in original mode', () => {
      expect(
        calculateFinalDimensions(100, 100, { preset: 'original', scale: 2 })
      ).toEqual({ width: 200, height: 200 });
    });
  });
});
