import { describe, it, expect } from 'vitest';
import { isRendererMessage } from './types.js';

describe('isRendererMessage', () => {
  it('validates lifecycle and correlated ack messages', () => {
    expect(isRendererMessage({ type: 'SCRIPT_LOADED' })).toBe(true);
    expect(isRendererMessage({ type: 'SCRIPT_LOADED', requestId: 1 })).toBe(
      false
    );
    expect(isRendererMessage({ type: 'READY', requestId: 1 })).toBe(true);
    expect(isRendererMessage({ type: 'READY' })).toBe(false);
    expect(isRendererMessage({ type: 'SEEKED', requestId: 2 })).toBe(true);
    expect(isRendererMessage({ type: 'SEEKED' })).toBe(false);
    expect(
      isRendererMessage({ type: 'RENDER_ERROR', payload: 'init failed' })
    ).toBe(true);
    expect(
      isRendererMessage({
        type: 'RENDER_ERROR',
        payload: 'op failed',
        requestId: 3,
      })
    ).toBe(true);
    expect(
      isRendererMessage({
        type: 'RENDER_ERROR',
        payload: 'bad id',
        requestId: -1,
      })
    ).toBe(false);
  });

  it('validates LOAD_SVG and rejects malformed LOAD_SVG payloads', () => {
    expect(
      isRendererMessage({
        type: 'LOAD_SVG',
        requestId: 1,
        payload: { svgContent: '<svg/>', width: 100, height: 100, timeMs: 0 },
      })
    ).toBe(true);

    expect(
      isRendererMessage({
        type: 'LOAD_SVG',
        payload: { svgContent: '<svg/>', width: 100, height: 100, timeMs: 0 },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'LOAD_SVG',
        requestId: 1,
        payload: { svgContent: 123, width: 100, height: 100, timeMs: 0 },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'LOAD_SVG',
        requestId: 1,
        payload: { svgContent: '<svg/>', width: NaN, height: 100, timeMs: 0 },
      })
    ).toBe(false);
  });

  it('validates LOAD_SOURCE with string, ArrayBuffer, and Uint8Array payloads', () => {
    expect(
      isRendererMessage({
        type: 'LOAD_SOURCE',
        requestId: 1,
        payload: {
          formatId: 'svg',
          content: '<svg/>',
          width: 300,
          height: 200,
          timeMs: 0,
        },
      })
    ).toBe(true);

    expect(
      isRendererMessage({
        type: 'LOAD_SOURCE',
        requestId: 2,
        payload: {
          formatId: 'lottie-archive',
          content: new ArrayBuffer(8),
          width: 512,
          height: 512,
          timeMs: 0,
        },
      })
    ).toBe(true);

    expect(
      isRendererMessage({
        type: 'LOAD_SOURCE',
        requestId: 3,
        payload: {
          formatId: 'tgs',
          content: new Uint8Array([0x1f, 0x8b]),
          width: 512,
          height: 512,
          timeMs: 0,
        },
      })
    ).toBe(true);

    expect(
      isRendererMessage({
        type: 'LOAD_SOURCE',
        requestId: 4,
        payload: {
          formatId: '  ',
          content: '<svg/>',
          width: 100,
          height: 100,
          timeMs: 0,
        },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'LOAD_SOURCE',
        requestId: 5,
        payload: {
          formatId: 'svg',
          content: new Int32Array([1, 2]),
          width: 100,
          height: 100,
          timeMs: 0,
        },
      })
    ).toBe(false);
  });

  it('validates SEEK, CAPTURE, and CAPTURE_RESULT safely in Node without global ImageBitmap', () => {
    expect(
      isRendererMessage({
        type: 'SEEK',
        requestId: 1,
        payload: { timeMs: 250 },
      })
    ).toBe(true);
    expect(
      isRendererMessage({
        type: 'SEEK',
        requestId: 1,
        payload: { timeMs: Infinity },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE',
        requestId: 2,
        payload: { method: 'high-fidelity', transparent: true },
      })
    ).toBe(false);
    expect(
      isRendererMessage({
        type: 'CAPTURE',
        requestId: 2,
        payload: {
          method: 'high-fidelity',
          transparent: true,
          forcePixels: false,
        },
      })
    ).toBe(true);
    expect(
      isRendererMessage({
        type: 'CAPTURE',
        requestId: 2,
        payload: {
          method: 'high-fidelity',
          transparent: true,
          forcePixels: true,
        },
      })
    ).toBe(true);
    expect(
      isRendererMessage({
        type: 'CAPTURE',
        requestId: 2,
        payload: {
          method: 'high-fidelity',
          transparent: true,
          forcePixels: 'yes',
        },
      })
    ).toBe(false);
    expect(
      isRendererMessage({
        type: 'CAPTURE',
        requestId: 2,
        payload: { method: 'invalid', transparent: true, forcePixels: false },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT',
        requestId: 3,
        payload: { close: () => {} },
      })
    ).toBe(true);
    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT',
        requestId: 3,
        payload: null,
      })
    ).toBe(false);
  });

  it('validates CAPTURE_RESULT via instanceof and cross-realm tag when ImageBitmap is defined', () => {
    class MockImageBitmap {
      close() {}
    }
    const g = globalThis as { ImageBitmap?: unknown };
    const originalImageBitmap = g.ImageBitmap;
    g.ImageBitmap = MockImageBitmap;
    try {
      expect(
        isRendererMessage({
          type: 'CAPTURE_RESULT',
          requestId: 1,
          payload: new MockImageBitmap(),
        })
      ).toBe(true);

      const crossRealmBitmap = {
        [Symbol.toStringTag]: 'ImageBitmap',
        close: () => {},
      };
      expect(
        isRendererMessage({
          type: 'CAPTURE_RESULT',
          requestId: 2,
          payload: crossRealmBitmap,
        })
      ).toBe(true);

      expect(
        isRendererMessage({
          type: 'CAPTURE_RESULT',
          requestId: 3,
          payload: { close: () => {} },
        })
      ).toBe(false);
    } finally {
      if (originalImageBitmap === undefined) {
        delete g.ImageBitmap;
      } else {
        g.ImageBitmap = originalImageBitmap;
      }
    }
  });

  it('rejects unknown types and non-object values', () => {
    expect(isRendererMessage(null)).toBe(false);
    expect(isRendererMessage('LOAD_SVG')).toBe(false);
    expect(isRendererMessage({ type: 'UNKNOWN' })).toBe(false);
  });

  it('remains 100% self-contained when serialized into an isolated function scope (iframe injection)', () => {
    const isolatedGuard = new Function(
      `return (${isRendererMessage.toString()})`
    )() as (data: unknown) => boolean;

    expect(
      isolatedGuard({
        type: 'LOAD_SOURCE',
        requestId: 1,
        payload: {
          formatId: 'svg',
          content: '<svg/>',
          width: 100,
          height: 100,
          timeMs: 0,
        },
      })
    ).toBe(true);
    expect(
      isolatedGuard({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 7,
        payload: {
          width: 2,
          height: 2,
          buffer: new ArrayBuffer(16),
        },
      })
    ).toBe(true);
    expect(
      isolatedGuard({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 7,
        payload: {
          width: 2,
          height: 2,
          buffer: new ArrayBuffer(12),
        },
      })
    ).toBe(false);
    expect(isolatedGuard({ type: 'SCRIPT_LOADED' })).toBe(true);
    expect(isolatedGuard({ type: 'READY', requestId: 1 })).toBe(true);
    expect(isolatedGuard({ type: 'READY' })).toBe(false);
    expect(
      isolatedGuard({ type: 'SEEK', requestId: 1, payload: { timeMs: 'bad' } })
    ).toBe(false);
  });

  it('validates CAPTURE_RESULT_PIXELS bounds, ArrayBuffer type, and required requestId', () => {
    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 0,
        payload: { width: 4, height: 3, buffer: new ArrayBuffer(48) },
      })
    ).toBe(true);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        payload: { width: 4, height: 3, buffer: new ArrayBuffer(48) },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: -1,
        payload: { width: 4, height: 3, buffer: new ArrayBuffer(48) },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 1,
        payload: { width: 0, height: 3, buffer: new ArrayBuffer(0) },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 1,
        payload: { width: 7681, height: 1, buffer: new ArrayBuffer(7681 * 4) },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 1,
        payload: {
          width: 7680,
          height: 4321,
          buffer: new ArrayBuffer(16),
        },
      })
    ).toBe(false);

    expect(
      isRendererMessage({
        type: 'CAPTURE_RESULT_PIXELS',
        requestId: 1,
        payload: {
          width: 2,
          height: 2,
          buffer: new Uint8Array(16),
        },
      })
    ).toBe(false);

    if (typeof SharedArrayBuffer !== 'undefined') {
      expect(
        isRendererMessage({
          type: 'CAPTURE_RESULT_PIXELS',
          requestId: 1,
          payload: {
            width: 2,
            height: 2,
            buffer: new SharedArrayBuffer(16),
          },
        })
      ).toBe(false);
    }
  });
});
