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
