import { describe, it, expect } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import { readTextFixture } from '../../tests/helpers/fixtures.js';
import {
  computeClampedLottieFrame,
  extractLottieRuntimeError,
  parseAndPrepareLottieAnimationData,
} from './lottiePlayerUtils.js';

describe('lottiePlayerUtils', () => {
  it('parses and validates lottie-json into a fresh unshared object', () => {
    const raw = readTextFixture('lottie-minimal.json');
    const first = parseAndPrepareLottieAnimationData({
      formatId: 'lottie-json',
      data: raw,
    });
    const second = parseAndPrepareLottieAnimationData({
      formatId: 'lottie-json',
      data: raw,
    });

    expect(first).not.toBe(second);
    expect(typeof first.fr).toBe('number');
    expect(typeof first.ip).toBe('number');
    expect(typeof first.op).toBe('number');
  });

  it('rejects invalid lottie-json and respects maxPayloadBytes', () => {
    expect(() =>
      parseAndPrepareLottieAnimationData({
        formatId: 'lottie-json',
        data: '{"fr":30}',
      })
    ).toThrow(/Invalid Lottie/i);

    const raw = readTextFixture('lottie-minimal.json');
    expect(() =>
      parseAndPrepareLottieAnimationData(
        { formatId: 'lottie-json', data: raw },
        { maxPayloadBytes: 5 }
      )
    ).toThrow(/exceeds maximum/i);
  });

  it('parses container formats (tgs) into fresh unshared objects and enforces maxPayloadBytes', () => {
    const raw = readTextFixture('lottie-minimal.json');
    const tgsBytes = gzipSync(strToU8(raw));
    const parsed = parseAndPrepareLottieAnimationData({
      formatId: 'tgs',
      data: tgsBytes,
    });
    expect(parsed.fr).toBeGreaterThan(0);

    expect(() =>
      parseAndPrepareLottieAnimationData(
        { formatId: 'tgs', data: tgsBytes },
        { maxPayloadBytes: 5 }
      )
    ).toThrow(/exceeds maximum/i);
  });

  it('clamps Lottie frame indices within [0, totalFrames - 1e-4]', () => {
    expect(computeClampedLottieFrame(-500, 30, 60)).toBe(0);
    expect(computeClampedLottieFrame(1000, 30, 60)).toBeCloseTo(30, 6);
    expect(computeClampedLottieFrame(5000, 30, 60)).toBeCloseTo(59.9999, 6);
    expect(computeClampedLottieFrame(1000, 30, 0)).toBe(0);
  });

  it('extracts runtime errors from Error, nativeError, string, and unknown payloads', () => {
    expect(extractLottieRuntimeError(new Error('boom'))).toBe('boom');
    expect(
      extractLottieRuntimeError({
        nativeError: new Error('asset decode failed'),
      })
    ).toBe('asset decode failed');
    expect(extractLottieRuntimeError({ nativeError: 'bad image' })).toBe(
      'bad image'
    );
    expect(extractLottieRuntimeError({})).toBe(
      'Lottie animation failed to render.'
    );
  });
});
