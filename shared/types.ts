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
}

export type RendererMessage =
  | { type: 'LOAD_SVG'; payload: LoadSvgPayload }
  | { type: 'LOAD_SOURCE'; payload: LoadSourcePayload }
  | { type: 'SEEK'; payload: SeekPayload }
  | { type: 'CAPTURE'; payload: CapturePayload }
  | { type: 'READY' }
  | { type: 'SEEKED' }
  | { type: 'CAPTURE_RESULT'; payload: ImageBitmap }
  | { type: 'RENDER_ERROR'; payload: string }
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

  const msg = data as { type?: unknown; payload?: unknown };
  if (typeof msg.type !== 'string') {
    return false;
  }

  switch (msg.type) {
    case 'READY':
    case 'SEEKED':
    case 'SCRIPT_LOADED':
      return true;

    case 'RENDER_ERROR':
      return typeof msg.payload === 'string';

    case 'SEEK': {
      const payload = msg.payload as { timeMs?: unknown } | undefined;
      return (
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
        { method?: unknown; transparent?: unknown } | undefined;
      return (
        !!payload &&
        typeof payload === 'object' &&
        (payload.method === 'optimal' || payload.method === 'high-fidelity') &&
        typeof payload.transparent === 'boolean'
      );
    }

    case 'CAPTURE_RESULT': {
      const payload = msg.payload;
      if (!payload || typeof payload !== 'object') {
        return false;
      }
      const tag = Object.prototype.toString.call(payload);
      if (typeof ImageBitmap !== 'undefined') {
        return payload instanceof ImageBitmap || tag === '[object ImageBitmap]';
      }
      return (
        tag === '[object ImageBitmap]' ||
        typeof (payload as { close?: unknown }).close === 'function'
      );
    }

    default:
      return false;
  }
}
