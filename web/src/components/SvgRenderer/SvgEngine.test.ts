// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import demoFixtureSvg from '@fixtures/demo-fixture.svg?raw';
import fontFaceStripSvg from '@fixtures/font-face-strip.svg?raw';
import svgCspHardeningSvg from '@fixtures/svg-csp-hardening.svg?raw';
import { SvgEngine } from './SvgEngine';
import { getRendererScript } from './renderer';
import {
  bakeComputedStyles,
  collectSafeFontFaceRules,
  snapshotSmilAnimations,
} from './rendererHelpers';
import {
  buildScriptBundle,
  buildScriptInvocation,
  rawExpr,
} from './scriptBuilder';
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
import { mountSanitizedSvg } from '@shared/svgSecurity';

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

function isolateFn<T>(fn: T): T {
  return new Function(`return (${String(fn)})`)() as T;
}

function invokeRendererScript(
  seekAnimations: (timeMs: number) => void = vi.fn(),
  isolate = false
): void {
  const entry = isolate ? isolateFn(getRendererScript) : getRendererScript;
  entry(
    seekAnimations,
    isolate ? isolateFn(isRendererMessage) : isRendererMessage,
    window.location.origin,
    MAX_CANVAS_DIMENSION,
    MAX_CANVAS_PIXELS,
    isolate ? isolateFn(parsePixelDimension) : parsePixelDimension,
    isolate
      ? isolateFn(resolveFallbackViewBoxDimensions)
      : resolveFallbackViewBoxDimensions,
    isolate ? isolateFn(extractSafeFontFaceRules) : extractSafeFontFaceRules,
    isolate ? isolateFn(collectSafeFontFaceRules) : collectSafeFontFaceRules,
    isolate ? isolateFn(bakeComputedStyles) : bakeComputedStyles,
    isolate ? isolateFn(snapshotSmilAnimations) : snapshotSmilAnimations,
    isolate ? isolateFn(mountSanitizedSvg) : mountSanitizedSvg
  );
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
    expect(frame1.kind).toBe('pixels');
    if (frame1.kind === 'pixels') {
      expect(frame1.width).toBe(2);
      expect(frame1.height).toBe(2);
      expect(frame1.buffer.byteLength).toBe(16);
    }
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

  test('returns raw pixel frames from CAPTURE_RESULT_PIXELS without createImageBitmap and rejects if disposed before reply', async () => {
    const createBitmapSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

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

    let deferCapture = false;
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
      } else if (m.type === 'CAPTURE' && !deferCapture) {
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

    // 1. Happy path pixel buffer transfer
    const capturePromise1 = engine.capture('high-fidelity', true);
    await vi.runAllTimersAsync();
    const frame1 = await capturePromise1;
    expect(frame1.kind).toBe('pixels');
    expect(createBitmapSpy).not.toHaveBeenCalled();

    // 2. Disposed while capture is in flight rejects cleanly
    deferCapture = true;
    const capturePromise2 = engine.capture('high-fidelity', false);
    engine.dispose();
    await expect(capturePromise2).rejects.toThrow(
      'SvgEngine has been disposed.'
    );

    unmount();
  });

  test('mounts renderer via per-mount nonce CSP without unsafe-inline and revokes blob URL on unmount/dispose', async () => {
    const createdBlobs: Array<{ type: string; text: string; url: string }> = [];
    let blobSeq = 0;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      const url = `blob:mock-${++blobSeq}`;
      if (blob instanceof Blob) {
        void blob.text().then((text) => {
          createdBlobs.push({ type: blob.type, text, url });
        });
      }
      return url;
    });

    const engine = new SvgEngine(5000);
    const { iframe } = createMockIframe();
    const unmount = engine.mountIframe(iframe);

    await vi.waitFor(() => {
      expect(createdBlobs).toHaveLength(1);
    });

    const htmlEntry = createdBlobs[0];
    expect(htmlEntry.type).toBe('text/html');
    expect(htmlEntry.text).toContain('http-equiv="Content-Security-Policy"');
    expect(htmlEntry.text).not.toContain("script-src 'unsafe-inline'");
    expect(htmlEntry.text).not.toContain('RENDERER_CSP_PLACEHOLDER');
    expect(htmlEntry.text).not.toContain('RENDERER_NONCE_PLACEHOLDER');
    expect(htmlEntry.text).not.toContain('RENDERER_SCRIPT_PLACEHOLDER');
    expect(htmlEntry.text).toContain("frame-src 'none'");
    expect(htmlEntry.text).toContain("worker-src 'none'");
    const cspNonceMatch = htmlEntry.text.match(
      /script-src 'nonce-([a-z0-9]+)'/
    );
    expect(cspNonceMatch).not.toBeNull();
    const nonce = cspNonceMatch![1];
    expect(htmlEntry.text).toContain(`<script nonce="${nonce}">`);
    expect(htmlEntry.text).toContain("'use strict';");
    expect(iframe.src).toBe(htmlEntry.url);

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(htmlEntry.url);

    // Re-mount and dispose revokes the new blob URL with a fresh nonce
    const { iframe: iframe2 } = createMockIframe();
    engine.mountIframe(iframe2);
    await vi.waitFor(() => {
      expect(createdBlobs).toHaveLength(2);
    });
    const nonce2 = createdBlobs[1].text.match(
      /script-src 'nonce-([a-z0-9]+)'/
    )?.[1];
    expect(nonce2).toBeTruthy();
    expect(nonce2).not.toBe(nonce);
    engine.dispose();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(createdBlobs[1].url);
  });

  test('capture latches preferPixelTransfer immediately when CAPTURE_RESULT_PIXELS arrives and avoids createImageBitmap', async () => {
    const createBitmapSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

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

    const demoSvg = demoFixtureSvg;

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
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'CAPTURE_RESULT_PIXELS',
                requestId: m.requestId,
                payload: {
                  width: 100,
                  height: 100,
                  buffer: new ArrayBuffer(100 * 100 * 4),
                },
              },
              origin: 'null',
              source: contentWindow,
            })
          );
        });
      }
    });

    await engine.loadSource({ formatId: 'svg', data: demoSvg }, 100, 100);

    const frame1 = await engine.capture('high-fidelity', true);
    expect(frame1.kind).toBe('pixels');
    if (frame1.kind === 'pixels') {
      expect(frame1.width).toBe(100);
      expect(frame1.height).toBe(100);
      expect(frame1.buffer.byteLength).toBe(40000);
    }
    expect(createBitmapSpy).not.toHaveBeenCalled();

    const frame2 = await engine.capture('high-fidelity', true);
    expect(frame2.kind).toBe('pixels');
    expect(capturePayloads).toEqual([
      { method: 'high-fidelity', transparent: true, forcePixels: false },
      { method: 'high-fidelity', transparent: true, forcePixels: true },
    ]);

    unmount();
    engine.dispose();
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

    invokeRendererScript(vi.fn(), true);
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

    invokeRendererScript();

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
    invokeRendererScript(seekAnimations);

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

    invokeRendererScript();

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

    invokeRendererScript();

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

    invokeRendererScript();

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

    invokeRendererScript();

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
      invokeRendererScript(vi.fn(), true);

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
        fontFaceStripSvg,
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

  test('scriptBuilder serializes functions, rawExpr, primitives, and rejects arity or global name mismatches', () => {
    const sampleFn = (a: unknown, b: string, c: number) => [a, b, c];
    const invocation = buildScriptInvocation(sampleFn, [
      rawExpr('window.seekAnimations'),
      'https://example.test',
      4096,
    ]);
    expect(invocation).toContain(
      '(window.seekAnimations, "https://example.test", 4096);'
    );

    const bundle = buildScriptBundle({
      windowGlobals: { seekAnimations: (ms: number) => ms },
      entryFn: sampleFn,
      args: [rawExpr('window.seekAnimations'), 'origin', 100],
    });
    expect(bundle).toContain('window.seekAnimations = ');
    expect(bundle).toContain('(window.seekAnimations, "origin", 100);');

    expect(() =>
      buildScriptInvocation(sampleFn, [rawExpr('window.seekAnimations')])
    ).toThrow(/argument count mismatch/i);

    expect(() =>
      buildScriptBundle({
        windowGlobals: { 'bad-name': 1 },
        entryFn: (x: number) => x,
        args: [1],
      })
    ).toThrow(/Invalid window global identifier/i);
  });

  test('extracted rendererHelpers and mountSanitizedSvg remain self-contained under new Function serialization', async () => {
    expect(() => isolateFn(collectSafeFontFaceRules)).not.toThrow();
    expect(() => isolateFn(bakeComputedStyles)).not.toThrow();
    expect(() => isolateFn(snapshotSmilAnimations)).not.toThrow();
    expect(() => isolateFn(mountSanitizedSvg)).not.toThrow();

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

    invokeRendererScript(vi.fn(), true);

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'LOAD_SOURCE',
          requestId: 99,
          payload: {
            formatId: 'svg',
            content: svgCspHardeningSvg,
            width: 100,
            height: 100,
            timeMs: 0,
          },
        },
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );

    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId: 99 });
    });

    const container = document.getElementById('svg-container')!;
    expect(container.childNodes).toHaveLength(1);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.hasAttribute('onload')).toBe(false);
    expect(container.querySelectorAll('script, meta').length).toBe(0);
  });
});
