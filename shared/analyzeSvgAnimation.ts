import {
  extractTimes,
  isRootCssSelector,
  parseCssDeclarationBlocks,
  parseCssDeclarations,
  parseInlineStyleDimensions,
  parsePixelDimension,
  resolveCssVars,
  splitCssTopLevel,
} from './cssUtils.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from './dimensionUtils.js';

export { extractTimes, parsePixelDimension };

/**
 * Utility to analyze SVG content and detect its animation duration.
 */

export interface AnimationInfo {
  duration: number; // in seconds
  isLooping: boolean;
}

/**
 * Parses an SVG clock value (e.g., "5s", "100ms", "1:30") into seconds.
 */
export function parseClockValue(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === 'indefinite') return Infinity;

  // hh:mm:ss.sss or mm:ss.sss
  const parts = trimmed.split(':');
  if (parts.length > 1) {
    let seconds = 0;
    if (parts.length === 3) {
      seconds += parseFloat(parts[0]) * 3600; // hours
      seconds += parseFloat(parts[1]) * 60; // minutes
      seconds += parseFloat(parts[2]); // seconds
    } else if (parts.length === 2) {
      seconds += parseFloat(parts[0]) * 60; // minutes
      seconds += parseFloat(parts[1]); // seconds
    }
    return isNaN(seconds) ? null : seconds;
  }

  // 5s, 100ms, 1min, 1h
  const match = trimmed.match(/^([\d.]+)(h|min|s|ms)?$/);
  if (!match) return null;
  const num = parseFloat(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  switch (unit) {
    case 'h':
      return num * 3600;
    case 'min':
      return num * 60;
    case 's':
      return num;
    case 'ms':
      return num / 1000;
    default:
      return num;
  }
}

/**
 * Computes the Greatest Common Divisor of two numbers.
 * Used for calculating the Least Common Multiple (LCM).
 */
export function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b) {
    a %= b;
    [a, b] = [b, a];
  }
  return a;
}

/**
 * Computes the Least Common Multiple of two numbers.
 * Used to find the synchronization point of multiple looping animations.
 */
export function lcm(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return Math.abs(a * (b / gcd(a, b)));
}

/**
 * Computes the Least Common Multiple of an array of numbers.
 * Caps the result at 1 hour (3,600,000 ms) to avoid infinite loops or astronomical durations.
 */
export function calculateLCM(numbers: number[]): number {
  if (numbers.length === 0) return 0;
  let result = numbers[0];
  if (result > 3600000) return 3600000;
  for (let i = 1; i < numbers.length; i++) {
    result = lcm(result, numbers[i]);
    if (result > 3600000) return 3600000;
  }
  return result;
}

/**
 * Attributes baked via CSS `getComputedStyle` or snapshotted via SVG2 `animVal`
 * in Web Studio's `SvgRenderer` Bake & Clean pipeline. Kept lowercase for
 * case-insensitive comparison.
 */
const WEB_STUDIO_SUPPORTED_SMIL_ATTRS = new Set([
  // CSS-baked presentation properties
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'display',
  'visibility',
  'filter',
  'mask',
  'clip-path',
  'clip-rule',
  'stop-color',
  'stop-opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'text-decoration',
  'dominant-baseline',
  'alignment-baseline',
  'baseline-shift',
  'transform',
  'transform-origin',
  'transform-box',
  'translate',
  'rotate',
  'scale',
  'vector-effect',
  'paint-order',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'x',
  'y',
  'width',
  'height',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'color',
  'flood-color',
  'flood-opacity',
  'lighting-color',
  'mix-blend-mode',
  'isolation',
  // Non-CSS XML attributes snapshotted via SVG2 animVal in renderer.ts
  'points',
  'viewbox',
  'gradienttransform',
  'patterntransform',
  'offset',
  'stddeviation',
  'startoffset',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'fx',
  'fy',
  'fr',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'pathlength',
]);

/**
 * Detects SMIL animation elements/attributes that Web Studio's Bake & Clean
 * pipeline cannot snapshot accurately (e.g., `<animateColor>` or non-CSS XML
 * attributes outside the baked/snapshotted set). Returns deduplicated,
 * user-friendly non-blocking warning messages. Intended for Web Studio only
 * (CLI and MCP render SMIL natively via Chromium).
 */
