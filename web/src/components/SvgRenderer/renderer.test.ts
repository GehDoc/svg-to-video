// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import fontFaceStripSvg from '@fixtures/font-face-strip.svg?raw';
import svgCspHardeningSvg from '@fixtures/svg-csp-hardening.svg?raw';
import { getRendererScript } from './renderer';
import {
  bakeComputedStyles,
  collectSafeFontFaceRules,
  snapshotSmilAnimations,
} from './rendererHelpers';
import {
  extractSafeFontFaceRules,
  parsePixelDimension,
  resolveFallbackViewBoxDimensions,
} from '@shared/cssUtils';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '@shared/dimensionUtils';
import { mountSanitizedSvg } from '@shared/svgSecurity';
import { isRendererMessage } from '@shared/types';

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

function setupRendererEnv(
  options: {
    throwDataCloneOnCaptureResult?: boolean;
    getImageData?: () => { data: Uint8ClampedArray };
    imageBitmap?: ImageBitmap;
    trackImageSize?: { current: { width: number; height: number } | null };
    onBlobCreated?: (blob: Blob) => void;
  } = {}
) {
  document.body.innerHTML =
    '<div id="svg-container"></div><canvas id="capture-canvas"></canvas>';

  const posted: unknown[] = [];
  const mockParent = {
    postMessage: vi.fn((msg: unknown) => {
      if (
        options.throwDataCloneOnCaptureResult &&
        (msg as { type?: string })?.type === 'CAPTURE_RESULT'
      ) {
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

  if (options.imageBitmap) {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue(options.imageBitmap)
    );
  }

  URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
    if (obj instanceof Blob) {
      options.onBlobCreated?.(obj);
    }
    return 'blob:mock-frame';
  });
  URL.revokeObjectURL = vi.fn();

  class MockImage {
    width = 0;
    height = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    set src(_val: string) {
      if (options.trackImageSize) {
        options.trackImageSize.current = {
          width: this.width,
          height: this.height,
        };
      }
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal('Image', MockImage);

  const mockCtx = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    ...(options.getImageData ? { getImageData: options.getImageData } : {}),
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

  const dispatchMessage = (data: Record<string, unknown>) => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data,
        origin: window.location.origin,
        source: mockParent as unknown as Window,
      })
    );
  };

  const loadSvg = async (
    content: string,
    requestId = 1,
    width = 1,
    height = 1
  ) => {
    dispatchMessage({
      type: 'LOAD_SOURCE',
      requestId,
      payload: { formatId: 'svg', content, width, height, timeMs: 0 },
    });
    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'READY', requestId });
    });
  };

  return { posted, mockParent, dispatchMessage, loadSvg };
}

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
    const { posted } = setupRendererEnv();
    invokeRendererScript(vi.fn(), true);
    expect(posted).toContainEqual({ type: 'SCRIPT_LOADED' });
  });

  test('emits RENDER_ERROR immediately when required DOM elements are missing', () => {
    const { posted } = setupRendererEnv();
    document.body.innerHTML = '';
    invokeRendererScript();
    expect(posted).toContainEqual({
      type: 'RENDER_ERROR',
      payload: 'SVG renderer DOM elements are missing.',
    });
  });

  test('completes LOAD_SOURCE and SEEK when document.hidden is true even if requestAnimationFrame never fires', async () => {
    const { posted, dispatchMessage, loadSvg } = setupRendererEnv();
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    const seekAnimations = vi.fn();
    invokeRendererScript(seekAnimations);
    expect(posted).toContainEqual({ type: 'SCRIPT_LOADED' });

    await loadSvg('<svg width="10" height="10"></svg>', 1, 10, 10);
    dispatchMessage({ type: 'SEEK', requestId: 2, payload: { timeMs: 500 } });

    await vi.waitFor(() => {
      expect(posted).toContainEqual({ type: 'SEEKED', requestId: 2 });
    });
    expect(seekAnimations).toHaveBeenCalledWith(500);
  });

  test('falls back to CAPTURE_RESULT_PIXELS on DataCloneError and closes bitmap', async () => {
    const mockBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const { posted, dispatchMessage, loadSvg } = setupRendererEnv({
      throwDataCloneOnCaptureResult: true,
      imageBitmap: mockBitmap,
      getImageData: () => ({ data: new Uint8ClampedArray([10, 20, 30, 255]) }),
    });
    invokeRendererScript();
    await loadSvg('<svg width="1" height="1"></svg>');

    dispatchMessage({
      type: 'CAPTURE',
      requestId: 2,
      payload: {
        method: 'high-fidelity',
        transparent: true,
        forcePixels: false,
      },
    });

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
    const mockBitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const { posted, dispatchMessage, loadSvg } = setupRendererEnv({
      throwDataCloneOnCaptureResult: true,
      imageBitmap: mockBitmap,
      getImageData: () => {
        const err = new Error('Tainted canvas');
        err.name = 'SecurityError';
        throw err;
      },
    });
    invokeRendererScript();
    await loadSvg('<svg width="1" height="1"></svg>');

    dispatchMessage({
      type: 'CAPTURE',
      requestId: 2,
      payload: {
        method: 'high-fidelity',
        transparent: false,
        forcePixels: false,
      },
    });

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
    const { posted, dispatchMessage, loadSvg } = setupRendererEnv();
    invokeRendererScript();
    await loadSvg('<div>not an svg</div>', 1, 10, 10);

    dispatchMessage({
      type: 'CAPTURE',
      requestId: 2,
      payload: {
        method: 'high-fidelity',
        transparent: false,
        forcePixels: false,
      },
    });

    await vi.waitFor(() => {
      expect(posted).toContainEqual({
        type: 'RENDER_ERROR',
        requestId: 2,
        payload: 'SVG element or 2D canvas context missing.',
      });
    });
  });

  test('falls back to CAPTURE_RESULT_PIXELS inside renderer when createImageBitmap returns 0x0', async () => {
    const zeroBitmap = {
      width: 0,
      height: 0,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const { posted, dispatchMessage, loadSvg } = setupRendererEnv({
      imageBitmap: zeroBitmap,
      getImageData: () => ({ data: new Uint8ClampedArray([10, 20, 30, 255]) }),
    });
    invokeRendererScript();
    await loadSvg('<svg width="1" height="1"></svg>');

    dispatchMessage({
      type: 'CAPTURE',
      requestId: 2,
      payload: {
        method: 'high-fidelity',
        transparent: true,
        forcePixels: false,
      },
    });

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
    let currentBlob: Blob | null = null;
    const lastImgSize = {
      current: null as { width: number; height: number } | null,
    };
    const mockBitmap = {
      width: 400,
      height: 400,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const { posted, dispatchMessage, loadSvg } = setupRendererEnv({
      imageBitmap: mockBitmap,
      trackImageSize: lastImgSize,
      onBlobCreated: (blob) => {
        currentBlob = blob;
      },
    });

    let nextRequestId = 1;
    const captureSerializedSvg = async (
      svgMarkup: string,
      method: 'optimal' | 'high-fidelity' = 'optimal'
    ) => {
      currentBlob = null;
      lastImgSize.current = null;
      const loadId = nextRequestId++;
      await loadSvg(svgMarkup, loadId, 400, 400);

      const captureId = nextRequestId++;
      dispatchMessage({
        type: 'CAPTURE',
        requestId: captureId,
        payload: { method, transparent: false, forcePixels: false },
      });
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
      return { root, recordedImgSize: lastImgSize.current };
    };

    invokeRendererScript(vi.fn(), true);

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

    const attrNoVb = await captureSerializedSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" /></svg>'
    );
    expect(attrNoVb.root.getAttribute('viewBox')).toBe('0 0 200 200');
    expect(attrNoVb.root.getAttribute('width')).toBe('400');
    expect(attrNoVb.root.getAttribute('height')).toBe('400');

    const styleNoVb = await captureSerializedSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" style="width: 200px; height: 200px"><rect width="200" height="200" /></svg>'
    );
    expect(styleNoVb.root.getAttribute('viewBox')).toBe('0 0 200 200');
    expect(styleNoVb.root.getAttribute('style')).toContain(
      'width: 400px !important'
    );

    const partialNoVb = await captureSerializedSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100%"><rect width="200" height="200" /></svg>'
    );
    expect(partialNoVb.root.getAttribute('viewBox')).toBe('0 0 400 400');

    const hfRes = await captureSerializedSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%" style="width: 300px; height: 150px"><circle cx="200" cy="200" r="50" /></svg>',
      'high-fidelity'
    );
    expect(hfRes.root.getAttribute('width')).toBe('400');
    expect(hfRes.root.getAttribute('style')).toContain(
      'width: 400px !important'
    );

    const fontAndStripRes = await captureSerializedSvg(
      fontFaceStripSvg,
      'optimal'
    );
    expect(fontAndStripRes.root.querySelectorAll('animateColor')).toHaveLength(
      0
    );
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
  });

  test('extracted rendererHelpers and mountSanitizedSvg remain self-contained and strip unsafe SVG tags under new Function isolation', async () => {
    expect(() => isolateFn(collectSafeFontFaceRules)).not.toThrow();
    expect(() => isolateFn(bakeComputedStyles)).not.toThrow();
    expect(() => isolateFn(snapshotSmilAnimations)).not.toThrow();
    expect(() => isolateFn(mountSanitizedSvg)).not.toThrow();

    const { loadSvg } = setupRendererEnv();
    invokeRendererScript(vi.fn(), true);
    await loadSvg(svgCspHardeningSvg, 99, 100, 100);

    const container = document.getElementById('svg-container')!;
    expect(container.childNodes).toHaveLength(1);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.hasAttribute('onload')).toBe(false);
    expect(container.querySelectorAll('script, meta').length).toBe(0);
  });
});
