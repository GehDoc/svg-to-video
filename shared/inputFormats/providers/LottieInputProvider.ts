import { calculateAspectRatio } from '../../analyzeSvgAnimation.js';
import {
  extractInputBaseName,
  getInputByteLength,
  isInputBinaryData,
  type InputCapability,
  type InputData,
  type InputDetectionMeta,
  type InputFormatProvider,
  type InputProbeContext,
  type InputProbeResult,
  type InputValidationResult,
} from '../types.js';

export const LOTTIE_MAX_DIMENSION = 16384;
export const LOTTIE_MAX_FPS = 1000;
export const LOTTIE_MAX_FRAMES = 1_000_000;

const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|bmp|avif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_FONT_DATA_URI_RE =
  /^data:(font\/(woff2?|ttf|otf|sfnt)|application\/(font-woff2?|vnd\.ms-fontobject|x-font-(?:ttf|otf|woff)));base64,[A-Za-z0-9+/=\s]+$/i;

export const LOTTIE_INPUT_CAPABILITY: InputCapability = Object.freeze({
  id: 'lottie-json',
  label: 'Lottie JSON',
  extensions: Object.freeze(['.json']),
  mimeTypes: Object.freeze(['application/json']),
  isBinary: false,
  supportsCaptureMethod: false,
  supportsLivePreview: true,
  hasNativeFps: true,
  defaultTelemetryCaptureMethod: 'canvas',
});

export function isPlainObject(
  value: unknown
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeContentSample(sample: InputData): string | null {
  if (typeof sample === 'string') return sample;
  if (isInputBinaryData(sample)) {
    const bytes =
      sample instanceof Uint8Array ? sample : new Uint8Array(sample);
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      return null;
    }
  }
  return null;
}

export function hasLottieShape(obj: Record<string, unknown>): boolean {
  return (
    typeof obj.fr === 'number' &&
    Number.isFinite(obj.fr) &&
    typeof obj.ip === 'number' &&
    Number.isFinite(obj.ip) &&
    typeof obj.op === 'number' &&
    Number.isFinite(obj.op) &&
    typeof obj.w === 'number' &&
    Number.isFinite(obj.w) &&
    typeof obj.h === 'number' &&
    Number.isFinite(obj.h) &&
    Array.isArray(obj.layers)
  );
}

function validateAssets(assets: unknown): string | null {
  if (!Array.isArray(assets)) {
    return 'Invalid Lottie JSON: assets must be an array.';
  }

  for (const asset of assets) {
    if (!isPlainObject(asset)) {
      return 'Invalid Lottie JSON: each asset entry must be an object.';
    }

    if (asset.u !== undefined) {
      if (typeof asset.u !== 'string' || asset.u.trim() !== '') {
        return 'External Lottie asset URLs or paths (assets[].u) are blocked for security reasons.';
      }
    }

    if (asset.p !== undefined) {
      if (typeof asset.p !== 'string') {
        return 'Invalid Lottie JSON: asset path (assets[].p) must be a string.';
      }
      const pVal = asset.p.trim();
      if (pVal !== '') {
        if (asset.e !== undefined && asset.e !== 1) {
          return 'External non-embedded Lottie assets are blocked for security reasons.';
        }
        if (!SAFE_RASTER_DATA_URI_RE.test(pVal)) {
          return 'Unsupported or unsafe Lottie asset URI. Only embedded raster image data URIs (PNG, JPEG, WebP, GIF, BMP, AVIF) are allowed.';
        }
      }
    } else if (asset.e === 0) {
      return 'External non-embedded Lottie assets are blocked for security reasons.';
    }
  }

  return null;
}

function validateFonts(fonts: unknown): string | null {
  if (!isPlainObject(fonts)) {
    return 'Invalid Lottie JSON: fonts must be an object.';
  }
  if (fonts.list === undefined) return null;
  if (!Array.isArray(fonts.list)) {
    return 'Invalid Lottie JSON: fonts.list must be an array.';
  }

  for (const font of fonts.list) {
    if (!isPlainObject(font)) continue;
    if (font.fPath !== undefined) {
      if (typeof font.fPath !== 'string') {
        return 'Invalid Lottie JSON: fonts.list[].fPath must be a string.';
      }
      const pathVal = font.fPath.trim();
      if (pathVal !== '' && !SAFE_FONT_DATA_URI_RE.test(pathVal)) {
        return 'External Lottie font URLs (fonts.list[].fPath) are blocked for security reasons.';
      }
    }
  }

  return null;
}

