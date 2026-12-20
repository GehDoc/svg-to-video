import { parsePixelDimension } from './cssUtils.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from './dimensionUtils.js';

export { parsePixelDimension };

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
 * Extracts all non-negative time values (seconds or milliseconds) from a CSS
 * property value string. Handles leading-dot decimals (e.g. `.5s`), skips
 * negative times so negative delays never inflate durations, and ignores
 * adjacent identifier characters (e.g. `2step`, `foo2s`).
 */
export function extractTimes(str: string): number[] {
  const matches = str.matchAll(
    /(?<![a-z0-9_.-])(-?(?:\d+(?:\.\d*)?|\.\d+))(s|ms)(?![a-z0-9_-])/gi
  );
  const result: number[] = [];
  for (const m of matches) {
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val) || val < 0) continue;
    const unit = m[2].toLowerCase();
    result.push(unit === 'ms' ? val / 1000 : val);
  }
  return result;
}

const SKIPPED_CSS_AT_RULES = new Set([
  '@keyframes',
  '@-webkit-keyframes',
  '@-moz-keyframes',
  '@font-face',
  '@page',
  '@property',
  '@counter-style',
  '@font-palette-values',
]);

const MAX_CSS_BLOCK_DEPTH = 32;
const MAX_VAR_DEPTH = 8;
const MAX_VAR_EXPANSIONS = 64;
const MAX_RESOLVED_VALUE_LENGTH = 8192;

/**
 * Splits CSS text on a single-character separator only at parenthesis depth 0
 * and outside quoted strings (e.g. preserves semicolons inside `url("data:...;...")`).
 */
function splitCssTopLevel(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/**
 * Parses a stylesheet into individual declaration-block strings in O(N) time.
 * Skips `@keyframes` / `@font-face` / `@page` / `@property` bodies while
 * recursing into grouping at-rules (`@media`, `@supports`, `@layer`,
 * `@container`, `@scope`) and CSS-nested rule blocks.
 */
function parseCssDeclarationBlocks(
  cssText: string
): Array<{ selector: string; block: string }> {
  const css = stripCssCommentsLinear(cssText);
  const blocks: Array<{ selector: string; block: string }> = [];

  const scan = (
    start: number,
    end: number,
    depth: number,
    selector: string
  ): void => {
    if (depth > MAX_CSS_BLOCK_DEPTH) return;
    let i = start;
    let ownDecls = '';
    let segmentStart = start;
    let quote = '';

    while (i < end) {
      const ch = css[i];
      if (quote) {
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === quote) quote = '';
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === ';') {
        ownDecls += css.slice(segmentStart, i + 1);
        segmentStart = i + 1;
        i++;
        continue;
      }
      if (ch === '{') {
        const prelude = css.slice(segmentStart, i).trim();
        let braceDepth = 1;
        let k = i + 1;
        let innerQuote = '';
        while (k < end && braceDepth > 0) {
          const c = css[k];
          if (innerQuote) {
            if (c === '\\') {
              k += 2;
              continue;
            }
            if (c === innerQuote) innerQuote = '';
            k++;
            continue;
          }
          if (c === '"' || c === "'") {
            innerQuote = c;
          } else if (c === '{') {
            braceDepth++;
          } else if (c === '}') {
            braceDepth--;
          }
          k++;
        }
        const blockEnd = braceDepth === 0 ? k - 1 : end;
        const atRuleMatch = /^(@[a-z-]+)/i.exec(prelude);
        const atRuleName = atRuleMatch ? atRuleMatch[1].toLowerCase() : null;
        if (!atRuleName || !SKIPPED_CSS_AT_RULES.has(atRuleName)) {
          scan(i + 1, blockEnd, depth + 1, prelude);
        }
        i = k;
        segmentStart = i;
        continue;
      }
      i++;
    }

    ownDecls += css.slice(segmentStart, end);
    const trimmed = ownDecls.trim();
    if (trimmed && trimmed.includes(':')) {
      blocks.push({ selector, block: trimmed });
    }
  };

  scan(0, css.length, 0, '');
  return blocks;
}

function isRootCssSelector(selector: string): boolean {
  const normalized = selector.trim().toLowerCase();
  return normalized
    .split(',')
    .some((s) => [':root', 'svg', 'html', 'body', '*'].includes(s.trim()));
}

/**
 * Parses a declaration block string into ordered `[name, rawValue]` pairs,
 * splitting only at top-level `;` and on the first `:`.
 */
