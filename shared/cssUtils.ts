const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SAFE_NAMED_COLOR_RE = /^[a-z]{3,24}$/i;
const SAFE_FUNC_COLOR_RE =
  /^(?:rgb|rgba|hsl|hsla)\(\s*[\d.%+\-\s,/degturnrad]+\s*\)$/i;

/**
 * Validates CSS background color strings across CLI, MCP, and Web Studio helpers
 * to prevent CSS rule or style-attribute injection.
 */
export function isValidCssColor(color: string): boolean {
  const trimmed = color.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (/[;{}<>\\/@]|url\(|var\(/i.test(trimmed)) return false;
  return (
    SAFE_HEX_COLOR_RE.test(trimmed) ||
    SAFE_NAMED_COLOR_RE.test(trimmed) ||
    SAFE_FUNC_COLOR_RE.test(trimmed)
  );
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
