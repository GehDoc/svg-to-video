import { describe, it, expect, vi } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import { readTextFixture } from '../../tests/helpers/fixtures.js';
import {
  computeClampedLottieFrame,
  extractLottieRuntimeError,
  initLottieCanvasPlayer,
  parseAndPrepareLottieAnimationData,
  waitForLottieAnimationLoaded,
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

  it('initializes Lottie canvas player with sandboxed settings and waits for DOMLoaded', async () => {
    const mockCtx = {} as CanvasRenderingContext2D;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => mockCtx),
    } as unknown as HTMLCanvasElement;
    const listeners: Record<string, () => void> = {};
    const mockAnim = {
      isLoaded: false,
      goToAndStop: vi.fn(),
      addEventListener: vi.fn((ev: string, cb: () => void) => {
        listeners[ev] = cb;
      }),
    };
    const mockLottieApi = {
      loadAnimation: vi.fn(() => mockAnim),
    };
    const animationData = parseAndPrepareLottieAnimationData({
      formatId: 'lottie-json',
      data: readTextFixture('lottie-minimal.json'),
    });

    const { ctx, anim } = initLottieCanvasPlayer(
      mockLottieApi,
      mockCanvas,
      animationData,
      { width: 200, height: 150, loop: false, contextLabel: 'TestLottie' }
    );
    expect(ctx).toBe(mockCtx);
    expect(anim).toBe(mockAnim);
    expect(mockLottieApi.loadAnimation).toHaveBeenCalledWith(
      expect.objectContaining({
        renderer: 'canvas',
        loop: false,
        autoplay: false,
        autoloadSegments: false,
      })
    );

    const waitPromise = waitForLottieAnimationLoaded(anim, 500);
    listeners.DOMLoaded?.();
    await waitPromise;

    expect(initLottieCanvasPlayer.toString().includes('__name')).toBe(false);
    expect(waitForLottieAnimationLoaded.toString().includes('__name')).toBe(
      false
    );
  });
});