export function detectUnsupportedWebSmilAttributes(
  svgContent: string,
  parserOverride?: typeof DOMParser
): string[] {
  const Parser =
    parserOverride ||
    (typeof DOMParser !== 'undefined' ? DOMParser : undefined);
  if (!Parser) {
    throw new Error(
      'DOMParser is not available. Provide it via parserOverride.'
    );
  }
  const parser = new Parser();
  const root = parser.parseFromString(svgContent, 'image/svg+xml');
  const warnings: string[] = [];
  const seen = new Set<string>();
  const maxWarnings = 12;
  const maxAttrLen = 64;
  let suppressedCount = 0;

  const sanitizeAttrDisplay = (raw: string): string => {
    const cleaned = raw.replace(/[^A-Za-z0-9_.:-]/g, '');
    if (!cleaned) return '(invalid-name)';
    return cleaned.length > maxAttrLen
      ? `${cleaned.slice(0, maxAttrLen)}…`
      : cleaned;
  };

  const pushWarning = (key: string, message: string): void => {
    if (seen.has(key)) return;
    seen.add(key);
    if (warnings.length < maxWarnings) {
      warnings.push(message);
    } else {
      suppressedCount++;
    }
  };

  const smilElements = root.querySelectorAll(
    'animateColor, animate, set, animateTransform'
  );
  smilElements.forEach((el) => {
    const tag = (el.localName || el.tagName).toLowerCase();
    if (tag === 'animatecolor') {
      pushWarning(
        'tag:animatecolor',
        'SVG uses deprecated <animateColor>, which may not animate consistently in Web Studio Bake & Clean capture. Use the CLI for native rendering or switch to <animate>.'
      );
      return;
    }

    const attrName = el.getAttribute('attributeName')?.trim();
    if (!attrName) return;
    const normalizedAttr = attrName.toLowerCase();
    if (WEB_STUDIO_SUPPORTED_SMIL_ATTRS.has(normalizedAttr)) return;

    const safeDisplay = sanitizeAttrDisplay(attrName);
    pushWarning(
      `attr:${tag}:${normalizedAttr}`,
      `SMIL <${tag} attributeName="${safeDisplay}"> is not snapshotted by Web Studio Bake & Clean capture; use the CLI for native rendering.`
    );
  });

  if (suppressedCount > 0) {
    warnings.push(
      `…and ${suppressedCount} more unsupported SMIL animation${suppressedCount === 1 ? '' : 's'}.`
    );
  }

  return warnings;
}

/**
 * Analyzes the provided SVG content (string) and returns a recommended duration.
 * Accepts an optional DOMParser to use if the environment doesn't have a global one.
 */
