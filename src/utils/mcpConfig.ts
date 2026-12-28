export const DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024;
export const DEFAULT_HOSTED_MAX_CONCURRENCY = 2;
export const DEFAULT_MCP_MAX_QUEUE_SIZE = 4;
export const DEFAULT_MCP_QUEUE_TIMEOUT_MS = 30_000;
/** Node.js `setTimeout` caps signed 32-bit delays at 2,147,483,647 ms (~24.8 days). */
export const MAX_MCP_QUEUE_TIMEOUT_MS = 2_147_483_647;

/**
 * Returns `true` when `MCP_HOSTED` is enabled (`true` or `1`, case- and whitespace-insensitive).
 */
export function isMcpHostedEnv(
  rawValue: string | undefined = process.env.MCP_HOSTED
): boolean {
  const normalized = rawValue?.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

function parseStrictIntegerEnv(
  envName: string,
  rawValue: string | undefined,
  options: { allowZero: boolean; max?: number; errorDetail: string }
): number | undefined {
  if (rawValue === undefined) {
    return undefined;
  }

  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return undefined;
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${envName}: ${options.errorDetail}`);
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Invalid ${envName}: ${options.errorDetail}`);
  }

  if (!options.allowZero && parsed === 0) {
    throw new Error(`Invalid ${envName}: ${options.errorDetail}`);
  }

  if (options.max !== undefined && parsed > options.max) {
    throw new Error(`Invalid ${envName}: ${options.errorDetail}`);
  }

  return parsed;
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
  const parsed = parseStrictIntegerEnv(
    'MCP_HOSTED_MAX_RESPONSE_BYTES',
    rawValue,
    {
      allowZero: true,
      errorDetail:
        'expected a non-negative safe integer byte count (or 0 to disable).',
    }
  );
  if (parsed === undefined) {
    return DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES;
  }
  return parsed === 0 ? null : parsed;
}

/**
 * Resolves the maximum concurrent `render_svg_to_video` executions from `MCP_MAX_CONCURRENCY`.
 *
 * - `undefined` or blank string: defaults to `DEFAULT_HOSTED_MAX_CONCURRENCY` (`2`) when
 *   `isHosted` is `true`, and `null` (unbounded) when `isHosted` is `false`.
 * - `'0'`: disables the concurrency cap (`null`).
 * - Positive safe integer: enforces that exact concurrency limit.
 * - Any other value: throws at startup so misconfigured servers fail fast.
 */
export function resolveMcpMaxConcurrency(
  rawValue: string | undefined,
  isHosted: boolean
): number | null {
  const parsed = parseStrictIntegerEnv('MCP_MAX_CONCURRENCY', rawValue, {
    allowZero: true,
    errorDetail: 'expected a non-negative safe integer (or 0 to disable).',
  });
  if (parsed === undefined) {
    return isHosted ? DEFAULT_HOSTED_MAX_CONCURRENCY : null;
  }
  return parsed === 0 ? null : parsed;
}

/**
 * Resolves the bounded FIFO queue size from `MCP_MAX_QUEUE_SIZE`.
 *
 * - `undefined` or blank string: defaults to `DEFAULT_MCP_MAX_QUEUE_SIZE` (`4`).
 * - `'0'`: disables queueing (excess requests fail fast as busy).
 * - Positive safe integer: queues up to that many waiting requests.
 */
export function resolveMcpMaxQueueSize(rawValue?: string): number {
  const parsed = parseStrictIntegerEnv('MCP_MAX_QUEUE_SIZE', rawValue, {
    allowZero: true,
    errorDetail: 'expected a non-negative safe integer.',
  });
  return parsed ?? DEFAULT_MCP_MAX_QUEUE_SIZE;
}

/**
 * Resolves the queue wait timeout in milliseconds from `MCP_QUEUE_TIMEOUT_MS`.
 *
 * - `undefined` or blank string: defaults to `DEFAULT_MCP_QUEUE_TIMEOUT_MS` (`30000`).
 * - Positive safe integer in `[1, MAX_MCP_QUEUE_TIMEOUT_MS]`: enforces that exact timeout.
 * - `'0'`, negative, non-numeric, or values `> 2_147_483_647`: throws at startup.
 */
export function resolveMcpQueueTimeoutMs(rawValue?: string): number {
  const parsed = parseStrictIntegerEnv('MCP_QUEUE_TIMEOUT_MS', rawValue, {
    allowZero: false,
    max: MAX_MCP_QUEUE_TIMEOUT_MS,
    errorDetail: `expected a positive safe integer in milliseconds (1-${MAX_MCP_QUEUE_TIMEOUT_MS}).`,
  });
  return parsed ?? DEFAULT_MCP_QUEUE_TIMEOUT_MS;
}
