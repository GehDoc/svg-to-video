import { seekAnimations } from '@shared/animation-engine';
import {
  extractSafeFontFaceRules,
  parsePixelDimension,
  resolveFallbackViewBoxDimensions,
} from '@shared/cssUtils';
import {
  assertCanvasDimensions,
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '@shared/dimensionUtils';
import {
  isRendererMessage,
  type CapturePayload,
  type CapturePixelsPayload,
  type LoadSourcePayload,
  type RendererMessage,
  type SeekPayload,
} from '@shared/types';
import type { InputSource } from '@shared/inputFormats';
import type {
  AnimationRendererHandle,
  CapturedFrame,
} from '../../types/renderer';
import { getRendererScript } from './renderer';
import {
  collectSafeFontFaceRules,
  bakeComputedStyles,
  snapshotSmilAnimations,
} from './rendererHelpers';
import { buildScriptBundle, rawExpr } from './scriptBuilder';
import rendererTemplate from './renderer.html?raw';

export const SVG_MESSAGE_TIMEOUT_MS = 45000;

function generateCspNonce(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

type CaptureOutcome =
  | { kind: 'bitmap'; bitmap: ImageBitmap }
  | { kind: 'pixels'; payload: CapturePixelsPayload };

/**
 * Pure TypeScript imperative controller for sandboxed iframe SVG rendering,
 * time-accurate Web Animations API / SMIL seeking, and "Bake & Clean" bitmap capture.
 */
export class SvgEngine implements AnimationRendererHandle {
  private iframe: HTMLIFrameElement | null = null;
  private scriptLoaded = false;
  private ready = false;
  private disposed = false;
  private preferPixelTransfer = false;
  private targetWidth = 0;
  private targetHeight = 0;
  private nextRequestId = 1;
  private opQueue: Promise<void> = Promise.resolve();
  private lifecycleController = new AbortController();
  private mountController: AbortController | null = null;
  private activeBlobUrls: string[] = [];

  constructor(private readonly timeoutMs: number = SVG_MESSAGE_TIMEOUT_MS) {}

  private revokeActiveBlobUrls(): void {
    for (const url of this.activeBlobUrls) {
      URL.revokeObjectURL(url);
    }
    this.activeBlobUrls = [];
  }

  private enqueueOp<T>(op: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(op, op);
    this.opQueue = next.then(
      () => {},
      () => {}
    );
    return next;
  }

  mountIframe(iframe: HTMLIFrameElement): () => void {
    this.disposed = false;
    if (this.lifecycleController.signal.aborted) {
      this.lifecycleController = new AbortController();
    }
    this.revokeActiveBlobUrls();
    this.iframe = iframe;
    this.scriptLoaded = false;
    this.ready = false;
    this.preferPixelTransfer = false;

    const parentOrigin = window.location.origin;
    const rendererBundle = buildScriptBundle({
      windowGlobals: {
        seekAnimations,
      },
      entryFn: getRendererScript,
      args: [
        rawExpr('window.seekAnimations'),
        isRendererMessage,
        parentOrigin,
        MAX_CANVAS_DIMENSION,
        MAX_CANVAS_PIXELS,
        parsePixelDimension,
        resolveFallbackViewBoxDimensions,
        extractSafeFontFaceRules,
        collectSafeFontFaceRules,
        bakeComputedStyles,
        snapshotSmilAnimations,
      ],
    });

    this.mountController?.abort();
    const mountController = new AbortController();
    this.mountController = mountController;
    const signal = AbortSignal.any([
      this.lifecycleController.signal,
      mountController.signal,
    ]);

    window.addEventListener(
      'message',
      (event: MessageEvent) => {
        if (
          !iframe.contentWindow ||
          (event.origin !== 'null' && event.origin !== parentOrigin) ||
          event.source !== iframe.contentWindow
        ) {
          return;
        }
        if (
          isRendererMessage(event.data) &&
          event.data.type === 'SCRIPT_LOADED'
        ) {
          this.scriptLoaded = true;
        }
      },
      { signal }
    );

    const nonce = generateCspNonce();
    const safeScriptBody = rendererBundle.replace(
      /<\/script/gi,
      '\\x3c/script'
    );
    const html = rendererTemplate
      .replace(/RENDERER_NONCE_PLACEHOLDER/g, () => nonce)
      .replace('// RENDERER_SCRIPT_PLACEHOLDER', () => safeScriptBody);
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    this.activeBlobUrls = [url];
    iframe.src = url;

    return () => {
      mountController.abort();
      if (this.mountController === mountController) {
        this.mountController = null;
      }
      URL.revokeObjectURL(url);
      this.activeBlobUrls = this.activeBlobUrls.filter((u) => u !== url);
      if (this.iframe === iframe) {
        this.iframe = null;
      }
      this.scriptLoaded = false;
      this.ready = false;
    };
  }

  private waitForIframeMessage<R>(
    iframe: HTMLIFrameElement,
    operationLabel: string,
    match: (msg: RendererMessage) => { ok: true; value: R } | null,
    expectedRequestId?: number,
    dispatch?: () => void
  ): Promise<R> {
    if (this.disposed) {
      return Promise.reject(new Error('SvgEngine has been disposed.'));
    }

    const parentOrigin = window.location.origin;

    return new Promise<R>((resolve, reject) => {
      const callController = new AbortController();
      const abortSources = [
        this.lifecycleController.signal,
        ...(this.mountController ? [this.mountController.signal] : []),
      ];
      const externalAbortSignal = AbortSignal.any(abortSources);
      const listenerSignal = AbortSignal.any([
        ...abortSources,
        callController.signal,
      ]);

      const timeoutId = setTimeout(() => {
        callController.abort();
        reject(
          new Error(
            `SVG renderer message timed out waiting for ${operationLabel}.`
          )
        );
      }, this.timeoutMs);

      const cleanup = () => {
        clearTimeout(timeoutId);
        callController.abort();
      };

      externalAbortSignal.addEventListener(
        'abort',
        () => {
          clearTimeout(timeoutId);
          callController.abort();
          reject(new Error('SVG renderer operation aborted.'));
        },
        { once: true, signal: callController.signal }
      );

      const discardStaleBitmap = (msg: RendererMessage) => {
        if (msg.type === 'CAPTURE_RESULT') {
          try {
            msg.payload.close();
          } catch {
            /* ignored */
          }
        }
      };

      window.addEventListener(
        'message',
        (event: MessageEvent) => {
          if (
            !iframe.contentWindow ||
            (event.origin !== 'null' && event.origin !== parentOrigin) ||
            event.source !== iframe.contentWindow
          ) {
            return;
          }
          const data = event.data;
          if (!isRendererMessage(data)) {
            return;
          }
          if (expectedRequestId !== undefined) {
            if (data.type === 'RENDER_ERROR') {
              if (
                data.requestId !== undefined &&
                data.requestId !== expectedRequestId
              ) {
                return;
              }
            } else if (
              data.type === 'SCRIPT_LOADED' ||
              data.requestId !== expectedRequestId
            ) {
              discardStaleBitmap(data);
              return;
            }
          }
          if (data.type === 'RENDER_ERROR') {
            cleanup();
            const safeMsg =
              data.payload.length > 512
                ? `${data.payload.slice(0, 509)}...`
                : data.payload;
            reject(new Error(safeMsg));
            return;
          }
          const matched = match(data);
          if (matched) {
            cleanup();
            resolve(matched.value);
          } else {
            discardStaleBitmap(data);
          }
        },
        { signal: listenerSignal }
      );

      dispatch?.();
    });
  }

  loadSource(
    source: InputSource,
    targetWidth: number,
    targetHeight: number
  ): Promise<void> {
    if (source.formatId !== 'svg' || typeof source.data !== 'string') {
      return Promise.reject(
        new Error('SvgRenderer only supports text SVG InputSource payloads.')
      );
    }

    let normalizedWidth: number;
    let normalizedHeight: number;
    try {
      assertCanvasDimensions(targetWidth, targetHeight, 'SVG preview');
      normalizedWidth = Math.round(targetWidth);
      normalizedHeight = Math.round(targetHeight);
      assertCanvasDimensions(normalizedWidth, normalizedHeight, 'SVG preview');
    } catch (error) {
      return Promise.reject(error);
    }

    const svgText = source.data;
    const runLoad = async () => {
      if (this.disposed) return;
      this.ready = false;

      const iframe = this.iframe;
      if (!iframe || !iframe.contentWindow) {
        return;
      }

      if (!this.scriptLoaded) {
        await this.waitForIframeMessage<void>(iframe, 'SCRIPT_LOADED', (msg) =>
          msg.type === 'SCRIPT_LOADED' ? { ok: true, value: undefined } : null
        );
        this.scriptLoaded = true;
      }

      if (this.disposed || this.iframe !== iframe || !iframe.contentWindow) {
        return;
      }

      this.targetWidth = normalizedWidth;
      this.targetHeight = normalizedHeight;

      const requestId = this.nextRequestId++;
      const loadPayload: LoadSourcePayload = {
        formatId: 'svg',
        content: svgText,
        width: normalizedWidth,
        height: normalizedHeight,
        timeMs: 0,
      };

      await this.waitForIframeMessage<void>(
        iframe,
        'READY',
        (msg) => (msg.type === 'READY' ? { ok: true, value: undefined } : null),
        requestId,
        () => {
          iframe.contentWindow?.postMessage(
            { type: 'LOAD_SOURCE', payload: loadPayload, requestId },
            '*'
          );
        }
      );

      if (!this.disposed) {
        this.ready = true;
      }
    };

    return this.enqueueOp(runLoad);
  }

  seek(timeMs: number): Promise<void> {
    return this.enqueueOp(async () => {
      if (this.disposed) return;

      const iframe = this.iframe;
      if (!iframe || !iframe.contentWindow) {
        throw new Error('SvgRenderer iframe is not mounted.');
      }

      const requestId = this.nextRequestId++;
      const seekPayload: SeekPayload = { timeMs };
      await this.waitForIframeMessage<void>(
        iframe,
        'SEEKED',
        (msg) =>
          msg.type === 'SEEKED' ? { ok: true, value: undefined } : null,
        requestId,
        () => {
          iframe.contentWindow?.postMessage(
            { type: 'SEEK', payload: seekPayload, requestId },
            '*'
          );
        }
      );
    });
  }

  private async requestCapture(
    iframe: HTMLIFrameElement,
    method: 'optimal' | 'high-fidelity',
    transparent: boolean,
    forcePixels: boolean
  ): Promise<CaptureOutcome> {
    const requestId = this.nextRequestId++;
    const capturePayload: CapturePayload = {
      method,
      transparent,
      forcePixels,
    };
    return this.waitForIframeMessage<CaptureOutcome>(
      iframe,
      'CAPTURE_RESULT',
      (msg) => {
        if (msg.type === 'CAPTURE_RESULT') {
          return { ok: true, value: { kind: 'bitmap', bitmap: msg.payload } };
        }
        if (msg.type === 'CAPTURE_RESULT_PIXELS') {
          return {
            ok: true,
            value: { kind: 'pixels', payload: msg.payload },
          };
        }
        return null;
      },
      requestId,
      () => {
        iframe.contentWindow?.postMessage(
          { type: 'CAPTURE', payload: capturePayload, requestId },
          '*'
        );
      }
    );
  }

  private async captureFrameInternal(
    method: 'optimal' | 'high-fidelity',
    transparent: boolean
  ): Promise<CapturedFrame> {
    if (this.disposed) {
      throw new Error('SvgEngine has been disposed.');
    }

    const iframe = this.iframe;
    if (!iframe || !iframe.contentWindow) {
      throw new Error('SvgRenderer iframe is not mounted.');
    }

    const mountSignal = this.mountController?.signal;
    let outcome = await this.requestCapture(
      iframe,
      method,
      transparent,
      this.preferPixelTransfer
    );

    if (outcome.kind === 'bitmap') {
      const bitmap = outcome.bitmap;
      const hasDim =
        typeof bitmap.width === 'number' && typeof bitmap.height === 'number';
      const isZeroOrNonFinite =
        hasDim &&
        (!Number.isFinite(bitmap.width) ||
          !Number.isFinite(bitmap.height) ||
          bitmap.width < 1 ||
          bitmap.height < 1);

      if (isZeroOrNonFinite) {
        try {
          bitmap.close();
        } catch {
          /* ignored */
        }
        if (!this.preferPixelTransfer) {
          this.preferPixelTransfer = true;
          outcome = await this.requestCapture(
            iframe,
            method,
            transparent,
            true
          );
        } else {
          throw new Error(
            `Captured SVG frame returned empty dimensions (${bitmap.width}x${bitmap.height}) for target ${this.targetWidth}x${this.targetHeight}.`
          );
        }
      }
    }

    if (outcome.kind === 'bitmap') {
      const bitmap = outcome.bitmap;
      if (
        typeof bitmap.width === 'number' &&
        typeof bitmap.height === 'number'
      ) {
        if (
          !Number.isFinite(bitmap.width) ||
          !Number.isFinite(bitmap.height) ||
          bitmap.width < 1 ||
          bitmap.height < 1
        ) {
          try {
            bitmap.close();
          } catch {
            /* ignored */
          }
          throw new Error(
            `Captured SVG frame returned empty dimensions (${bitmap.width}x${bitmap.height}) for target ${this.targetWidth}x${this.targetHeight}.`
          );
        }
        if (
          bitmap.width > MAX_CANVAS_DIMENSION ||
          bitmap.height > MAX_CANVAS_DIMENSION ||
          bitmap.width * bitmap.height > MAX_CANVAS_PIXELS
        ) {
          try {
            bitmap.close();
          } catch {
            /* ignored */
          }
          throw new Error(
            `Captured SVG frame dimensions ${bitmap.width}x${bitmap.height} exceed safe browser canvas limits.`
          );
        }
        if (
          this.targetWidth > 0 &&
          this.targetHeight > 0 &&
          (bitmap.width !== this.targetWidth ||
            bitmap.height !== this.targetHeight)
        ) {
          try {
            bitmap.close();
          } catch {
            /* ignored */
          }
          throw new Error(
            `Captured SVG frame dimensions ${bitmap.width}x${bitmap.height} do not match target ${this.targetWidth}x${this.targetHeight}.`
          );
        }
      }
      if (
        this.disposed ||
        this.lifecycleController.signal.aborted ||
        mountSignal?.aborted
      ) {
        try {
          bitmap.close();
        } catch {
          /* ignored */
        }
        throw new Error(
          this.disposed
            ? 'SvgEngine has been disposed.'
            : 'SVG renderer operation aborted.'
        );
      }
      return { kind: 'bitmap', bitmap };
    }

    // Latch pixel-transfer mode whenever CAPTURE_RESULT_PIXELS triggers (including DataCloneError fallback)
    this.preferPixelTransfer = true;

    const { width, height, buffer } = outcome.payload;
    assertCanvasDimensions(width, height, 'Captured SVG pixel buffer');
    if (
      this.targetWidth > 0 &&
      this.targetHeight > 0 &&
      (width !== this.targetWidth || height !== this.targetHeight)
    ) {
      throw new Error(
        `Captured SVG pixel buffer dimensions ${width}x${height} do not match target ${this.targetWidth}x${this.targetHeight}.`
      );
    }
    const bufferTag = Object.prototype.toString.call(buffer);
    if (
      (!(buffer instanceof ArrayBuffer) &&
        bufferTag !== '[object ArrayBuffer]') ||
      buffer.byteLength !== width * height * 4
    ) {
      throw new Error(
        `Captured SVG pixel buffer byteLength (${buffer?.byteLength ?? 'invalid'}) does not match ${width}x${height} RGBA.`
      );
    }
    if (
      this.disposed ||
      this.lifecycleController.signal.aborted ||
      mountSignal?.aborted
    ) {
      throw new Error(
        this.disposed
          ? 'SvgEngine has been disposed.'
          : 'SVG renderer operation aborted.'
      );
    }

    return { kind: 'pixels', width, height, buffer };
  }

  captureFrame(
    method: 'optimal' | 'high-fidelity',
    transparent: boolean
  ): Promise<CapturedFrame> {
    return this.enqueueOp(() => this.captureFrameInternal(method, transparent));
  }

  capture(
    method: 'optimal' | 'high-fidelity',
    transparent: boolean
  ): Promise<ImageBitmap> {
    return this.enqueueOp(async () => {
      const mountSignal = this.mountController?.signal;
      const frame = await this.captureFrameInternal(method, transparent);
      if (frame.kind === 'bitmap') {
        return frame.bitmap;
      }

      const { width, height, buffer } = frame;
      const imageData = new ImageData(
        new Uint8ClampedArray(buffer),
        width,
        height
      );
      const bitmap = await createImageBitmap(imageData);
      if (
        this.disposed ||
        this.lifecycleController.signal.aborted ||
        mountSignal?.aborted
      ) {
        bitmap.close();
        throw new Error(
          this.disposed
            ? 'SvgEngine has been disposed.'
            : 'SVG renderer operation aborted.'
        );
      }
      if (
        typeof bitmap.width === 'number' &&
        typeof bitmap.height === 'number'
      ) {
        if (
          !Number.isFinite(bitmap.width) ||
          !Number.isFinite(bitmap.height) ||
          bitmap.width < 1 ||
          bitmap.height < 1
        ) {
          try {
            bitmap.close();
          } catch {
            /* ignored */
          }
          throw new Error(
            `Reconstructed SVG frame returned empty dimensions (${bitmap.width}x${bitmap.height}) for target ${width}x${height}.`
          );
        }
        if (
          bitmap.width > MAX_CANVAS_DIMENSION ||
          bitmap.height > MAX_CANVAS_DIMENSION ||
          bitmap.width * bitmap.height > MAX_CANVAS_PIXELS
        ) {
          try {
            bitmap.close();
          } catch {
            /* ignored */
          }
          throw new Error(
            `Reconstructed SVG frame dimensions ${bitmap.width}x${bitmap.height} exceed safe browser canvas limits.`
          );
        }
      }
      return bitmap;
    });
  }

  isReady(): boolean {
    return this.ready;
  }

  dispose(): void {
    this.disposed = true;
    this.ready = false;
    this.preferPixelTransfer = false;
    this.targetWidth = 0;
    this.targetHeight = 0;
    this.lifecycleController.abort();
    this.revokeActiveBlobUrls();
    this.iframe = null;
  }
}