export const analyzeSvgAnimation = (
  svgContent: string,
  parserOverride?: typeof DOMParser
): number | undefined => {
  const Parser =
    parserOverride ||
    (typeof DOMParser !== 'undefined' ? DOMParser : undefined);
  if (!Parser) {
    throw new Error(
      'DOMParser is not available. Provide it via parserOverride.'
    );
  }
  const parser = new Parser();
  const root = parser.parseFromString(svgContent, 'image/svg+xml');

  const animations: AnimationInfo[] = [];

  // 1. Manual SMIL Parsing
  const smilElements = root.querySelectorAll(
    'animate, animateTransform, animateMotion, animateColor, set'
  );
  smilElements.forEach((el) => {
    const dur = parseClockValue(el.getAttribute('dur')) || 0;
    const begin = parseClockValue(el.getAttribute('begin')) || 0;
    const repeatCount = el.getAttribute('repeatCount');
    const repeatDur = parseClockValue(el.getAttribute('repeatDur'));
    const isLooping = repeatCount === 'indefinite' || repeatDur === Infinity;

    let totalDur = dur;
    if (!isLooping) {
      if (repeatCount) {
        const count = parseFloat(repeatCount);
        if (!isNaN(count)) totalDur *= count;
      }
      if (repeatDur !== null && repeatDur < Infinity) {
        totalDur = Math.max(totalDur, repeatDur);
      }
    }

    animations.push({
      duration: isLooping ? dur : begin + totalDur,
      isLooping,
    });
  });

  // 2. CSS Animation Detection (Heuristic, linear-time brace/comment/string-aware)
  const styleTags = Array.from(root.querySelectorAll('style'));
  const elementsWithStyle = Array.from(root.querySelectorAll('[style]'));

  const styleBlocks = styleTags.flatMap((s) =>
    parseCssDeclarationBlocks(s.textContent || '')
  );
  const inlineBlocks = elementsWithStyle
    .map((el) => el.getAttribute('style') || '')
    .filter((s) => s.trim().length > 0)
    .map((block) => ({ selector: '', block }));

  const parsedBlocks = [...styleBlocks, ...inlineBlocks].map(
    ({ selector, block }) => ({
      isRoot: isRootCssSelector(selector),
      declarations: parseCssDeclarations(block),
    })
  );

  // Prefer root-level (`:root`, `svg`, `html`, `body`, `*`) bindings in
  // globalVars so a scoped rule like `.local { --myDur: 4s }` does not leak
  // into `.global` when `:root { --myDur: 2s }` is defined.
  const globalVars = new Map<string, string>();
  const rootVarNames = new Set<string>();
  for (const { isRoot, declarations } of parsedBlocks) {
    for (const [name, rawVal] of declarations) {
      if (!name.startsWith('--')) continue;
      if (isRoot) {
        globalVars.set(name, rawVal);
        rootVarNames.add(name);
      } else if (!rootVarNames.has(name)) {
        globalVars.set(name, rawVal);
      }
    }
  }

  for (const { declarations } of parsedBlocks) {
    const localVars = new Map<string, string>();
    for (const [name, rawVal] of declarations) {
      if (name.startsWith('--')) {
        localVars.set(name, rawVal);
      }
    }

    // Track durations and delays per rule to handle separate properties
    let maxRuleDur = 0;
    let maxRuleDelay = 0;
    let ruleHasInfinite = false;

    for (const [name, rawVal] of declarations) {
      if (name.startsWith('--')) continue;
      if (
        name !== 'animation' &&
        name !== 'transition' &&
        name !== 'animation-iteration-count' &&
        !name.includes('duration') &&
        !name.includes('delay')
      ) {
        continue;
      }

      const resolvedVal = resolveCssVars(rawVal, localVars, globalVars);
      if (resolvedVal === null) continue;
      const val = resolvedVal.toLowerCase();

      if (name === 'animation' || name === 'transition') {
        const subs = splitCssTopLevel(val, ',');
        for (const sub of subs) {
          const times = extractTimes(sub);
          const isLooping = /\binfinite\b/i.test(sub);
          if (times.length > 0) {
            if (isLooping) {
              animations.push({ duration: times[0], isLooping: true });
              // Also track total effective time (dur + delay) for the first iteration
              animations.push({
                duration: times.reduce((a, b) => a + b, 0),
                isLooping: false,
              });
            } else {
              animations.push({
                duration: times.reduce((a, b) => a + b, 0),
                isLooping: false,
              });
            }
          }
        }
      } else if (name === 'animation-iteration-count') {
        if (/\binfinite\b/i.test(val)) {
          ruleHasInfinite = true;
        }
      } else if (name.includes('duration')) {
        const times = extractTimes(val);
        if (times.length > 0) {
          maxRuleDur = Math.max(maxRuleDur, ...times);
        }
      } else if (name.includes('delay')) {
        const times = extractTimes(val);
        if (times.length > 0) {
          maxRuleDelay = Math.max(maxRuleDelay, ...times);
        }
      }
    }

    if (maxRuleDur > 0 || maxRuleDelay > 0) {
      animations.push({
        duration: maxRuleDur + maxRuleDelay,
        isLooping: ruleHasInfinite,
      });
    }
  }

  if (animations.length === 0) return undefined;

  const looping = animations.filter((a) => a.isLooping).map((a) => a.duration);
  const nonLooping = animations
    .filter((a) => !a.isLooping)
    .map((a) => a.duration);

  if (looping.length > 0) {
    const loopingMs = looping.map((d) => Math.round(d * 1000));
    const lcmMs = calculateLCM(loopingMs);
    const maxNonLoopingS = nonLooping.length > 0 ? Math.max(...nonLooping) : 0;

    let totalMs = lcmMs;
    if (lcmMs > 0 && maxNonLoopingS * 1000 > totalMs) {
      totalMs = Math.ceil((maxNonLoopingS * 1000) / lcmMs) * lcmMs;
    } else if (lcmMs === 0 && maxNonLoopingS > 0) {
      totalMs = maxNonLoopingS * 1000;
    }
    return totalMs > 0 ? totalMs / 1000 : undefined;
  } else if (nonLooping.length > 0) {
    return Math.max(...nonLooping);
  }

  return undefined;
};

