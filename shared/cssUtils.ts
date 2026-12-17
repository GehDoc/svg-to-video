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
