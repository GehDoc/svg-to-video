// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { createRef } from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { gzipSync, strToU8, zipSync } from 'fflate';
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

  test('rejects and destroys animation when Lottie runtime emits an error event during load or seek', async () => {
    const listeners: Record<string, (arg?: unknown) => void> = {};
    mockAnim.addEventListener.mockImplementation(
      (evt: string, cb: (arg?: unknown) => void) => {
        listeners[evt] = cb;
      }
    );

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

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<LottieRenderer ref={ref} />);

    // 1. Async load error (e.g. data_failed / config_error before DOMLoaded)
    mockAnim.isLoaded = false;
    let loadPromise!: Promise<void>;
    await act(async () => {
      loadPromise = ref.current!.loadSource(
        { formatId: 'lottie-json', data: sampleLottie },
        200,
        200
      );
      await vi.waitFor(() => {
        expect(listeners.error).toBeTypeOf('function');
        expect(listeners.DOMLoaded).toBeTypeOf('function');
      });
      listeners.error({ nativeError: new Error('Bad layer') });
      listeners.DOMLoaded();
      await expect(loadPromise).rejects.toThrow('Bad layer');
    });
    expect(mockAnim.destroy).toHaveBeenCalled();

    // 2. Mid-animation seek render error
    mockAnim.isLoaded = true;
    mockAnim.destroy.mockClear();
    await act(async () => {
      await ref.current!.loadSource(
        { formatId: 'lottie-json', data: sampleLottie },
        200,
        200
      );
    });
    mockAnim.goToAndStop.mockImplementationOnce(() => {
      listeners.error?.({
        nativeError: new Error('Frame interpolation failed'),
      });
    });
    await expect(ref.current!.seek(500)).rejects.toThrow(
      'Frame interpolation failed'
    );

    consoleSpy.mockRestore();
  });

  test('loads binary dotlottie and tgs sources automatically via inputSource prop', async () => {
    const ref = createRef<AnimationRendererHandle>();
    const sampleLottie = JSON.stringify({
      v: '5.7.4',
      fr: 30,
      ip: 0,
      op: 60,
      w: 200,
      h: 200,
      layers: [],
    });
    const tgsBytes = gzipSync(strToU8(sampleLottie));
    const dotLottieBytes = zipSync({
      'manifest.json': strToU8(JSON.stringify({ animations: [{ id: 'a' }] })),
      'animations/a.json': strToU8(sampleLottie),
    });

    const { rerender } = render(
      <LottieRenderer
        ref={ref}
        inputSource={{ formatId: 'tgs', data: tgsBytes }}
        width={200}
        height={200}
      />
    );

    await vi.waitFor(() => {
      expect(ref.current?.isReady()).toBe(true);
    });

    rerender(
      <LottieRenderer
        ref={ref}
        inputSource={{ formatId: 'dotlottie', data: dotLottieBytes.buffer }}
        width={300}
        height={300}
      />
    );

    await vi.waitFor(() => {
      expect(lottie.loadAnimation).toHaveBeenCalledTimes(2);
    });
  });

  test('passes autoloadSegments: false and rejects unvalidated malicious lottie-json payloads directly', async () => {
    const ref = createRef<AnimationRendererHandle>();
    const valid = JSON.stringify({
      v: '5.7.4',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [],
    });

    const { unmount } = render(<LottieRenderer ref={ref} />);
    await act(async () => {
      await ref.current!.loadSource(
        { formatId: 'lottie-json', data: valid },
        100,
        100
      );
    });

    expect(lottie.loadAnimation).toHaveBeenCalledWith(
      expect.objectContaining({ autoloadSegments: false })
    );

    const maliciousCssFont = JSON.stringify({
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      fonts: {
        list: [
          {
            fFamily: 'x} body { background: url(https://evil.test) } /*',
            fOrigin: 'p',
            fPath: 'data:font/woff2;base64,AAAA',
          },
        ],
      },
      layers: [],
    });

    await expect(
      ref.current!.loadSource(
        { formatId: 'lottie-json', data: maliciousCssFont },
        100,
        100
      )
    ).rejects.toThrow(/font family/i);

    unmount();
  });

  test('falls back to ImageData when createImageBitmap(canvas) returns 0x0 and rejects empty fallback', async () => {
    const ref = createRef<AnimationRendererHandle>();
    const valid = JSON.stringify({
      v: '5.7.4',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [],
    });

    class MockImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
    vi.stubGlobal('ImageData', MockImageData);

    const mockCtx = {
      clearRect: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(4 * 100 * 100),
        width: 100,
        height: 100,
      })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    const zeroBitmap = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const validBitmap = {
      width: 100,
      height: 100,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    vi.stubGlobal(
      'createImageBitmap',
      vi
        .fn()
        .mockResolvedValueOnce(zeroBitmap)
        .mockResolvedValueOnce(validBitmap)
    );

    const { unmount } = render(<LottieRenderer ref={ref} />);
    await act(async () => {
      await ref.current!.loadSource(
        { formatId: 'lottie-json', data: valid },
        100,
        100
      );
    });

    const captured = await ref.current!.capture('optimal', true);
    expect(captured).toBe(validBitmap);
    expect(zeroBitmap.close).toHaveBeenCalledTimes(1);
    expect(mockCtx.getImageData).toHaveBeenCalledWith(0, 0, 100, 100);

    // If both return 0x0, throw diagnostic error
    const z1 = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const z2 = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValueOnce(z1).mockResolvedValueOnce(z2)
    );
    await expect(ref.current!.capture('optimal', true)).rejects.toThrow(
      'Captured Lottie frame returned empty dimensions (0x0) for target 100x100.'
    );
    expect(z1.close).toHaveBeenCalledTimes(1);
    expect(z2.close).toHaveBeenCalledTimes(1);

    unmount();
  });

  test('parses lottie-json once per loadSource without double-parsing and keeps animationData unshared across loads', async () => {
    const warningsFixture = fs.readFileSync(
      path.resolve(
        __dirname,
        '../../../../tests/fixtures/lottie-warnings.json'
      ),
      'utf8'
    );
    const parseSpy = vi.spyOn(JSON, 'parse');
    const ref = createRef<AnimationRendererHandle>();

    const { unmount } = render(<LottieRenderer ref={ref} />);
    await act(async () => {
      await ref.current!.loadSource(
        { formatId: 'lottie-json', data: warningsFixture },
        200,
        200
      );
    });
    expect(parseSpy).toHaveBeenCalledTimes(1);
    const firstAnimData = (
      vi.mocked(lottie.loadAnimation).mock.calls[0]?.[0] as
        { animationData?: unknown } | undefined
    )?.animationData;

    await act(async () => {
      await ref.current!.loadSource(
        { formatId: 'lottie-json', data: warningsFixture },
        250,
        250
      );
    });
    expect(parseSpy).toHaveBeenCalledTimes(2);
    const secondAnimData = (
      vi.mocked(lottie.loadAnimation).mock.calls[1]?.[0] as
        { animationData?: unknown } | undefined
    )?.animationData;
    expect(firstAnimData).toBeDefined();
    expect(firstAnimData).not.toBe(secondAnimData);

    unmount();
  });
});