function collectFeatureWarnings(parsed: Record<string, unknown>): string[] {
  let hasExpressions = false;
  let has3DLayers = false;
  let hasAudioLayers = false;

  const inspectLayerList = (layerList: unknown[]) => {
    for (const layer of layerList) {
      if (!isPlainObject(layer)) continue;
      if (layer.ddd === 1) has3DLayers = true;
      if (layer.ty === 6) hasAudioLayers = true;
    }
  };

  const stack: unknown[] = [];
  if (Array.isArray(parsed.layers)) {
    inspectLayerList(parsed.layers);
    stack.push(parsed.layers);
  }
  if (Array.isArray(parsed.assets)) {
    for (const asset of parsed.assets) {
      if (isPlainObject(asset) && Array.isArray(asset.layers)) {
        inspectLayerList(asset.layers);
        stack.push(asset.layers);
      }
    }
  }

  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      for (let i = 0; i < current.length; i++) {
        stack.push(current[i]);
      }
      continue;
    }

    if (!isPlainObject(current)) continue;

    if (
      Object.prototype.hasOwnProperty.call(current, 'x') &&
      typeof current.x === 'string' &&
      current.x.trim().length > 0
    ) {
      hasExpressions = true;
    }

    for (const key of Object.keys(current)) {
      const value = current[key];
      if (typeof value === 'object' && value !== null) {
        stack.push(value);
      }
    }
  }

  const warnings: string[] = [];
  if (hasExpressions) {
    warnings.push(
      'Lottie JS expressions ("x") were detected and are ignored by the sandboxed canvas player.'
    );
  }
  if (has3DLayers) {
    warnings.push(
      '3D layers (ddd: 1) are only partially supported by the canvas renderer.'
    );
  }
  if (hasAudioLayers) {
    warnings.push(
      'Audio layers (ty: 6) are ignored because video output omits Lottie audio tracks.'
    );
  }
  return warnings;
}

export function validateParsedLottie(
  rawParsed: unknown,
  extraWarnings: readonly string[] = []
): {
  parsed?: Record<string, unknown>;
  result: InputValidationResult;
} {
  if (!isPlainObject(rawParsed)) {
    return {
      result: {
        valid: false,
        reason: 'Invalid Lottie JSON: root payload must be a JSON object.',
      },
    };
  }

  const { w, h, fr, ip, op, layers } = rawParsed;
  if (
    typeof w !== 'number' ||
    !Number.isFinite(w) ||
    w <= 0 ||
    typeof h !== 'number' ||
    !Number.isFinite(h) ||
    h <= 0
  ) {
    return {
      result: {
        valid: false,
        reason:
          'Invalid Lottie JSON: finite positive numeric dimensions ("w" and "h") are required.',
      },
    };
  }

  if (w > LOTTIE_MAX_DIMENSION || h > LOTTIE_MAX_DIMENSION) {
    return {
      result: {
        valid: false,
        reason: `Lottie dimensions ${w}x${h} exceed maximum supported size (${LOTTIE_MAX_DIMENSION}x${LOTTIE_MAX_DIMENSION}).`,
      },
    };
  }

  if (
    typeof fr !== 'number' ||
    !Number.isFinite(fr) ||
    fr <= 0 ||
    fr > LOTTIE_MAX_FPS
  ) {
    return {
      result: {
        valid: false,
        reason: `Invalid Lottie JSON: "fr" (frame rate) must be a finite number between 0 and ${LOTTIE_MAX_FPS}.`,
      },
    };
  }

  if (
    typeof ip !== 'number' ||
    !Number.isFinite(ip) ||
    typeof op !== 'number' ||
    !Number.isFinite(op)
  ) {
    return {
      result: {
        valid: false,
        reason:
          'Invalid Lottie JSON: finite numeric "ip" and "op" bounds are required.',
      },
    };
  }

  if (op < ip) {
    return {
      result: {
        valid: false,
        reason:
          'Invalid Lottie JSON: out-point ("op") cannot be less than in-point ("ip").',
      },
    };
  }

  if (op - ip > LOTTIE_MAX_FRAMES) {
    return {
      result: {
        valid: false,
        reason: `Lottie frame range (${op - ip} frames) exceeds maximum supported limit (${LOTTIE_MAX_FRAMES}).`,
      },
    };
  }

  if (!Array.isArray(layers)) {
    return {
      result: {
        valid: false,
        reason: 'Invalid Lottie JSON: "layers" array is required.',
      },
    };
  }

  if (rawParsed.assets !== undefined) {
    const assetError = validateAssets(rawParsed.assets);
    if (assetError) {
      return { result: { valid: false, reason: assetError } };
    }
  }

  if (rawParsed.fonts !== undefined) {
    const fontError = validateFonts(rawParsed.fonts);
    if (fontError) {
      return { result: { valid: false, reason: fontError } };
    }
  }

  const warnings = [...extraWarnings, ...collectFeatureWarnings(rawParsed)];
  return {
    parsed: rawParsed,
    result: {
      valid: true,
      ...(warnings.length > 0 ? { warnings } : {}),
    },
  };
}

