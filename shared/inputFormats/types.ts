import type { AspectRatio } from '../analyzeSvgAnimation.js';

export type InputBinaryData = ArrayBuffer | Uint8Array;
export type InputData = string | InputBinaryData;

export interface InputSource {
  formatId: string;
  data: InputData;
  fileName?: string;
}

export interface InputCapability {
  readonly id: string;
  readonly label: string;
  readonly extensions: readonly string[];
  readonly mimeTypes: readonly string[];
  readonly isBinary: boolean;
  readonly supportsCaptureMethod: boolean;
  readonly supportsLivePreview: boolean;
  readonly hasNativeFps: boolean;
}

export interface InputProbeContext {
  /** Optional DOMParser constructor for non-browser runtimes (e.g., JSDOM in Node). */
  domParser?: typeof DOMParser;
  /** Optional upper payload bound in bytes enforced during validation. */
  maxPayloadBytes?: number;
}

export interface InputValidationResult {
  valid: boolean;
  reason?: string;
  warnings?: string[];
}

export interface InputProbeResult {
  width: number;
  height: number;
  isDimensionsDetected: boolean;
  duration?: number;
  hasAnimation: boolean;
  nativeFps?: number;
  aspectRatio: AspectRatio;
  warnings?: string[];
  metadata?: Record<string, unknown>;
}

export interface InputDetectionMeta {
  fileName?: string;
  mimeType?: string;
  contentSample?: InputData;
}

export interface InputFormatProvider {
  readonly capability: InputCapability;
  canHandle(meta: InputDetectionMeta): boolean;
  validate(data: InputData, context?: InputProbeContext): InputValidationResult;
  probe(data: InputData, context?: InputProbeContext): InputProbeResult;
}

/**
 * Realm-safe check for ArrayBuffer or Uint8Array (including Node Buffer).
 */
export function isInputBinaryData(data: unknown): data is InputBinaryData {
  if (!data || typeof data !== 'object') return false;
  const tag = Object.prototype.toString.call(data);
  if (tag === '[object ArrayBuffer]') return true;
  return (
    ArrayBuffer.isView(data) &&
    (data instanceof Uint8Array || tag === '[object Uint8Array]')
  );
}

/**
 * Returns the byte length of text (UTF-8) or binary input data.
 */
export function getInputByteLength(data: InputData): number {
  if (typeof data === 'string') {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(data).byteLength;
    }
    return Buffer.byteLength(data, 'utf8');
  }
  return data.byteLength;
}
