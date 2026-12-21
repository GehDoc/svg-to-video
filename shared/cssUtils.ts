const SAFE_HEX_COLOR_RE = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Parses a hex RGB/RGBA color (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`) into
 * `[r, g, b, a]` bytes (0-255). Returns `null` for non-hex strings.
 */
export function parseHexRgba(
  color: string
): readonly [number, number, number, number] | null {
  if (typeof color !== 'string') return null;
  const match = SAFE_HEX_COLOR_RE.exec(color.trim());
  if (!match) return null;
  const hex = match[1];
  if (hex.length === 3 || hex.length === 4) {
    return [
      parseInt(hex[0], 16) * 17,
      parseInt(hex[1], 16) * 17,
      parseInt(hex[2], 16) * 17,
      hex.length === 4 ? parseInt(hex[3], 16) * 17 : 255,
    ];
  }
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
    hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255,
  ];
}

/**
 * Validates hex RGB/RGBA color strings (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`).
 */
export function isValidHexColor(color: string): boolean {
  return parseHexRgba(color) !== null;
}

/**
 * Parses an opaque hex RGB/RGBA color (`#RGB`, `#RRGGBB`, or `#RGBA`/`#RRGGBBAA` with alpha=255)
 * into `[r, g, b]` bytes (0-255). Returns `null` for non-hex or translucent colors.
 */
export function parseOpaqueHexRgb(
  color: string
): readonly [number, number, number] | null {
  const rgba = parseHexRgba(color);
  if (!rgba || rgba[3] !== 255) return null;
  return [rgba[0], rgba[1], rgba[2]];
}

/**
 * Returns true only for fully opaque hex colors (alpha === 255).
 */
export function isOpaqueHexColor(color: string): boolean {
  return parseOpaqueHexRgb(color) !== null;
}

/**
 * Parses an SVG/CSS dimension token (e.g. "100", "100px") into a positive finite pixel number.
 * Returns NaN if the value is missing, non-positive, non-finite, or uses non-pixel units (e.g. "%", "em").
 * Kept self-contained so it can be serialized into the sandboxed renderer iframe via `.toString()`.
 */
export function parsePixelDimension(val: string | null | undefined): number {
  const maxDimensionTokenLength = 128;
  const strictPixelDimensionRe =
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(px)?$/i;
  if (!val) return NaN;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxDimensionTokenLength) return NaN;
  const match = strictPixelDimensionRe.exec(trimmed);
  if (!match) return NaN;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

/**
 * Extracts `@font-face` rules from untrusted CSS text and re-serializes only
 * safe, allowlisted descriptors. `src` candidates are limited to `local(...)`
 * and base64 font `data:` URIs (external `http(s):`, `file:`, `javascript:`,
 * and `data:image/svg+xml` URLs are dropped). Runs in linear time without
 * backtracking-prone regexes on the raw CSS.
 *
 * Kept 100% self-contained (no module-scope references) so it can be
 * serialized into the sandboxed renderer iframe via `.toString()`.
 */
