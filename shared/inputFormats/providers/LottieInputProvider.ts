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

import { MAX_CANVAS_PIXELS } from '../../dimensionUtils.js';

export const LOTTIE_MAX_DIMENSION = 16384;
export const LOTTIE_MAX_PIXELS = MAX_CANVAS_PIXELS;
export const LOTTIE_MIN_FPS = 0.01;
export const LOTTIE_MAX_FPS = 1000;
export const LOTTIE_MAX_FRAMES = 1_000_000;
export const LOTTIE_MAX_DURATION_SECONDS = 3600;
export const LOTTIE_MAX_AST_DEPTH = 128;
export const LOTTIE_MAX_REPEATER_COPIES = 1000;
export const LOTTIE_MAX_TRACK_MATTE_LAYERS = 128;

export const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|bmp|avif);base64,[A-Za-z0-9+/= \t\r\n]+$/i;
export const SAFE_FONT_DATA_URI_RE =
  /^data:(font\/(woff2?|ttf|otf|sfnt)|application\/(font-woff2?|vnd\.ms-fontobject|x-font-(?:ttf|otf|woff)));base64,[A-Za-z0-9+/= \t\r\n]+$/i;
const SAFE_FONT_FAMILY_RE = /^[A-Za-z0-9 _.,-]+$/;
const SAFE_FONT_META_RE = /^[A-Za-z0-9 _.,-]*$/;
const MAX_FONT_IDENT_LENGTH = 128;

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

    if (asset.t === 3) {
      return 'External Lottie footage assets (assets[].t = 3) are blocked for security reasons.';
    }

    if (asset.w !== undefined) {
      if (
        typeof asset.w !== 'number' ||
        !Number.isFinite(asset.w) ||
        asset.w <= 0 ||
        asset.w > LOTTIE_MAX_DIMENSION
      ) {
        return `Invalid Lottie JSON: asset width must be a finite positive number <= ${LOTTIE_MAX_DIMENSION}.`;
      }
    }

    if (asset.h !== undefined) {
      if (
        typeof asset.h !== 'number' ||
        !Number.isFinite(asset.h) ||
        asset.h <= 0 ||
        asset.h > LOTTIE_MAX_DIMENSION
      ) {
        return `Invalid Lottie JSON: asset height must be a finite positive number <= ${LOTTIE_MAX_DIMENSION}.`;
      }
    }

    if (
      typeof asset.w === 'number' &&
      typeof asset.h === 'number' &&
      asset.w * asset.h > LOTTIE_MAX_PIXELS
    ) {
      return `Invalid Lottie JSON: asset pixel area (${asset.w}x${asset.h}) exceeds safe pixel budget (${LOTTIE_MAX_PIXELS}).`;
    }

    if (asset.u !== undefined) {
      if (typeof asset.u !== 'string' || asset.u.trim() !== '') {
        return 'External Lottie asset URLs or paths (assets[].u) are blocked for security reasons.';
      }
    }

    const isPrecomp = Array.isArray(asset.layers);

    if (asset.p !== undefined) {
      if (typeof asset.p !== 'string') {
        return 'Invalid Lottie JSON: asset path (assets[].p) must be a string.';
      }
      const pVal = asset.p.trim();
      if (pVal === '' && !isPrecomp) {
        return 'Invalid Lottie JSON: non-precomposition asset path (assets[].p) must not be empty.';
      }
      if (pVal !== '') {
        if (asset.e !== undefined && asset.e !== 1) {
          return 'External non-embedded Lottie assets are blocked for security reasons.';
        }
        if (!SAFE_RASTER_DATA_URI_RE.test(pVal)) {
          return 'Unsupported or unsafe Lottie asset URI. Only embedded raster image data URIs (PNG, JPEG, WebP, GIF, BMP, AVIF) are allowed.';
        }
      }
    } else if (asset.e === 0 || !isPrecomp) {
      return 'External or incomplete non-precomposition Lottie assets are blocked for security reasons.';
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
    if (!isPlainObject(font)) {
      return 'Invalid Lottie JSON: each fonts.list entry must be an object.';
    }

    if (font.fFamily !== undefined) {
      if (typeof font.fFamily !== 'string') {
        return 'Invalid Lottie JSON: fonts.list[].fFamily must be a string.';
      }
      const familyVal = font.fFamily.trim();
      if (
        familyVal.length === 0 ||
        font.fFamily.length > MAX_FONT_IDENT_LENGTH ||
        !SAFE_FONT_FAMILY_RE.test(font.fFamily)
      ) {
        return 'Invalid or unsafe Lottie font family (fonts.list[].fFamily): contains disallowed characters or exceeds max length.';
      }
    }

    for (const metaField of ['fStyle', 'fClass', 'fName'] as const) {
      const val = font[metaField];
      if (val !== undefined) {
        if (
          typeof val !== 'string' ||
          val.length > MAX_FONT_IDENT_LENGTH ||
          !SAFE_FONT_META_RE.test(val)
        ) {
          return `Invalid or unsafe Lottie font metadata (fonts.list[].${metaField}).`;
        }
      }
    }

    if (font.fOrigin !== undefined && typeof font.fOrigin !== 'string') {
      return 'Invalid Lottie JSON: fonts.list[].fOrigin must be a string.';
    }
    if (
      font.origin !== undefined &&
      (typeof font.origin !== 'number' || !Number.isFinite(font.origin))
    ) {
      return 'Invalid Lottie JSON: fonts.list[].origin must be a finite number.';
    }

    if (font.fPath !== undefined) {
      if (typeof font.fPath !== 'string') {
        return 'Invalid Lottie JSON: fonts.list[].fPath must be a string.';
      }
      const pathVal = font.fPath.trim();
      if (font.fPath.length > 0 && pathVal === '') {
        return 'Invalid Lottie JSON: fonts.list[].fPath must not be whitespace-only.';
      }
      if (pathVal !== '') {
        if (
          font.fOrigin === 'g' ||
          font.fOrigin === 't' ||
          font.origin === 1 ||
          font.origin === 2
        ) {
          return 'External Lottie font stylesheet origins (fOrigin "g"/"t") are blocked for security reasons.';
        }
        if (!SAFE_FONT_DATA_URI_RE.test(pathVal)) {
          return 'External Lottie font URLs (fonts.list[].fPath) are blocked for security reasons.';
        }
      }
    }
  }

  return null;
}

