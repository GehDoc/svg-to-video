// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SvgEngine } from './SvgEngine';
import { getRendererScript } from './renderer';
import {
  extractSafeFontFaceRules,
  parsePixelDimension,
  resolveFallbackViewBoxDimensions,
} from '@shared/cssUtils';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '@shared/dimensionUtils';
import { isRendererMessage } from '@shared/types';

function createMockIframe() {
  const contentWindow = {
    postMessage: vi.fn(),
  } as unknown as Window;
  const iframe = {
    src: '',
    contentWindow,
  } as unknown as HTMLIFrameElement;
  return { iframe, contentWindow };
}

describe('SvgEngine', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:mock-svg-renderer');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  test('reports phase-labeled timeout error across SCRIPT_LOADED, READY, SEEKED, and CAPTURE_RESULT', async () => {
    const engine = new SvgEngine(500);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);

    // 1. SCRIPT_LOADED timeout
    const scriptPromise = engine.loadSource(
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      10,
      10
    );
    const scriptAssertion = expect(scriptPromise).rejects.toThrow(
      'SVG renderer message timed out waiting for SCRIPT_LOADED.'
    );
    await vi.advanceTimersByTimeAsync(500);
    await scriptAssertion;

    // 2. READY timeout
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );
    const readyPromise = engine.loadSource(
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      10,
      10
    );
    const readyAssertion = expect(readyPromise).rejects.toThrow(
      'SVG renderer message timed out waiting for READY.'
    );
    await vi.advanceTimersByTimeAsync(500);
    await readyAssertion;

    // Complete loadSource so seek/capture can run
    vi.mocked(contentWindow.postMessage).mockImplementationOnce(
      (msg: unknown) => {
        const m = msg as { requestId?: number };
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    );
    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      10,
      10
    );

    // 3. SEEKED timeout
    const seekPromise = engine.seek(100);
    const seekAssertion = expect(seekPromise).rejects.toThrow(
      'SVG renderer message timed out waiting for SEEKED.'
    );
    await vi.advanceTimersByTimeAsync(500);
    await seekAssertion;

    // 4. CAPTURE_RESULT timeout
    const capturePromise = engine.capture('optimal', false);
    const captureAssertion = expect(capturePromise).rejects.toThrow(
      'SVG renderer message timed out waiting for CAPTURE_RESULT.'
    );
    await vi.advanceTimersByTimeAsync(500);
    await captureAssertion;

    unmount();
    engine.dispose();
  });

  test('validates dimension bounds before touching iframe', async () => {
    const engine = new SvgEngine(500);
    await expect(
      engine.loadSource({ formatId: 'svg', data: '<svg/>' }, 0, 100)
    ).rejects.toThrow('exceed safe browser canvas limits');
    await expect(
      engine.loadSource({ formatId: 'svg', data: '<svg/>' }, 7681, 100)
    ).rejects.toThrow('exceed safe browser canvas limits');
    await expect(
      engine.loadSource({ formatId: 'svg', data: '<svg/>' }, 7680, 4321)
    ).rejects.toThrow('exceed safe browser canvas limits');
    engine.dispose();
  });

  test('ignores stale responses with mismatched requestId, closes stale bitmaps, and surfaces matching RENDER_ERROR', async () => {
    const engine = new SvgEngine(5000);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);
    const staleBitmap = { close: vi.fn() } as unknown as ImageBitmap;

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );

    vi.mocked(contentWindow.postMessage).mockImplementation((msg: unknown) => {
      const m = msg as { type: string; requestId?: number };
      if (m.type === 'LOAD_SOURCE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
      if (m.type === 'SEEK') {
        queueMicrotask(() => {
          // Stale bitmap and error from unrelated requestIds should be discarded/closed
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'CAPTURE_RESULT',
                payload: staleBitmap,
                requestId: (m.requestId ?? 0) + 98,
              },
              origin: 'null',
              source: contentWindow,
            })
          );
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'RENDER_ERROR',
                payload: 'stale error',
                requestId: (m.requestId ?? 0) + 99,
              },
              origin: 'null',
              source: contentWindow,
            })
          );
          // Matching requestId settles the seek
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'SEEKED', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
      if (m.type === 'CAPTURE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'RENDER_ERROR',
                payload: 'matching capture error',
                requestId: m.requestId,
              },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    });

    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      10,
      10
    );
    await expect(engine.seek(250)).resolves.toBeUndefined();
    expect(staleBitmap.close).toHaveBeenCalledTimes(1);
    await expect(engine.capture('optimal', false)).rejects.toThrow(
      'matching capture error'
    );

    unmount();
    engine.dispose();
  });

  test('closes and rejects oversized direct CAPTURE_RESULT ImageBitmap', async () => {
    const engine = new SvgEngine(5000);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);
    const oversizedBitmap = {
      width: 9000,
      height: 100,
      close: vi.fn(),
    } as unknown as ImageBitmap;

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );

    vi.mocked(contentWindow.postMessage).mockImplementation((msg: unknown) => {
      const m = msg as { type: string; requestId?: number };
      if (m.type === 'LOAD_SOURCE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      } else if (m.type === 'CAPTURE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'CAPTURE_RESULT',
                payload: oversizedBitmap,
                requestId: m.requestId,
              },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    });

    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      10,
      10
    );
    await expect(engine.capture('optimal', false)).rejects.toThrow(
      'exceed safe browser canvas limits'
    );
    expect(oversizedBitmap.close).toHaveBeenCalledTimes(1);

    unmount();
    engine.dispose();
  });

  test('closes and rejects direct CAPTURE_RESULT ImageBitmap when dimensions mismatch targetWidth x targetHeight', async () => {
    const engine = new SvgEngine(5000);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);
    const mismatchedBitmap = {
      width: 300,
      height: 150,
      close: vi.fn(),
    } as unknown as ImageBitmap;

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );

    vi.mocked(contentWindow.postMessage).mockImplementation((msg: unknown) => {
      const m = msg as { type: string; requestId?: number };
      if (m.type === 'LOAD_SOURCE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      } else if (m.type === 'CAPTURE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'CAPTURE_RESULT',
                payload: mismatchedBitmap,
                requestId: m.requestId,
              },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    });

    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="400" height="400"/>' },
      400,
      400
    );
    await expect(engine.capture('optimal', false)).rejects.toThrow(
      'Captured SVG frame dimensions 300x150 do not match target 400x400.'
    );
    expect(mismatchedBitmap.close).toHaveBeenCalledTimes(1);

    unmount();
    engine.dispose();
  });

  test('retries once with forcePixels when CAPTURE_RESULT delivers a 0x0 ImageBitmap and remembers preferPixelTransfer', async () => {
    class MockImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
    vi.stubGlobal('ImageData', MockImageData);

    const validReconstructedBitmap = {
      width: 2,
      height: 2,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue(validReconstructedBitmap)
    );

    const engine = new SvgEngine(5000);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);
    const zeroBitmap = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );

    const capturePayloads: Array<{ forcePixels?: boolean }> = [];
    vi.mocked(contentWindow.postMessage).mockImplementation((msg: unknown) => {
      const m = msg as {
        type: string;
        requestId?: number;
        payload?: { forcePixels?: boolean };
      };
      if (m.type === 'LOAD_SOURCE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      } else if (m.type === 'CAPTURE') {
        capturePayloads.push(m.payload ?? {});
        queueMicrotask(() => {
          if (m.payload?.forcePixels) {
            window.dispatchEvent(
              new MessageEvent('message', {
                data: {
                  type: 'CAPTURE_RESULT_PIXELS',
                  requestId: m.requestId,
                  payload: {
                    width: 2,
                    height: 2,
                    buffer: new ArrayBuffer(16),
                  },
                },
                origin: 'null',
                source: contentWindow,
              })
            );
          } else {
            window.dispatchEvent(
              new MessageEvent('message', {
                data: {
                  type: 'CAPTURE_RESULT',
                  requestId: m.requestId,
                  payload: zeroBitmap,
                },
                origin: 'null',
                source: contentWindow,
              })
            );
          }
        });
      }
    });

    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="2" height="2"/>' },
      2,
      2
    );

    const frame1 = await engine.capture('high-fidelity', false);
    expect(frame1).toBe(validReconstructedBitmap);
    expect(zeroBitmap.close).toHaveBeenCalledTimes(1);
    expect(capturePayloads).toEqual([
      { method: 'high-fidelity', transparent: false, forcePixels: false },
      { method: 'high-fidelity', transparent: false, forcePixels: true },
    ]);

    // Subsequent frames use forcePixels immediately without extra round-trip
    await engine.capture('high-fidelity', false);
    expect(capturePayloads).toHaveLength(3);
    expect(capturePayloads[2]).toEqual({
      method: 'high-fidelity',
      transparent: false,
      forcePixels: true,
    });

    unmount();
    engine.dispose();
  });

  test('throws descriptive empty-bitmap error if forcePixels retry still produces 0x0 ImageBitmap', async () => {
    const engine = new SvgEngine(5000);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);
    const zeroBitmap1 = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const zeroBitmap2 = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    let captureCount = 0;

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );

    vi.mocked(contentWindow.postMessage).mockImplementation((msg: unknown) => {
      const m = msg as { type: string; requestId?: number };
      if (m.type === 'LOAD_SOURCE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      } else if (m.type === 'CAPTURE') {
        captureCount += 1;
        const payload = captureCount === 1 ? zeroBitmap1 : zeroBitmap2;
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'CAPTURE_RESULT',
                requestId: m.requestId,
                payload,
              },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    });

    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      10,
      10
    );

    await expect(engine.capture('high-fidelity', false)).rejects.toThrow(
      'Captured SVG frame returned empty dimensions (0x0) for target 10x10.'
    );
    expect(captureCount).toBe(2);
    expect(zeroBitmap1.close).toHaveBeenCalledTimes(1);
    expect(zeroBitmap2.close).toHaveBeenCalledTimes(1);

    unmount();
    engine.dispose();
  });

  test('reconstructs ImageBitmap from CAPTURE_RESULT_PIXELS and closes it if disposed mid-decode', async () => {
    class MockImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
    vi.stubGlobal('ImageData', MockImageData);

    const mockBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    let resolveBitmap!: (bmp: ImageBitmap) => void;
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(
        () =>
          new Promise<ImageBitmap>((resolve) => {
            resolveBitmap = resolve;
          })
      )
    );

    const engine = new SvgEngine(5000);
    const { iframe, contentWindow } = createMockIframe();
    const unmount = engine.mountIframe(iframe);

    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'SCRIPT_LOADED' },
        origin: 'null',
        source: contentWindow,
      })
    );

    vi.mocked(contentWindow.postMessage).mockImplementation((msg: unknown) => {
      const m = msg as { type: string; requestId?: number };
      if (m.type === 'LOAD_SOURCE') {
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'READY', requestId: m.requestId },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      } else if (m.type === 'CAPTURE') {
        queueMicrotask(() => {
          const buffer = new Uint8Array([1, 2, 3, 255]).buffer;
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'CAPTURE_RESULT_PIXELS',
                requestId: m.requestId,
                payload: { width: 1, height: 1, buffer },
              },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    });

    await engine.loadSource(
      { formatId: 'svg', data: '<svg width="1" height="1"/>' },
      1,
      1
    );

    // 1. Happy path pixel reconstruction
    const capturePromise1 = engine.capture('high-fidelity', true);
    await vi.runAllTimersAsync();
    resolveBitmap(mockBitmap);
    await expect(capturePromise1).resolves.toBe(mockBitmap);

    // 2. Disposed mid-decode closes reconstructed bitmap and rejects
    const leakedBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const capturePromise2 = engine.capture('high-fidelity', false);
    await vi.runAllTimersAsync();
    engine.dispose();
    resolveBitmap(leakedBitmap);
    await expect(capturePromise2).rejects.toThrow(
      'SvgEngine has been disposed.'
    );
    expect(leakedBitmap.close).toHaveBeenCalledTimes(1);

    unmount();
  });
});

