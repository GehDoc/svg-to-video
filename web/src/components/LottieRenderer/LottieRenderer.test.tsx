// @vitest-environment jsdom
import { createRef } from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import lottie from 'lottie-web/build/player/lottie_light_canvas';
import LottieRenderer from './index';
import type { AnimationRendererHandle } from '../../types/renderer';

const mockAnim = {
  isLoaded: true,
  goToAndStop: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  destroy: vi.fn(),
};

vi.mock('lottie-web/build/player/lottie_light_canvas', () => ({
  default: {
    loadAnimation: vi.fn(() => mockAnim),
  },
}));

describe('LottieRenderer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAnim.isLoaded = true;
    const mockCtx = {
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ close: vi.fn() } as unknown as ImageBitmap)
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('loads Lottie JSON onto exact target canvas context, seeks clamped frames, captures bitmap, and destroys on unmount', async () => {
    const ref = createRef<AnimationRendererHandle>();
    const sampleLottie = JSON.stringify({
      v: '5.7.4',
      fr: 20,
      ip: 10,
      op: 30,
      w: 100,
      h: 100,
      layers: [],
    });

    const { unmount } = render(<LottieRenderer ref={ref} />);

    await act(async () => {
      await ref.current!.loadSource(
        { formatId: 'lottie-json', data: sampleLottie },
        400,
        300
      );
    });

    expect(lottie.loadAnimation).toHaveBeenCalledWith(
      expect.objectContaining({
        renderer: 'canvas',
        loop: false,
        autoplay: false,
        rendererSettings: expect.objectContaining({
          clearCanvas: true,
          preserveAspectRatio: 'xMidYMid meet',
          dpr: 1,
        }),
      })
    );
    expect(ref.current!.isReady()).toBe(true);
    expect(mockAnim.goToAndStop).toHaveBeenCalledWith(0, true);

    await act(async () => {
      await ref.current!.seek(500);
    });
    expect(mockAnim.goToAndStop).toHaveBeenLastCalledWith(10, true);

    // Clamp past out-point without overflowing totalFrames (20)
    await act(async () => {
      await ref.current!.seek(5000);
    });
    const lastFrameArg = mockAnim.goToAndStop.mock.calls.at(-1)?.[0] as number;
    expect(lastFrameArg).toBeLessThan(20);
    expect(lastFrameArg).toBeGreaterThan(19);

    const bitmap = await ref.current!.capture('optimal', true);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    expect(bitmap).toBeDefined();

    unmount();
    expect(mockAnim.destroy).toHaveBeenCalled();
  });

  test('skips animation instantiation if unmounted before async load completes', async () => {
    const ref = createRef<AnimationRendererHandle>();
    const sampleLottie = JSON.stringify({
      v: '5.7.4',
      fr: 20,
      ip: 0,
      op: 20,
      w: 100,
      h: 100,
      layers: [],
    });

    const { unmount } = render(<LottieRenderer ref={ref} />);
    let loadPromise!: Promise<void>;
    await act(async () => {
      loadPromise = ref.current!.loadSource(
        { formatId: 'lottie-json', data: sampleLottie },
        200,
        200
      );
      unmount();
      await loadPromise;
    });

    expect(lottie.loadAnimation).not.toHaveBeenCalled();
  });
});