function parseCssDeclarations(block: string): Array<[string, string]> {
  const declarations: Array<[string, string]> = [];
  for (const part of splitCssTopLevel(block, ';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const rawName = trimmed.slice(0, colonIdx).trim();
    const name = rawName.startsWith('--') ? rawName : rawName.toLowerCase();
    const val = trimmed
      .slice(colonIdx + 1)
      .replace(/\s*!important\s*$/i, '')
      .trim();
    if (name && val) {
      declarations.push([name, val]);
    }
  }
  return declarations;
}

function findMatchingParen(text: string, openIdx: number): number {
  let depth = 1;
  let quote = '';
  for (let i = openIdx + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Resolves CSS `var(--name[, fallback])` expressions with strict recursion,
 * cycle, total expansion, and output length caps to prevent Billion-Laughs DoS.
 * Returns `null` if any anti-amplification cap is exceeded.
 */
function resolveCssVars(
  input: string,
  localVars: Map<string, string>,
  globalVars: Map<string, string>
): string | null {
  if (!input.includes('var(') && !input.includes('VAR(')) {
    return input.length <= MAX_RESOLVED_VALUE_LENGTH ? input : null;
  }

  let expansions = 0;

  const resolve = (
    value: string,
    depth: number,
    active: Set<string>
  ): string | null => {
    if (depth > MAX_VAR_DEPTH) return null;
    if (value.length > MAX_RESOLVED_VALUE_LENGTH) return null;
    let out = '';
    const lower = value.toLowerCase();
    let i = 0;

    while (i < value.length) {
      const idx = lower.indexOf('var(', i);
      if (idx === -1) {
        out += value.slice(i);
        if (out.length > MAX_RESOLVED_VALUE_LENGTH) return null;
        break;
      }
      out += value.slice(i, idx);
      if (out.length > MAX_RESOLVED_VALUE_LENGTH) return null;

      // Avoid matching `myvar(` identifiers
      if (idx > 0 && /[a-z0-9_-]/i.test(value[idx - 1])) {
        out += value.slice(idx, idx + 4);
        i = idx + 4;
        continue;
      }

      const closeIdx = findMatchingParen(value, idx + 3);
      if (closeIdx === -1) {
        return null;
      }

      expansions++;
      if (expansions > MAX_VAR_EXPANSIONS) {
        return null;
      }

      const inner = value.slice(idx + 4, closeIdx);
      const commaIdx = inner.indexOf(',');
      const varName = (
        commaIdx === -1 ? inner : inner.slice(0, commaIdx)
      ).trim();
      const fallback =
        commaIdx === -1 ? null : inner.slice(commaIdx + 1).trim();

      const hasBinding =
        varName.startsWith('--') &&
        (localVars.has(varName) || globalVars.has(varName));

      if (hasBinding && !active.has(varName)) {
        const rawBinding = localVars.has(varName)
          ? localVars.get(varName)!
          : globalVars.get(varName)!;
        active.add(varName);
        const resolved = resolve(rawBinding, depth + 1, active);
        active.delete(varName);
        if (resolved === null) return null;
        out += resolved;
      } else if (fallback !== null) {
        const resolvedFallback = resolve(fallback, depth + 1, active);
        if (resolvedFallback === null) return null;
        out += resolvedFallback;
      } else {
        return null;
      }

      if (out.length > MAX_RESOLVED_VALUE_LENGTH) return null;
      i = closeIdx + 1;
    }

    return out;
  };

  return resolve(input, 0, new Set());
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

function stripCssCommentsLinear(css: string): string {
  const parts: string[] = [];
  let segStart = 0;
  let quote = '';
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\' && i + 1 < css.length) {
        i += 2;
        continue;
      }
      if (ch === quote || ch === '\n' || ch === '\r' || ch === '\f') {
        quote = '';
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      parts.push(css.slice(segStart, i));
      const end = css.indexOf('*/', i + 2);
      if (end === -1) {
        segStart = css.length;
        break;
      }
      i = end + 2;
      segStart = i;
      continue;
    }
    i++;
  }
  if (segStart < css.length) parts.push(css.slice(segStart));
  return parts.join('');
}

function parseInlineStyleDimensions(styleAttr: string | null): {
  width: number;
  height: number;
} {
  if (!styleAttr) return { width: NaN, height: NaN };
  const cleaned = stripCssCommentsLinear(styleAttr);
  let width = NaN;
  let height = NaN;

  for (const decl of cleaned.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    if (prop !== 'width' && prop !== 'height') continue;
    const rawVal = decl
      .slice(colonIdx + 1)
      .replace(/\s*!important\s*$/i, '')
      .trim();
    const parsed = parsePixelDimension(rawVal);
    if (!isNaN(parsed)) {
      if (prop === 'width') width = parsed;
      else height = parsed;
    }
  }

  return { width, height };
}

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
