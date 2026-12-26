export const DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024;

/**
 * Returns `true` when `MCP_HOSTED` is enabled (`true` or `1`, case- and whitespace-insensitive).
 */
export function isMcpHostedEnv(
  rawValue: string | undefined = process.env.MCP_HOSTED
): boolean {
  const normalized = rawValue?.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

/**
 * Resolves the hosted inline media response byte cap from `MCP_HOSTED_MAX_RESPONSE_BYTES`.
 *
 * - `undefined` or blank string: defaults to `DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES` (50 MiB).
 * - `'0'`: disables the application-level cap (`null`).
 * - Positive integer string: enforces that exact byte limit.
 * - Any other value: throws at startup so misconfigured hosted servers fail fast.
 */
export function resolveHostedMaxResponseBytes(
  rawValue?: string
): number | null {
  if (rawValue === undefined) {
    return DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES;
  }

  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES;
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      'Invalid MCP_HOSTED_MAX_RESPONSE_BYTES: expected a non-negative integer byte count (or 0 to disable).'
    );
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(
      'Invalid MCP_HOSTED_MAX_RESPONSE_BYTES: expected a non-negative safe integer byte count (or 0 to disable).'
    );
  }

  return parsed === 0 ? null : parsed;
}
