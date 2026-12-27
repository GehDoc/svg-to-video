// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import demoFixtureSvg from '@fixtures/demo-fixture.svg?raw';
import { SvgEngine } from './SvgEngine';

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