export interface ParsedSvgDimensions {
  width: number;
  height: number;
  isDimensionsDetected: boolean;
}

const MAX_DIMENSION_TOKEN_LENGTH = 128;
const STRICT_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * Parses SVG content to extract width and height from width/height attributes,
 * viewBox, or inline SVG CSS dimensions, falling back to the default dimensions.
 * Accepts an optional DOMParser override for non-browser environments.
 */
export const parseSvgDimensions = (
  svgContent: string,
  parserOverride?: typeof DOMParser
): ParsedSvgDimensions => {
  const Parser =
    parserOverride ||
    (typeof DOMParser !== 'undefined' ? DOMParser : undefined);
  if (!Parser) {
    throw new Error(
      'DOMParser is not available. Provide it via parserOverride.'
    );
  }
  const parser = new Parser();
  const doc = parser.parseFromString(svgContent, 'image/svg+xml');
  const svg = doc.querySelector('svg');

  if (!svg) throw new Error('Invalid SVG content');

  const widthAttr = svg.getAttribute('width');
  const heightAttr = svg.getAttribute('height');

  let width = parsePixelDimension(widthAttr);
  let height = parsePixelDimension(heightAttr);
  const viewBox = svg.getAttribute('viewBox');

  let isDimensionsDetected =
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0;

  if (!isDimensionsDetected && viewBox) {
    const rawParts = viewBox.trim().split(/[\s,]+/);
    if (
      rawParts.length === 4 &&
      rawParts.every(
        (p) =>
          p.length <= MAX_DIMENSION_TOKEN_LENGTH && STRICT_NUMBER_RE.test(p)
      )
    ) {
      const vbWidth = parseFloat(rawParts[2]);
      const vbHeight = parseFloat(rawParts[3]);
      if (
        Number.isFinite(vbWidth) &&
        Number.isFinite(vbHeight) &&
        vbWidth > 0 &&
        vbHeight > 0
      ) {
        width = vbWidth;
        height = vbHeight;
        isDimensionsDetected = true;
      }
    }
  }

  if (!isDimensionsDetected) {
    const inlineStyleDims = parseInlineStyleDimensions(
      svg.getAttribute('style')
    );
    if (
      Number.isFinite(inlineStyleDims.width) &&
      Number.isFinite(inlineStyleDims.height) &&
      inlineStyleDims.width > 0 &&
      inlineStyleDims.height > 0
    ) {
      width = inlineStyleDims.width;
      height = inlineStyleDims.height;
      isDimensionsDetected = true;
    }
  }

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    width = DEFAULT_FALLBACK_DIMENSIONS.width;
    height = DEFAULT_FALLBACK_DIMENSIONS.height;
    isDimensionsDetected = false;
  }

  return { width, height, isDimensionsDetected };
};

export type AspectRatio = 'square' | 'landscape' | 'portrait' | 'unknown';

/**
 * Calculates aspect ratio category ('square', 'landscape', 'portrait', or 'unknown').
 */
export function calculateAspectRatio(
  width: number,
  height: number,
  isDimensionsDetected: boolean = true
): AspectRatio {
  if (
    !isDimensionsDetected ||
    isNaN(width) ||
    isNaN(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return 'unknown';
  }
  if (width === height) return 'square';
  if (width > height) return 'landscape';
  return 'portrait';
}
