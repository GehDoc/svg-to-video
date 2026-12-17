// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SvgEngine } from './SvgEngine';
import { getRendererScript } from './renderer';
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

  test('closes and rejects CAPTURE_RESULT ImageBitmap whose dimensions do not match target', async () => {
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
    await expect(engine.capture('high-fidelity', false)).rejects.toThrow(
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
  const registeredListeners: Array<{
    type: string;
    listener: EventListenerOrEventListenerObject;
  }> = [];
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
        if (type === 'message' || type === 'resize' || type === 'pagehide') {
          registeredListeners.push({ type, listener });
        }
        return origAddEventListener(type, listener, options);
      }
    );
  });

  afterEach(() => {
    window.dispatchEvent(new Event('pagehide'));
    while (registeredListeners.length > 0) {
      const entry = registeredListeners.pop()!;
      window.removeEventListener(entry.type, entry.listener);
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

    isolatedScript(
      vi.fn(),
      isolatedGuard,
      window.location.origin,
      MAX_CANVAS_DIMENSION,
      MAX_CANVAS_PIXELS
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
      MAX_CANVAS_PIXELS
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
      MAX_CANVAS_PIXELS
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
      MAX_CANVAS_PIXELS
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
      MAX_CANVAS_PIXELS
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
      MAX_CANVAS_PIXELS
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
      MAX_CANVAS_PIXELS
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

  test('scales #svg-container proportionally for preview and falls back to transform none when viewport is 0x0', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';
    const container = document.getElementById('svg-container') as HTMLElement;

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

    let clientW = 0;
    let clientH = 0;
    const origClientW = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientWidth'
    );
    const origClientH = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientHeight'
    );
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      get: () => clientW,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      get: () => clientH,
    });

    try {
      getRendererScript(
        vi.fn(),
        isRendererMessage,
        window.location.origin,
        MAX_CANVAS_DIMENSION,
        MAX_CANVAS_PIXELS
      );

      // 1. JSDOM default 0x0 viewport falls back to transform: none
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'LOAD_SOURCE',
            requestId: 1,
            payload: {
              formatId: 'svg',
              content:
                '<svg viewBox="0 0 400 400" width="100%" height="100%"/>',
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
        expect(posted).toContainEqual({ type: 'READY', requestId: 1 });
      });
      expect(container.style.width).toBe('400px');
      expect(container.style.height).toBe('400px');
      expect(container.style.transform).toBe('none');

      // 2. Asymmetric 300x150 viewport scales uniformly to 0.375 centered at (75, 0)
      clientW = 300;
      clientH = 150;
      window.dispatchEvent(new Event('resize'));
      expect(container.style.transform).toMatch(
        /^translate\(75px(?:,\s*0px)?\)\s*scale\(0\.375\)$/
      );
      // Layout dimensions remain pinned at 400x400
      expect(container.style.width).toBe('400px');
      expect(container.style.height).toBe('400px');
    } finally {
      if (origClientW) {
        Object.defineProperty(
          HTMLElement.prototype,
          'clientWidth',
          origClientW
        );
      } else {
        delete (
          document.documentElement as unknown as { clientWidth?: unknown }
        ).clientWidth;
      }
      if (origClientH) {
        Object.defineProperty(
          HTMLElement.prototype,
          'clientHeight',
          origClientH
        );
      } else {
        delete (
          document.documentElement as unknown as { clientHeight?: unknown }
        ).clientHeight;
      }
    }
  });

  test('pins serialized <svg> dimensions to captureCanvas bounds even when computed/author styles are asymmetric', async () => {
    document.body.innerHTML =
      '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

    const serializedBlobs: Blob[] = [];
    URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        serializedBlobs.push(obj);
      }
      return 'blob:mock-frame';
    });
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
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 400, height: 400, close: vi.fn() })
    );

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx
    );

    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      const base = origGetComputedStyle(el);
      if (el.tagName.toLowerCase() === 'svg') {
        const extraProps = [
          'width',
          'height',
          'max-width',
          'inline-size',
        ].filter((p) => !Array.from(base).includes(p));
        const totalLength = base.length + extraProps.length;
        return new Proxy(base, {
          get(target, prop) {
            if (prop === 'length') return totalLength;
            if (typeof prop === 'string' && /^\d+$/.test(prop)) {
              const idx = Number(prop);
              return idx < base.length
                ? target[idx]
                : extraProps[idx - base.length];
            }
            if (prop === 'getPropertyValue') {
              return (name: string) => {
                if (name === 'width') return '300px';
                if (name === 'height') return '150px';
                if (name === 'max-width') return '250px';
                if (name === 'inline-size') return '300px';
                return target.getPropertyValue(name);
              };
            }
            const val = Reflect.get(target, prop, target);
            return typeof val === 'function' ? val.bind(target) : val;
          },
        });
      }
      return base;
    });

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
      MAX_CANVAS_PIXELS
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 1,
          payload: {
            formatId: 'svg',
            content:
              '<svg viewBox="0 0 400 400" width="100%" height="100%" style="width: 300px !important; height: 150px !important; max-width: 250px !important;"><circle cx="200" cy="200" r="50"/></svg>',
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
      expect(posted).toContainEqual(
        expect.objectContaining({ type: 'CAPTURE_RESULT', requestId: 2 })
      );
    });

    expect(serializedBlobs).toHaveLength(1);
    const serializedSvg = await serializedBlobs[0].text();
    const parsedDoc = new DOMParser().parseFromString(
      serializedSvg,
      'image/svg+xml'
    );
    const rootSvg = parsedDoc.documentElement;
    expect(rootSvg.style.getPropertyValue('width')).toBe('400px');
    expect(rootSvg.style.getPropertyValue('height')).toBe('400px');
    expect(rootSvg.style.getPropertyValue('inline-size')).toBe('400px');
    expect(rootSvg.style.getPropertyValue('max-width')).toBe('none');
    expect(rootSvg.style.getPropertyValue('max-height')).toBe('none');
    expect(rootSvg.style.getPropertyValue('min-width')).toMatch(/^0(?:px)?$/);
    // JSDOM's cssstyle collapses min-width+min-height into `min-size: 0px !important` on serialize
    expect(rootSvg.getAttribute('style')).toMatch(
      /(?:min-height:\s*0(?:px)?|min-size:\s*0px)\s*!important/i
    );
  });
});