function validateTextLayerBox(layer: Record<string, unknown>): string | null {
  if (layer.ty !== 5 || !isPlainObject(layer.t)) return null;
  const doc = layer.t.d;
  if (!isPlainObject(doc) || !Array.isArray(doc.k)) return null;

  for (const kf of doc.k) {
    if (!isPlainObject(kf) || !isPlainObject(kf.s)) continue;
    const text = kf.s.t;
    const sz = kf.s.sz;
    if (typeof text === 'string' && text.length > 0 && Array.isArray(sz)) {
      const boxWidth = sz[0];
      if (
        typeof boxWidth !== 'number' ||
        !Number.isFinite(boxWidth) ||
        boxWidth <= 0
      ) {
        return 'Invalid Lottie JSON: text layer box width (sz[0]) must be positive when text is non-empty.';
      }
    }
  }
  return null;
}

function exceedsEndpointCap(val: unknown, maxVal: number): boolean {
  if (typeof val === 'number') {
    return !Number.isFinite(val) || val > maxVal;
  }
  if (Array.isArray(val) && typeof val[0] === 'number') {
    return !Number.isFinite(val[0]) || val[0] > maxVal;
  }
  return false;
}

function exceedsNumericCap(val: unknown, maxVal: number): boolean {
  if (typeof val === 'number') {
    return !Number.isFinite(val) || val > maxVal;
  }
  if (Array.isArray(val)) {
    return val.some((entry) => {
      if (typeof entry === 'number') {
        return !Number.isFinite(entry) || entry > maxVal;
      }
      if (isPlainObject(entry)) {
        return (
          exceedsEndpointCap(entry.s, maxVal) ||
          exceedsEndpointCap(entry.e, maxVal)
        );
      }
      return false;
    });
  }
  return false;
}