export function extractSafeFontFaceRules(cssText: string): string {
  const maxInputLength = 32 * 1024 * 1024;
  const maxRules = 64;
  const maxOutputLength = 16 * 1024 * 1024;
  const allowedDescriptors = [
    'font-family',
    'src',
    'font-style',
    'font-weight',
    'font-stretch',
    'unicode-range',
    'font-display',
    'font-variation-settings',
    'font-feature-settings',
    'size-adjust',
    'ascent-override',
    'descent-override',
    'line-gap-override',
  ];
  const safeFontDataUriRe =
    /^data:(?:font\/(?:woff2?|ttf|otf|sfnt|collection)|application\/(?:font-woff2?|font-sfnt|vnd\.ms-fontobject|x-font-(?:ttf|otf|woff2?)));base64,[A-Za-z0-9+/= \t\r\n]+$/i;
  // Non-overlapping character classes prevent cubic ReDoS and forbid newlines/CSS syntax.
  const safeLocalQuotedDoubleRe = /^"[A-Za-z0-9 _.,+-]+"$/;
  const safeLocalQuotedSingleRe = /^'[A-Za-z0-9 _.,+-]+'$/;
  const safeLocalUnquotedRe = /^[A-Za-z0-9_.-]+(?: [A-Za-z0-9_.-]+)*$/;
  const safeFormatTokenRe =
    /^(?:"[A-Za-z0-9 ,_-]*"|'[A-Za-z0-9 ,_-]*'|[A-Za-z0-9,_-]+(?: [A-Za-z0-9,_-]+)*)$/;
  const safeValueRe = /^[A-Za-z0-9 \t,.%+"'#/()_-]*$/;

  if (typeof cssText !== 'string' || !cssText) return '';
  if (cssText.length > maxInputLength) return '';

  const isCssNewline = (ch: string): boolean =>
    ch === '\n' || ch === '\r' || ch === '\f';

  const startsWithAsciiInsensitive = (
    haystack: string,
    offset: number,
    needleLower: string
  ): boolean => {
    if (offset + needleLower.length > haystack.length) return false;
    for (let i = 0; i < needleLower.length; i++) {
      let code = haystack.charCodeAt(offset + i);
      if (code >= 65 && code <= 90) code += 32;
      if (code !== needleLower.charCodeAt(i)) return false;
    }
    return true;
  };

  // 1. Strip comments (CSS Syntax L3 string-aware: unescaped newlines terminate strings).
  const cssParts: string[] = [];
  {
    let segStart = 0;
    let quote = '';
    let i = 0;
    while (i < cssText.length) {
      const ch = cssText[i];
      if (quote) {
        if (ch === '\\' && i + 1 < cssText.length) {
          i += 2;
          continue;
        }
        if (ch === quote || isCssNewline(ch)) quote = '';
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === '/' && cssText[i + 1] === '*') {
        cssParts.push(cssText.slice(segStart, i), ' ');
        const end = cssText.indexOf('*/', i + 2);
        if (end === -1) {
          segStart = cssText.length;
          break;
        }
        i = end + 2;
        segStart = i;
        continue;
      }
      i++;
    }
    if (segStart < cssText.length) cssParts.push(cssText.slice(segStart));
  }
  const css = cssParts.join('');

  // Splits on a separator at paren depth 0 and outside CSS strings.
  const splitTopLevel = (text: string, sep: string): string[] => {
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
        if (ch === quote || isCssNewline(ch)) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === sep && depth === 0) {
        parts.push(text.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(text.slice(start));
    return parts;
  };

  // Linear-time parser for trailing `format(...)` / `tech(...)` clauses (zero ReDoS).
  const sanitizeFormatClauses = (rawRest: string): string | null => {
    const normalized: string[] = [];
    let i = 0;
    while (i < rawRest.length) {
      while (i < rawRest.length && /\s/.test(rawRest[i])) i++;
      if (i >= rawRest.length) break;
      let fnName: string;
      if (startsWithAsciiInsensitive(rawRest, i, 'format(')) {
        fnName = 'format';
        i += 7;
      } else if (startsWithAsciiInsensitive(rawRest, i, 'tech(')) {
        fnName = 'tech';
        i += 5;
      } else {
        return null;
      }
      const closeIdx = rawRest.indexOf(')', i);
      if (closeIdx === -1) return null;
      const inner = rawRest.slice(i, closeIdx).trim();
      if (!safeFormatTokenRe.test(inner)) return null;
      normalized.push(`${fnName}(${inner})`);
      i = closeIdx + 1;
    }
    return normalized.join(' ');
  };

  const sanitizeSrcCandidate = (raw: string): string | null => {
    const candidate = raw.trim();
    if (!candidate || /[<>]/.test(candidate)) return null;
    if (startsWithAsciiInsensitive(candidate, 0, 'local(')) {
      if (!candidate.endsWith(')')) return null;
      const inner = candidate.slice(6, -1).trim();
      if (!inner || /[\r\n\f\0]/.test(inner)) return null;
      if (
        safeLocalQuotedDoubleRe.test(inner) ||
        safeLocalQuotedSingleRe.test(inner) ||
        safeLocalUnquotedRe.test(inner)
      ) {
        return `local(${inner})`;
      }
      return null;
    }
    if (!startsWithAsciiInsensitive(candidate, 0, 'url(')) return null;
    let i = 4;
    while (i < candidate.length && /\s/.test(candidate[i])) i++;
    let url: string;
    const q = candidate[i];
    if (q === '"' || q === "'") {
      const end = candidate.indexOf(q, i + 1);
      if (end === -1) return null;
      url = candidate.slice(i + 1, end);
      i = end + 1;
      while (i < candidate.length && /\s/.test(candidate[i])) i++;
      if (candidate[i] !== ')') return null;
    } else {
      const end = candidate.indexOf(')', i);
      if (end === -1) return null;
      url = candidate.slice(i, end).trim();
      i = end;
    }
    if (!safeFontDataUriRe.test(url)) return null;
    const safeClauses = sanitizeFormatClauses(candidate.slice(i + 1));
    if (safeClauses === null) return null;
    const compactUrl = url.replace(/[ \t\r\n]+/g, '');
    return `url("${compactUrl}")${safeClauses ? ' ' + safeClauses : ''}`;
  };

  const sanitizeBody = (body: string): string | null => {
    const out: string[] = [];
    let hasFamily = false;
    let hasSrc = false;
    for (const decl of splitTopLevel(body, ';')) {
      const colon = decl.indexOf(':');
      if (colon === -1) continue;
      const name = decl.slice(0, colon).trim().toLowerCase();
      const value = decl
        .slice(colon + 1)
        .replace(/!important\s*$/i, '')
        .trim();
      if (!value || allowedDescriptors.indexOf(name) === -1) continue;
      if (name === 'src') {
        const safe: string[] = [];
        for (const c of splitTopLevel(value, ',')) {
          const s = sanitizeSrcCandidate(c);
          if (s) safe.push(s);
        }
        if (safe.length === 0) continue;
        out.push(`src: ${safe.join(', ')}`);
        hasSrc = true;
        continue;
      }
      if (
        /[\r\n\f\0]/.test(value) ||
        !safeValueRe.test(value) ||
        /url\(|expression|image-set/i.test(value)
      ) {
        continue;
      }
      out.push(`${name}: ${value}`);
      if (name === 'font-family') hasFamily = true;
    }
    if (!hasFamily || !hasSrc) return null;
    return `@font-face { ${out.join('; ')}; }`;
  };

  // 2. Locate every `@font-face { ... }` block (including inside @media)
  // without allocating a lowercased copy (avoids UTF-16 offset drift and 2x RAM).
  const rules: string[] = [];
  let totalLength = 0;
  let quote = '';
  let i = 0;
  while (i < css.length && rules.length < maxRules) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote || isCssNewline(ch)) quote = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '@' && startsWithAsciiInsensitive(css, i, '@font-face')) {
      let j = i + 10;
      while (j < css.length && /\s/.test(css[j])) j++;
      if (css[j] !== '{') {
        i++;
        continue;
      }
      // Find the matching closing brace (CSS Syntax L3 string-aware).
      let depth = 0;
      let bodyQuote = '';
      let k = j;
      for (; k < css.length; k++) {
        const c = css[k];
        if (bodyQuote) {
          if (c === '\\') {
            k++;
            continue;
          }
          if (c === bodyQuote || isCssNewline(c)) bodyQuote = '';
          continue;
        }
        if (c === '"' || c === "'") bodyQuote = c;
        else if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) break;
        }
      }
      if (k >= css.length) break;
      const sanitized = sanitizeBody(css.slice(j + 1, k));
      if (sanitized) {
        if (totalLength + sanitized.length > maxOutputLength) break;
        totalLength += sanitized.length + 1;
        rules.push(sanitized);
      }
      i = k + 1;
      continue;
    }
    i++;
  }

  return rules.join('\n').replace(/[<>]/g, '');
}

