export * from './metadata.js';
import type { InputData } from './inputFormats/types.js';

export type RendererMessageType =
  | 'LOAD_SVG'
  | 'LOAD_SOURCE'
  | 'SEEK'
  | 'CAPTURE'
  | 'READY'
  | 'SEEKED'
  | 'CAPTURE_RESULT'
  | 'CAPTURE_RESULT_PIXELS'
  | 'RENDER_ERROR'
  | 'SCRIPT_LOADED';

export interface LoadSvgPayload {
  svgContent: string;
  width: number;
  height: number;
  timeMs: number;
}

export interface LoadSourcePayload {
  formatId: string;
  content: InputData;
  width: number;
  height: number;
  timeMs: number;
}

export interface SeekPayload {
  timeMs: number;
}

export interface CapturePayload {
  method: 'optimal' | 'high-fidelity';
  transparent: boolean;
  forcePixels?: boolean;
}

export interface CapturePixelsPayload {
  width: number;
  height: number;
  buffer: ArrayBuffer;
}

export type RendererMessage =
  | { type: 'LOAD_SVG'; payload: LoadSvgPayload; requestId: number }
  | { type: 'LOAD_SOURCE'; payload: LoadSourcePayload; requestId: number }
  | { type: 'SEEK'; payload: SeekPayload; requestId: number }
  | { type: 'CAPTURE'; payload: CapturePayload; requestId: number }
  | { type: 'READY'; requestId: number }
  | { type: 'SEEKED'; requestId: number }
  | { type: 'CAPTURE_RESULT'; payload: ImageBitmap; requestId: number }
  | {
      type: 'CAPTURE_RESULT_PIXELS';
      payload: CapturePixelsPayload;
      requestId: number;
    }
  | { type: 'RENDER_ERROR'; payload: string; requestId?: number }
  | { type: 'SCRIPT_LOADED' };

/**
 * Runtime type guard for RendererMessage.
 * IMPORTANT: This function is serialized with `.toString()` and injected into
 * the sandboxed SvgRenderer iframe. Keep it 100% self-contained with zero
 * references to module-level helpers, constants, or imports.
 */
export function isRendererMessage(data: unknown): data is RendererMessage {
  if (!data || typeof data !== 'object' || !('type' in data)) {
    return false;
  }

  const msg = data as {
    type?: unknown;
    payload?: unknown;
    requestId?: unknown;
  };
  if (typeof msg.type !== 'string') {
    return false;
  }
  const hasValidRequestId =
    typeof msg.requestId === 'number' &&
    Number.isInteger(msg.requestId) &&
    msg.requestId >= 0;

  switch (msg.type) {
    case 'SCRIPT_LOADED':
      return msg.requestId === undefined;

    case 'RENDER_ERROR':
      return (
        typeof msg.payload === 'string' &&
        (msg.requestId === undefined || hasValidRequestId)
      );

    case 'READY':
    case 'SEEKED':
      return hasValidRequestId;

    case 'SEEK': {
      const payload = msg.payload as { timeMs?: unknown } | undefined;
      return (
        hasValidRequestId &&
        !!payload &&
        typeof payload === 'object' &&
        typeof payload.timeMs === 'number' &&
        Number.isFinite(payload.timeMs)
      );
    }

    case 'LOAD_SVG': {
      const payload = msg.payload as
        | {
            svgContent?: unknown;
            width?: unknown;
            height?: unknown;
            timeMs?: unknown;
          }
        | undefined;
      return (
        hasValidRequestId &&
        !!payload &&
        typeof payload === 'object' &&
        typeof payload.svgContent === 'string' &&
        typeof payload.width === 'number' &&
        Number.isFinite(payload.width) &&
        typeof payload.height === 'number' &&
        Number.isFinite(payload.height) &&
        typeof payload.timeMs === 'number' &&
        Number.isFinite(payload.timeMs)
      );
    }

    case 'LOAD_SOURCE': {
      if (!hasValidRequestId) {
        return false;
      }
      const payload = msg.payload as
        | {
            formatId?: unknown;
            content?: unknown;
            width?: unknown;
            height?: unknown;
            timeMs?: unknown;
          }
        | undefined;
      if (!payload || typeof payload !== 'object') {
        return false;
      }
      const content = payload.content;
      const contentTag =
        content && typeof content === 'object'
          ? Object.prototype.toString.call(content)
          : '';
      const hasValidContent =
        typeof content === 'string' ||
        contentTag === '[object ArrayBuffer]' ||
        (ArrayBuffer.isView(content) &&
          (content instanceof Uint8Array ||
            contentTag === '[object Uint8Array]'));
      return (
        typeof payload.formatId === 'string' &&
        payload.formatId.trim().length > 0 &&
        hasValidContent &&
        typeof payload.width === 'number' &&
        Number.isFinite(payload.width) &&
        typeof payload.height === 'number' &&
        Number.isFinite(payload.height) &&
        typeof payload.timeMs === 'number' &&
        Number.isFinite(payload.timeMs)
      );
    }

    case 'CAPTURE': {
      const payload = msg.payload as
        | { method?: unknown; transparent?: unknown; forcePixels?: unknown }
        | undefined;
      return (
        hasValidRequestId &&
        !!payload &&
        typeof payload === 'object' &&
        (payload.method === 'optimal' || payload.method === 'high-fidelity') &&
        typeof payload.transparent === 'boolean' &&
        (payload.forcePixels === undefined ||
          typeof payload.forcePixels === 'boolean')
      );
    }

    case 'CAPTURE_RESULT': {
      if (!hasValidRequestId) {
        return false;
      }
      const payload = msg.payload;
      if (!payload || typeof payload !== 'object') {
        return false;
      }
      const tag = Object.prototype.toString.call(payload);
      if (typeof ImageBitmap !== 'undefined') {
        return (
          payload instanceof ImageBitmap ||
          (tag === '[object ImageBitmap]' &&
            typeof (payload as { close?: unknown }).close === 'function')
        );
      }
      return (
        tag === '[object ImageBitmap]' ||
        typeof (payload as { close?: unknown }).close === 'function'
      );
    }

    case 'CAPTURE_RESULT_PIXELS': {
      if (!hasValidRequestId) {
        return false;
      }
      const payload = msg.payload as
        { width?: unknown; height?: unknown; buffer?: unknown } | undefined;
      if (!payload || typeof payload !== 'object') {
        return false;
      }
      const width = payload.width;
      const height = payload.height;
      const buffer = payload.buffer;
      if (
        typeof width !== 'number' ||
        typeof height !== 'number' ||
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        width > 7680 ||
        height > 7680 ||
        width * height > 7680 * 4320
      ) {
        return false;
      }
      if (!buffer || typeof buffer !== 'object') {
        return false;
      }
      const bufferTag = Object.prototype.toString.call(buffer);
      if (
        !(buffer instanceof ArrayBuffer) &&
        bufferTag !== '[object ArrayBuffer]'
      ) {
        return false;
      }
      try {
        return (
          new DataView(buffer as ArrayBuffer).byteLength === width * height * 4
        );
      } catch {
        return false;
      }
    }

    default:
      return false;
  }
}