function parseAndValidateLottie(data: InputData): {
  parsed?: Record<string, unknown>;
  result: InputValidationResult;
} {
  if (typeof data !== 'string') {
    return {
      result: {
        valid: false,
        reason: 'Lottie JSON input must be UTF-8 text, received binary data.',
      },
    };
  }

  const trimmed = data.trim();
  if (!trimmed) {
    return {
      result: {
        valid: false,
        reason: 'Lottie JSON content is empty.',
      },
    };
  }

  let rawParsed: unknown;
  try {
    rawParsed = JSON.parse(trimmed);
  } catch {
    return {
      result: {
        valid: false,
        reason: 'Invalid Lottie JSON: malformed JSON syntax.',
      },
    };
  }

  return validateParsedLottie(rawParsed);
}

export function probeParsedLottie(
  parsed: Record<string, unknown>,
  warnings?: string[]
): InputProbeResult {
  const width = Math.round(parsed.w as number);
  const height = Math.round(parsed.h as number);
  const fr = parsed.fr as number;
  const ip = parsed.ip as number;
  const op = parsed.op as number;
  const layers = parsed.layers as unknown[];

  const totalFrames = Math.max(0, op - ip);
  const duration = fr > 0 ? totalFrames / fr : 0;

  return {
    width,
    height,
    isDimensionsDetected: true,
    duration,
    hasAnimation: totalFrames > 0 && layers.length > 0,
    nativeFps: fr,
    aspectRatio: calculateAspectRatio(width, height),
    ...(warnings && warnings.length > 0 ? { warnings } : {}),
    metadata: {
      version: typeof parsed.v === 'string' ? parsed.v : undefined,
      name: typeof parsed.nm === 'string' ? parsed.nm : undefined,
      inPoint: ip,
      outPoint: op,
      totalFrames,
    },
  };
}

export class LottieInputProvider implements InputFormatProvider {
  readonly capability: InputCapability = LOTTIE_INPUT_CAPABILITY;

  canHandle(meta: InputDetectionMeta): boolean {
    const hasJsonExt = Boolean(
      meta.fileName && meta.fileName.toLowerCase().trim().endsWith('.json')
    );
    const hasJsonMime = Boolean(
      meta.mimeType &&
      meta.mimeType.toLowerCase().split(';')[0].trim() === 'application/json'
    );

    if (meta.contentSample !== undefined) {
      const sampleText = decodeContentSample(meta.contentSample);
      if (!sampleText) return false;
      const trimmed = sampleText.trim();
      if (!trimmed.startsWith('{')) return false;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        return isPlainObject(parsed) && hasLottieShape(parsed);
      } catch {
        return false;
      }
    }

    return hasJsonExt || hasJsonMime;
  }

  getBaseName(fileName: string): string {
    return extractInputBaseName(fileName, this.capability.extensions);
  }

  validate(
    data: InputData,
    context?: InputProbeContext
  ): InputValidationResult {
    if (
      context?.maxPayloadBytes !== undefined &&
      getInputByteLength(data) > context.maxPayloadBytes
    ) {
      return {
        valid: false,
        reason: `Lottie JSON payload exceeds maximum allowed size (${context.maxPayloadBytes} bytes).`,
      };
    }

    return parseAndValidateLottie(data).result;
  }

  probe(data: InputData, context?: InputProbeContext): InputProbeResult {
    if (
      context?.maxPayloadBytes !== undefined &&
      getInputByteLength(data) > context.maxPayloadBytes
    ) {
      throw new Error(
        `Lottie JSON payload exceeds maximum allowed size (${context.maxPayloadBytes} bytes).`
      );
    }

    const { parsed, result } = parseAndValidateLottie(data);
    if (!result.valid || !parsed) {
      throw new Error(result.reason || 'Invalid Lottie JSON.');
    }

    return probeParsedLottie(parsed, result.warnings);
  }
}