describe('getRendererScript resilience', () => {
  const registeredMessageListeners: EventListenerOrEventListenerObject[] = [];
  const originalParentDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'parent'
  );
  const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(
    document,
    'hidden'
  );
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    const origAddEventListener = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
      ) => {
        if (type === 'message') {
          registeredMessageListeners.push(listener);
        }
        return origAddEventListener(type, listener, options);
      }
    );
  });

  afterEach(() => {
    while (registeredMessageListeners.length > 0) {
      const listener = registeredMessageListeners.pop()!;
      window.removeEventListener('message', listener);
    }
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    if (originalHiddenDescriptor) {
      Object.defineProperty(document, 'hidden', originalHiddenDescriptor);
    } else {
      delete (document as unknown as { hidden?: unknown }).hidden;
    }
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  test('remains self-contained when serialized into an isolated function scope', () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';
    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });

    const isolatedScript = new Function(
      `return (${getRendererScript.toString()})`
    )() as typeof getRendererScript;
    const isolatedGuard = new Function(
      `return (${isRendererMessage.toString()})`
    )() as typeof isRendererMessage;
    const isolatedParsePx = new Function(
      `return (${parsePixelDimension.toString()})`
    )() as typeof parsePixelDimension;
    const isolatedResolveViewBox = new Function(
      `return (${resolveFallbackViewBoxDimensions.toString()})`
    )() as typeof resolveFallbackViewBoxDimensions;
    const isolatedExtractFontFace = new Function(
      `return (${extractSafeFontFaceRules.toString()})`
    )() as typeof extractSafeFontFaceRules;

    isolatedScript(
      vi.fn(),
      isolatedGuard,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      isolatedParsePx,
      isolatedResolveViewBox,
      isolatedExtractFontFace
    );
    expect(posted).toContainEqual({ type: 'SCRIPT_LOADED' });
  });

  test('emits RENDER_ERROR immediately when required DOM elements are missing', () => {
    document.body.innerHTML = '';
    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });

    getRendererScript(
      vi.fn(),
      isRendererMessage,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      parsePixelDimension,
      resolveFallbackViewBoxDimensions,
      extractSafeFontFaceRules
    );

    expect(posted).toContainEqual({
      type: 'RENDER_ERROR',
      payload: 'SVG renderer DOM elements are missing.',
    });
  });

  test('completes LOAD_SOURCE and SEEK when document.hidden is true even if requestAnimationFrame never fires', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });
    vi.stubGlobal('requestAnimationFrame', vi.fn()); // never invokes callback

    const seekAnimations = vi.fn();
    getRendererScript(
      seekAnimations,
      isRendererMessage,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      parsePixelDimension,
      resolveFallbackViewBoxDimensions,
      extractSafeFontFaceRules
    );

    expect(posted).toContainEqual({ type: 'SCRIPT_LOADED' });

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 1,
          payload: {
            formatId: 'svg',
            content: '<svg width="10" height="10"></svg>',
            width: 10,
            height: 10,
            timeMs: 0,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId: 1 });
    });

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'SEEK',
          requestId: 2,
          payload: { timeMs: 500 },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'SEEKED', requestId: 2 });
    });
    expect(seekAnimations).toHaveBeenCalledWith(500);
  });

  test('falls back to CAPTURE_RESULT_PIXELS on DataCloneError and closes bitmap', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const mockBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(mockBitmap));
    URL.createObjectURL = vi.fn(() => 'blob:mock-frame');
    URL.revokeObjectURL = vi.fn();

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray([10, 20, 30, 255]),
      })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        const m = msg as { type: string };
        if (m.type === 'CAPTURE_RESULT') {
          const err = new Error('The object can not be cloned.');
          err.name = 'DataCloneError';
          throw err;
        }
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });

    getRendererScript(
      vi.fn(),
      isRendererMessage,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      parsePixelDimension,
      resolveFallbackViewBoxDimensions,
      extractSafeFontFaceRules
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 1,
          payload: {
            formatId: 'svg',
            content: '<svg width="1" height="1"></svg>',
            width: 1,
            height: 1,
            timeMs: 0,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId: 1 });
    });

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'CAPTURE',
          requestId: 2,
          payload: {
            method: 'high-fidelity',
            transparent: true,
            forcePixels: false,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual(
        expect.objectContaining({
          type: 'CAPTURE_RESULT_PIXELS',
          requestId: 2,
          payload: expect.objectContaining({ width: 1, height: 1 }),
        })
      );
    });
    expect(mockBitmap.close).toHaveBeenCalledTimes(1);
  });

  test('emits descriptive RENDER_ERROR when canvas is tainted (SecurityError)', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const mockBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(mockBitmap));
    URL.createObjectURL = vi.fn(() => 'blob:mock-frame');
    URL.revokeObjectURL = vi.fn();

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => {
        const err = new Error('Tainted canvas');
        err.name = 'SecurityError';
        throw err;
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        const m = msg as { type: string };
        if (m.type === 'CAPTURE_RESULT') {
          const err = new Error('The object can not be cloned.');
          err.name = 'DataCloneError';
          throw err;
        }
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });

    getRendererScript(
      vi.fn(),
      isRendererMessage,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      parsePixelDimension,
      resolveFallbackViewBoxDimensions,
      extractSafeFontFaceRules
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 1,
          payload: {
            formatId: 'svg',
            content: '<svg width="1" height="1"></svg>',
            width: 1,
            height: 1,
            timeMs: 0,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId: 1 });
    });

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'CAPTURE',
          requestId: 2,
          payload: {
            method: 'high-fidelity',
            transparent: false,
            forcePixels: false,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual({
        type: 'RENDER_ERROR',
        requestId: 2,
        payload:
          'SVG contains external resources that taint the canvas and cannot be exported.',
      });
    });
    expect(mockBitmap.close).toHaveBeenCalledTimes(1);
  });

  test('emits RENDER_ERROR immediately when CAPTURE has no SVG element instead of hanging', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });
    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    getRendererScript(
      vi.fn(),
      isRendererMessage,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      parsePixelDimension,
      resolveFallbackViewBoxDimensions,
      extractSafeFontFaceRules
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 1,
          payload: {
            formatId: 'svg',
            content: '<div>not an svg</div>',
            width: 10,
            height: 10,
            timeMs: 0,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId: 1 });
    });

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'CAPTURE',
          requestId: 2,
          payload: {
            method: 'high-fidelity',
            transparent: false,
            forcePixels: false,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual({
        type: 'RENDER_ERROR',
        requestId: 2,
        payload: 'SVG element or 2D canvas context missing.',
      });
    });
  });

  test('falls back to CAPTURE_RESULT_PIXELS inside renderer when createImageBitmap returns 0x0', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const zeroBitmap = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(zeroBitmap));
    URL.createObjectURL = vi.fn(() => 'blob:mock-frame');
    URL.revokeObjectURL = vi.fn();

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray([10, 20, 30, 255]),
      })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });

    getRendererScript(
      vi.fn(),
      isRendererMessage,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS,
      parsePixelDimension,
      resolveFallbackViewBoxDimensions,
      extractSafeFontFaceRules
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 1,
          payload: {
            formatId: 'svg',
            content: '<svg width="1" height="1"></svg>',
            width: 1,
            height: 1,
            timeMs: 0,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId: 1 });
    });

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'CAPTURE',
          requestId: 2,
          payload: {
            method: 'high-fidelity',
            transparent: true,
            forcePixels: false,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual(
        expect.objectContaining({
          type: 'CAPTURE_RESULT_PIXELS',
          requestId: 2,
          payload: expect.objectContaining({ width: 1, height: 1 }),
        })
      );
    });
    expect(zeroBitmap.close).toHaveBeenCalledTimes(1);
  });

  test('pins explicit XML attributes, CSS dimensions, img dimensions, and fallback viewBox inside serialized CAPTURE output via new Function isolation', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const mockBitmap = {
      width: 400,
      height: 400,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(mockBitmap));

    let currentBlob: Blob | null = null;
    URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        currentBlob = obj;
      }
      return 'blob:mock-frame';
    });
    URL.revokeObjectURL = vi.fn();

    let lastImgSize: { width: number; height: number } | null = null;
    class MockImage {
      width = 0;
      height = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      set src(_val: string) {
        lastImgSize = { width: this.width, height: this.height };
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    const posted: unknown[] = [];
    const mockParent = {
      postMessage: vi.fn((msg: unknown) => {
        posted.push(msg);
      }),
    };
    Object.defineProperty(window, 'parent', {
      value: mockParent,
      configurable: true,
    });
    Object.defineProperty(document, 'hidden', {
      value: true,
      configurable: true,
    });

    const addListenerSpy = vi.spyOn(window, 'addEventListener');

    let nextRequestId = 1;
    const captureSerializedSvg = async (
      svgMarkup: string,
      method: 'optimal' | 'high-fidelity' = 'optimal'
    ) => {
      currentBlob = null;
      lastImgSize = null;
      const loadId = nextRequestId++;
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'LOAD_SOURCE',
            requestId: loadId,
            payload: {
              formatId: 'svg',
              content: svgMarkup,
              width: 400,
              height: 400,
              timeMs: 0,
            },
          },
          origin: window.location.origin,
          source: mockParent as unknown as Window,
        })
      );
      await vi.waitFor(() => {
        expect(posted).toContainEqual({ type: 'READY', requestId: loadId });
      });

      const captureId = nextRequestId++;
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'CAPTURE',
            requestId: captureId,
            payload: {
              method,
              transparent: false,
              forcePixels: false,
            },
          },
          origin: window.location.origin,
          source: mockParent as unknown as Window,
        })
      );
      await vi.waitFor(() => {
        expect(posted).toContainEqual(
          expect.objectContaining({
            type: 'CAPTURE_RESULT',
            requestId: captureId,
          })
        );
      });

      expect(currentBlob).not.toBeNull();
      const xmlText = await (currentBlob as unknown as Blob).text();
      const root = new DOMParser().parseFromString(
        xmlText,
        'image/svg+xml'
      ).documentElement;
      return { root, recordedImgSize: lastImgSize };
    };

    try {
      // Execute serialized function body through new Function to verify zero external closure deps
      const isolatedRenderer = new Function(
        'return (' + getRendererScript.toString() + ')'
      )() as typeof getRendererScript;
      const isolatedIsMessage = new Function(
        'return (' + isRendererMessage.toString() + ')'
      )() as typeof isRendererMessage;
      const isolatedParsePx = new Function(
        'return (' + parsePixelDimension.toString() + ')'
      )() as typeof parsePixelDimension;
      const isolatedResolveViewBox = new Function(
        'return (' + resolveFallbackViewBoxDimensions.toString() + ')'
      )() as typeof resolveFallbackViewBoxDimensions;
      const isolatedExtractFontFace = new Function(
        'return (' + extractSafeFontFaceRules.toString() + ')'
      )() as typeof extractSafeFontFaceRules;

      isolatedRenderer(
        vi.fn(),
        isolatedIsMessage,
        window.location.origin,
        MAX_CANVAS_DIMENSION,
        MAX_CANVAS_PIXELS,
        isolatedParsePx,
        isolatedResolveViewBox,
        isolatedExtractFontFace
      );

      // Case A: Percentage attributes with explicit viewBox (e.g. rocket.svg / radar.svg)
      const pctRes = await captureSerializedSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%"><circle cx="200" cy="200" r="50" /></svg>'
      );
      expect(pctRes.root.getAttribute('width')).toBe('400');
      expect(pctRes.root.getAttribute('height')).toBe('400');
      expect(pctRes.root.getAttribute('viewBox')).toBe('0 0 400 400');
      expect(pctRes.root.getAttribute('style')).toContain(
        'width: 400px !important'
      );
      expect(pctRes.root.getAttribute('style')).toContain(
        'height: 400px !important'
      );
      expect(pctRes.recordedImgSize).toEqual({ width: 400, height: 400 });

      // Case B: Missing viewBox with paired positive XML attributes
      const attrNoVb = await captureSerializedSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" /></svg>'
      );
      expect(attrNoVb.root.getAttribute('viewBox')).toBe('0 0 200 200');
      expect(attrNoVb.root.getAttribute('width')).toBe('400');
      expect(attrNoVb.root.getAttribute('height')).toBe('400');

      // Case C: Missing viewBox with inline CSS pixel dimensions
      const styleNoVb = await captureSerializedSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" style="width: 200px; height: 200px"><rect width="200" height="200" /></svg>'
      );
      expect(styleNoVb.root.getAttribute('viewBox')).toBe('0 0 200 200');
      expect(styleNoVb.root.getAttribute('width')).toBe('400');
      expect(styleNoVb.root.getAttribute('height')).toBe('400');
      expect(styleNoVb.root.getAttribute('style')).toContain(
        'width: 400px !important'
      );

      // Case D: Partial pixel/percentage dimensions fallback cleanly without mixing
      const partialNoVb = await captureSerializedSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100%"><rect width="200" height="200" /></svg>'
      );
      expect(partialNoVb.root.getAttribute('viewBox')).toBe('0 0 400 400');
      expect(partialNoVb.root.getAttribute('width')).toBe('400');
      expect(partialNoVb.root.getAttribute('height')).toBe('400');

      // Case E: high-fidelity mode with deformed preview CSS style still pins 400x400 !important
      const hfRes = await captureSerializedSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%" style="width: 300px; height: 150px"><circle cx="200" cy="200" r="50" /></svg>',
        'high-fidelity'
      );
      expect(hfRes.root.getAttribute('width')).toBe('400');
      expect(hfRes.root.getAttribute('height')).toBe('400');
      expect(hfRes.root.getAttribute('style')).toContain(
        'width: 400px !important'
      );
      expect(hfRes.root.getAttribute('style')).toContain(
        'height: 400px !important'
      );

      // Case F: Strips animateColor, preserves sanitized @font-face only, drops external URLs and regular CSS rules
      const fontAndStripRes = await captureSerializedSvg(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
          <defs>
            <style>
              @font-face {
                font-family: "SafeFont";
                src: url("https://evil.test/bad.woff2"), url("data:font/woff2;base64,d09GMgAB") format("woff2");
              }
              .drop-me { fill: purple; }
            </style>
          </defs>
          <rect width="50" height="50" fill="red">
            <animateColor attributeName="fill" from="red" to="blue" dur="1s" />
          </rect>
        </svg>`,
        'optimal'
      );
      expect(
        fontAndStripRes.root.querySelectorAll('animateColor')
      ).toHaveLength(0);
      const keptStyles = fontAndStripRes.root.querySelectorAll('style');
      expect(keptStyles).toHaveLength(1);
      expect(keptStyles[0].textContent).toContain('@font-face');
      expect(keptStyles[0].textContent).toContain('SafeFont');
      expect(keptStyles[0].textContent).toContain(
        'data:font/woff2;base64,d09GMgAB'
      );
      expect(keptStyles[0].textContent).not.toContain('evil.test');
      expect(keptStyles[0].textContent).not.toContain('drop-me');
      const rectStyle =
        fontAndStripRes.root.querySelector('rect')?.getAttribute('style') ?? '';
      expect(rectStyle).not.toContain('d: none');
    } finally {
      for (const [type, listener] of addListenerSpy.mock.calls) {
        window.removeEventListener(type, listener);
      }
      addListenerSpy.mockRestore();
    }
  });
});
