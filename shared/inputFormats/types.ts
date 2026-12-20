import type { AspectRatio } from '../analyzeSvgAnimation.js';
import type { CaptureMethodType } from '../analytics-schema.js';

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
  /**
   * True when the Web Studio renderer uses SVG's DOM "Bake & Clean" pipeline
   * (`optimal` vs `high-fidelity` capture modes). Direct-canvas formats such as
   * Lottie render pixel-exact frames directly onto `<canvas>` and set this to false.
   */
  readonly supportsCaptureMethod: boolean;
  readonly supportsLivePreview: boolean;
  readonly hasNativeFps: boolean;
  /** Telemetry capture method logged when `supportsCaptureMethod` is false (e.g. `'canvas'`). */
  readonly defaultTelemetryCaptureMethod?: CaptureMethodType;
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
  getBaseName(fileName: string): string;
  validate(data: InputData, context?: InputProbeContext): InputValidationResult;
  probe(data: InputData, context?: InputProbeContext): InputProbeResult;
}

/**
 * Extracts a safe output base filename from a path or filename by stripping
 * directory segments and the longest matching format extension (case-insensitive),
 * falling back to stripping the final `.ext`.
 */
export function extractInputBaseName(
  fileName: string,
  extensions: readonly string[] = []
): string {
  const base = fileName.trim().split(/[\\/]/).pop() || '';
  if (!base) return 'animation';

  const lowerBase = base.toLowerCase();
  const normalizedExts = extensions
    .map((ext) => {
      const cleaned = ext.toLowerCase().trim();
      return cleaned.startsWith('.') ? cleaned : `.${cleaned}`;
    })
    .filter((ext) => ext.length > 1)
    .sort((a, b) => b.length - a.length);

  for (const ext of normalizedExts) {
    if (lowerBase.endsWith(ext) && base.length > ext.length) {
      return base.slice(0, base.length - ext.length);
    }
  }

  const lastDot = base.lastIndexOf('.');
  if (lastDot > 0) {
    return base.slice(0, lastDot);
  }
  return base;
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
 * Returns the UTF-8 byte length of text or binary input data without allocating
 * a temporary encoded buffer.
 */
export function getInputByteLength(data: InputData): number {
  if (typeof data === 'string') {
    if (
      typeof Buffer !== 'undefined' &&
      typeof Buffer.byteLength === 'function'
    ) {
      return Buffer.byteLength(data, 'utf8');
    }
    let bytes = 0;
    for (let i = 0; i < data.length; i++) {
      const code = data.charCodeAt(i);
      if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        const next = i + 1 < data.length ? data.charCodeAt(i + 1) : 0;
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }
  return data.byteLength;
}