/**
 * Resolves fallback viewBox dimensions when an SVG lacks a viewBox attribute,
 * preferring paired positive pixel attributes, then paired inline CSS pixel styles,
 * and otherwise falling back cleanly to the target canvas dimensions.
 * Accepts `parsePx` explicitly so `.toString()` remains self-contained inside the iframe.
 */
export function resolveFallbackViewBoxDimensions(
  attrWidth: string | null | undefined,
  attrHeight: string | null | undefined,
  styleWidth: string | null | undefined,
  styleHeight: string | null | undefined,
  fallbackWidth: number,
  fallbackHeight: number,
  parsePx: (val: string | null | undefined) => number
): { width: number; height: number } {
  const parsedAttrW = parsePx(attrWidth);
  const parsedAttrH = parsePx(attrHeight);
  if (
    Number.isFinite(parsedAttrW) &&
    parsedAttrW > 0 &&
    Number.isFinite(parsedAttrH) &&
    parsedAttrH > 0
  ) {
    return { width: parsedAttrW, height: parsedAttrH };
  }

  const parsedStyleW = parsePx(styleWidth);
  const parsedStyleH = parsePx(styleHeight);
  if (
    Number.isFinite(parsedStyleW) &&
    parsedStyleW > 0 &&
    Number.isFinite(parsedStyleH) &&
    parsedStyleH > 0
  ) {
    return { width: parsedStyleW, height: parsedStyleH };
  }

  return { width: fallbackWidth, height: fallbackHeight };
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

export const MAX_CSS_BLOCK_DEPTH = 32;
export const MAX_VAR_DEPTH = 8;
export const MAX_VAR_EXPANSIONS = 64;
export const MAX_RESOLVED_VALUE_LENGTH = 8192;

/**
 * Strips CSS comments in linear time while respecting CSS Syntax L3 string
 * literals (terminated by matching quote or unescaped newline).
 */
export function stripCssCommentsLinear(css: string): string {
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

/**
 * Splits CSS text on a single-character separator only at parenthesis depth 0
 * and outside quoted strings (e.g. preserves semicolons inside `url("data:...;...")`).
 */
export function splitCssTopLevel(text: string, sep: string): string[] {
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
      if (ch === quote || ch === '\n' || ch === '\r' || ch === '\f') {
        quote = '';
      }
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
export function parseCssDeclarationBlocks(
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
            if (c === innerQuote || c === '\n' || c === '\r' || c === '\f') {
              innerQuote = '';
            }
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

export function isRootCssSelector(selector: string): boolean {
  const normalized = selector.trim().toLowerCase();
  return normalized
    .split(',')
    .some((s) => [':root', 'svg', 'html', 'body', '*'].includes(s.trim()));
}

/**
 * Parses a declaration block string into ordered `[name, rawValue]` pairs,
 * splitting only at top-level `;` and on the first `:`.
 */
export function parseCssDeclarations(block: string): Array<[string, string]> {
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
      if (ch === quote || ch === '\n' || ch === '\r' || ch === '\f') {
        quote = '';
      }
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
export function resolveCssVars(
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
 * Parses `width` and `height` pixel values from an inline `style` attribute.
 */
export function parseInlineStyleDimensions(styleAttr: string | null): {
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
