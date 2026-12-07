import { seekAnimations } from '@shared/animation-engine';
import {
  isRendererMessage,
  type CapturePayload,
  type LoadSourcePayload,
  type RendererMessage,
  type SeekPayload,
} from '@shared/types';
import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../../types/renderer';
import { getRendererScript } from './renderer';
import rendererTemplate from './renderer.html?raw';

const MESSAGE_TIMEOUT_MS = 15000;

/**
 * Pure TypeScript imperative controller for sandboxed iframe SVG rendering,
 * time-accurate Web Animations API / SMIL seeking, and "Bake & Clean" bitmap capture.
 */
export class SvgEngine implements AnimationRendererHandle {
  private iframe: HTMLIFrameElement | null = null;
  private scriptLoaded = false;
  private ready = false;
  private disposed = false;
  private opQueue: Promise<void> = Promise.resolve();
  private lifecycleController = new AbortController();
  private mountController: AbortController | null = null;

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
    this.iframe = iframe;
    this.scriptLoaded = false;
    this.ready = false;

    const parentOrigin = window.location.origin;
    const rendererScript = `(${getRendererScript.toString()})(window.seekAnimations, ${isRendererMessage.toString()}, "${parentOrigin}");`;
    const html = rendererTemplate.replace(
      '// RENDERER_SCRIPT_PLACEHOLDER',
      `
        window.seekAnimations = ${seekAnimations.toString()};
        ${rendererScript}
      `
    );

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

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    iframe.src = url;

    return () => {
      mountController.abort();
      if (this.mountController === mountController) {
        this.mountController = null;
      }
      URL.revokeObjectURL(url);
      if (this.iframe === iframe) {
        this.iframe = null;
      }
      this.scriptLoaded = false;
      this.ready = false;
    };
  }

  private waitForIframeMessage<R>(
    iframe: HTMLIFrameElement,
    match: (msg: RendererMessage) => { ok: true; value: R } | null,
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
        reject(new Error('SVG renderer message timed out.'));
      }, MESSAGE_TIMEOUT_MS);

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

      window.addEventListener(
        'message',
        (event: MessageEvent) => {
          if (
            (event.origin !== 'null' && event.origin !== parentOrigin) ||
            event.source !== iframe.contentWindow
          ) {
            return;
          }
          const data = event.data;
          if (!isRendererMessage(data)) {
            return;
          }
          if (data.type === 'RENDER_ERROR') {
            cleanup();
            reject(new Error(data.payload));
            return;
          }
          const matched = match(data);
          if (matched) {
            cleanup();
            resolve(matched.value);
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

    const svgText = source.data;
    const runLoad = async () => {
      if (this.disposed) return;
      this.ready = false;

      const iframe = this.iframe;
      if (!iframe || !iframe.contentWindow) {
        return;
      }

      if (!this.scriptLoaded) {
        await this.waitForIframeMessage<void>(iframe, (msg) =>
          msg.type === 'SCRIPT_LOADED' ? { ok: true, value: undefined } : null
        );
        this.scriptLoaded = true;
      }

      if (this.disposed || this.iframe !== iframe || !iframe.contentWindow) {
        return;
      }

      const loadPayload: LoadSourcePayload = {
        formatId: 'svg',
        content: svgText,
        width: targetWidth,
        height: targetHeight,
        timeMs: 0,
      };

      await this.waitForIframeMessage<void>(
        iframe,
        (msg) => (msg.type === 'READY' ? { ok: true, value: undefined } : null),
        () => {
          iframe.contentWindow?.postMessage(
            { type: 'LOAD_SOURCE', payload: loadPayload },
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

      const seekPayload: SeekPayload = { timeMs };
      await this.waitForIframeMessage<void>(
        iframe,
        (msg) =>
          msg.type === 'SEEKED' ? { ok: true, value: undefined } : null,
        () => {
          iframe.contentWindow?.postMessage(
            { type: 'SEEK', payload: seekPayload },
            '*'
          );
        }
      );
    });
  }

  capture(
    method: 'optimal' | 'high-fidelity',
    transparent: boolean
  ): Promise<ImageBitmap> {
    return this.enqueueOp(async () => {
      if (this.disposed) {
        throw new Error('SvgEngine has been disposed.');
      }

      const iframe = this.iframe;
      if (!iframe || !iframe.contentWindow) {
        throw new Error('SvgRenderer iframe is not mounted.');
      }

      const capturePayload: CapturePayload = { method, transparent };
      return this.waitForIframeMessage<ImageBitmap>(
        iframe,
        (msg) =>
          msg.type === 'CAPTURE_RESULT'
            ? { ok: true, value: msg.payload }
            : null,
        () => {
          iframe.contentWindow?.postMessage(
            { type: 'CAPTURE', payload: capturePayload },
            '*'
          );
        }
      );
    });
  }

  isReady(): boolean {
    return this.ready;
  }

  dispose(): void {
    this.disposed = true;
    this.ready = false;
    this.lifecycleController.abort();
    this.iframe = null;
  }
}