function detectPrecompCycle(rootLayers: unknown[], assets: unknown): boolean {
  const precompRefs = new Map<string, string[]>();
  const collectRefs = (layers: unknown[]): string[] => {
    const refs: string[] = [];
    for (const layer of layers) {
      if (
        isPlainObject(layer) &&
        layer.ty === 0 &&
        typeof layer.refId === 'string'
      ) {
        refs.push(layer.refId);
      }
    }
    return refs;
  };

  if (Array.isArray(assets)) {
    for (const asset of assets) {
      if (
        isPlainObject(asset) &&
        typeof asset.id === 'string' &&
        Array.isArray(asset.layers)
      ) {
        precompRefs.set(asset.id, collectRefs(asset.layers));
      }
    }
  }

  const state = new Map<string, 1 | 2>();
  const hasCycleFrom = (startId: string): boolean => {
    if (state.get(startId) === 2) return false;
    const dfsStack: Array<{ id: string; nextIdx: number }> = [
      { id: startId, nextIdx: 0 },
    ];
    state.set(startId, 1);

    while (dfsStack.length > 0) {
      const top = dfsStack[dfsStack.length - 1];
      const deps = precompRefs.get(top.id) ?? [];
      if (top.nextIdx >= deps.length) {
        state.set(top.id, 2);
        dfsStack.pop();
        continue;
      }
      const dep = deps[top.nextIdx++];
      const depState = state.get(dep);
      if (depState === 1) return true;
      if (!depState && precompRefs.has(dep)) {
        state.set(dep, 1);
        dfsStack.push({ id: dep, nextIdx: 0 });
      }
    }
    return false;
  };

  for (const rootRef of collectRefs(rootLayers)) {
    if (hasCycleFrom(rootRef)) return true;
  }
  for (const id of precompRefs.keys()) {
    if (hasCycleFrom(id)) return true;
  }
  return false;
}

