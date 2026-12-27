export const DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024;

export const MCP_CHILD_ENV_ALLOWLIST = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'NODE_ENV',
  'CI',
  'VITEST',
  'PLAYWRIGHT_TEST',
  'DO_NOT_TRACK',
  'PUPPETEER_EXECUTABLE_PATH',
  'PUPPETEER_ARGS',
  'PUPPETEER_CACHE_DIR',
  'PUPPETEER_SKIP_CHROMIUM_DOWNLOAD',
  'PUPPETEER_BROWSER',
  'PUPPETEER_TMP_DIR',
  'CHROME_CONFIG_HOME',
  'FFMPEG_PATH',
  'FFMPEG_EXECUTABLE_PATH',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XAUTHORITY',
  'DBUS_SESSION_BUS_ADDRESS',
  'XDG_CONFIG_HOME',
  'XDG_CONFIG_DIRS',
  'XDG_CACHE_HOME',
  'XDG_DATA_HOME',
  'XDG_DATA_DIRS',
  'XDG_RUNTIME_DIR',
  'FONTCONFIG_PATH',
  'FONTCONFIG_FILE',
  'container',
  'KUBERNETES_SERVICE_HOST',
  'SystemRoot',
  'SystemDrive',
  'COMSPEC',
  'WINDIR',
  'USERPROFILE',
  'LOCALAPPDATA',
  'APPDATA',
  'HOMEDRIVE',
  'HOMEPATH',
  'PATHEXT',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'CommonProgramFiles',
  'CommonProgramFiles(x86)',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
] as const;

const MCP_CHILD_ENV_ALLOWLIST_EXACT = new Set<string>(MCP_CHILD_ENV_ALLOWLIST);
const MCP_CHILD_ENV_ALLOWLIST_LOWER = new Set<string>(
  MCP_CHILD_ENV_ALLOWLIST.map((key) => key.toLowerCase())
);

/**
 * Builds a minimal allowlisted environment for MCP-spawned CLI subprocesses,
 * stripping host secrets (`GITHUB_TOKEN`, API keys, cloud credentials, `NODE_OPTIONS`,
 * dynamic linker hooks) while preserving required Node/Chromium/FFmpeg runtime variables.
 */
export function buildMcpChildEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  isHosted = false,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = {};
  const isWindows = platform === 'win32';
  const seenLower = new Set<string>();

  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;

    if (isWindows) {
      const lower = key.toLowerCase();
      if (!MCP_CHILD_ENV_ALLOWLIST_LOWER.has(lower) || seenLower.has(lower)) {
        continue;
      }
      seenLower.add(lower);
      childEnv[key] = value;
    } else if (MCP_CHILD_ENV_ALLOWLIST_EXACT.has(key)) {
      childEnv[key] = value;
    }
  }

  childEnv.SVG_TO_VIDEO_INTERFACE = 'mcp';
  if (isHosted) {
    childEnv.MCP_HOSTED = 'true';
  } else {
    delete childEnv.MCP_HOSTED;
  }

  return childEnv;
}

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