function validateAndCollectAst(parsed: Record<string, unknown>): {
  error?: string;
  warnings: string[];
} {
  let hasExpressions = false;
  let has3DLayers = false;
  let hasAudioLayers = false;
  let trackMatteCount = 0;

  const stack: Array<{ node: unknown; depth: number }> = [];

  const inspectLayerList = (layerList: unknown[]): string | null => {
    for (const layer of layerList) {
      if (!isPlainObject(layer)) {
        return 'Invalid Lottie JSON: each layer entry must be an object.';
      }
      if (layer.ddd === 1) has3DLayers = true;
      if (layer.ty === 6) hasAudioLayers = true;
      if (typeof layer.tt === 'number' && layer.tt >= 1) {
        trackMatteCount += 1;
        if (trackMatteCount > LOTTIE_MAX_TRACK_MATTE_LAYERS) {
          return `Lottie track-matte layer count exceeds maximum supported limit (${LOTTIE_MAX_TRACK_MATTE_LAYERS}).`;
        }
      }
      const textErr = validateTextLayerBox(layer);
      if (textErr) return textErr;
    }
    return null;
  };

  if (Array.isArray(parsed.layers)) {
    const err = inspectLayerList(parsed.layers);
    if (err) return { error: err, warnings: [] };
    if (detectPrecompCycle(parsed.layers, parsed.assets)) {
      return {
        error: 'Invalid Lottie JSON: cyclic precomposition reference detected.',
        warnings: [],
      };
    }
    stack.push({ node: parsed.layers, depth: 1 });
  }
  if (Array.isArray(parsed.assets)) {
    for (const asset of parsed.assets) {
      if (isPlainObject(asset) && Array.isArray(asset.layers)) {
        const err = inspectLayerList(asset.layers);
        if (err) return { error: err, warnings: [] };
        stack.push({ node: asset.layers, depth: 2 });
      }
    }
  }

  while (stack.length > 0) {
    const item = stack.pop()!;
    if (item.depth > LOTTIE_MAX_AST_DEPTH) {
      return {
        error: `Invalid Lottie JSON: nesting depth exceeds maximum supported limit (${LOTTIE_MAX_AST_DEPTH}).`,
        warnings: [],
      };
    }

    const current = item.node;
    if (Array.isArray(current)) {
      for (let i = 0; i < current.length; i++) {
        const child = current[i];
        if (typeof child === 'object' && child !== null) {
          stack.push({ node: child, depth: item.depth + 1 });
        }
      }
      continue;
    }

    if (!isPlainObject(current)) continue;

    if (
      current.ty === 'rp' &&
      isPlainObject(current.c) &&
      exceedsNumericCap(current.c.k, LOTTIE_MAX_REPEATER_COPIES)
    ) {
      return {
        error: `Lottie repeater copy count exceeds maximum supported limit (${LOTTIE_MAX_REPEATER_COPIES}).`,
        warnings: [],
      };
    }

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
        stack.push({ node: value, depth: item.depth + 1 });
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
  return { warnings };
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
    w < 1 ||
    typeof h !== 'number' ||
    !Number.isFinite(h) ||
    h < 1
  ) {
    return {
      result: {
        valid: false,
        reason:
          'Invalid Lottie JSON: finite positive numeric dimensions ("w" and "h" >= 1) are required.',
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
    w * h > LOTTIE_MAX_PIXELS ||
    Math.round(w) * Math.round(h) > LOTTIE_MAX_PIXELS
  ) {
    return {
      result: {
        valid: false,
        reason: `Lottie dimensions ${w}x${h} exceed maximum supported pixel budget (${LOTTIE_MAX_PIXELS} pixels).`,
      },
    };
  }

  if (
    typeof fr !== 'number' ||
    !Number.isFinite(fr) ||
    fr < LOTTIE_MIN_FPS ||
    fr > LOTTIE_MAX_FPS
  ) {
    return {
      result: {
        valid: false,
        reason: `Invalid Lottie JSON: "fr" (frame rate) must be a finite number between ${LOTTIE_MIN_FPS} and ${LOTTIE_MAX_FPS}.`,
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

  if ((op - ip) / fr > LOTTIE_MAX_DURATION_SECONDS) {
    return {
      result: {
        valid: false,
        reason: `Lottie duration exceeds maximum supported limit (${LOTTIE_MAX_DURATION_SECONDS}s).`,
      },
    };
  }

  if (
    rawParsed.segments !== undefined &&
    (!Array.isArray(rawParsed.segments) || rawParsed.segments.length > 0)
  ) {
    return {
      result: {
        valid: false,
        reason:
          'External Lottie segment loading ("segments") is blocked for security reasons.',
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

  const astResult = validateAndCollectAst(rawParsed);
  if (astResult.error) {
    return { result: { valid: false, reason: astResult.error } };
  }

  const warnings = [...extraWarnings, ...astResult.warnings];
  return {
    parsed: rawParsed,
    result: {
      valid: true,
      ...(warnings.length > 0 ? { warnings } : {}),
    },
  };
}

interface CachedLottieSummary {
  rawText: string;
  validation: InputValidationResult;
  probe?: InputProbeResult;
}

let cachedLottieSummary: CachedLottieSummary | null = null;

/**
 * Clears the single-entry exact-string Lottie validation/probe summary cache.
 */
export function clearLottieValidationCache(): void {
  cachedLottieSummary = null;
}

/**
 * Validates and parses a Lottie JSON payload in a single `JSON.parse` pass,
 * enforcing optional `maxPayloadBytes` bounds before parsing.
 */
export function parseAndValidateLottie(
  data: InputData,
  context?: InputProbeContext
): {
  parsed?: Record<string, unknown>;
  result: InputValidationResult;
} {
  if (
    context?.maxPayloadBytes !== undefined &&
    (!Number.isFinite(context.maxPayloadBytes) ||
      getInputByteLength(data) > context.maxPayloadBytes)
  ) {
    return {
      result: {
        valid: false,
        reason: `Lottie JSON payload exceeds maximum allowed size (${context.maxPayloadBytes} bytes).`,
      },
    };
  }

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

  const validated = validateParsedLottie(rawParsed);
  cachedLottieSummary = {
    rawText: data,
    validation: validated.result,
    ...(validated.result.valid && validated.parsed
      ? {
          probe: probeParsedLottie(validated.parsed, validated.result.warnings),
        }
      : {}),
  };
  return validated;
}

export function probeParsedLottie(
  parsed: Record<string, unknown>,
  warnings?: string[]
): InputProbeResult {
  const width = Math.max(1, Math.round(parsed.w as number));
  const height = Math.max(1, Math.round(parsed.h as number));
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
      (!Number.isFinite(context.maxPayloadBytes) ||
        getInputByteLength(data) > context.maxPayloadBytes)
    ) {
      return {
        valid: false,
        reason: `Lottie JSON payload exceeds maximum allowed size (${context.maxPayloadBytes} bytes).`,
      };
    }

    if (typeof data === 'string' && cachedLottieSummary?.rawText === data) {
      return cachedLottieSummary.validation;
    }

    return parseAndValidateLottie(data, context).result;
  }

  probe(data: InputData, context?: InputProbeContext): InputProbeResult {
    if (
      context?.maxPayloadBytes !== undefined &&
      (!Number.isFinite(context.maxPayloadBytes) ||
        getInputByteLength(data) > context.maxPayloadBytes)
    ) {
      throw new Error(
        `Lottie JSON payload exceeds maximum allowed size (${context.maxPayloadBytes} bytes).`
      );
    }

    if (typeof data === 'string' && cachedLottieSummary?.rawText === data) {
      const { validation, probe } = cachedLottieSummary;
      if (!validation.valid || !probe) {
        throw new Error(validation.reason || 'Invalid Lottie JSON.');
      }
      return probe;
    }

    const { parsed, result } = parseAndValidateLottie(data, context);
    if (!result.valid || !parsed) {
      throw new Error(result.reason || 'Invalid Lottie JSON.');
    }

    return probeParsedLottie(parsed, result.warnings);
  }
}
