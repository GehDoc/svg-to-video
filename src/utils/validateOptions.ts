import { formatRegistry } from '../formats/registry.js';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '#shared/dimensionUtils.js';

export const MAX_DIMENSION_PIXELS = MAX_CANVAS_DIMENSION; // Maximum supported resolution dimension (8K UHD)
export const MAX_OUTPUT_PIXELS = MAX_CANVAS_PIXELS;
export const MAX_SCALE_FACTOR = 4;
export const MAX_FPS = 240;
export const MAX_DURATION_SECONDS = 3600;
export const MAX_TOTAL_FRAMES = 216_000;

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SAFE_NAMED_COLOR_RE = /^[a-z]{3,24}$/i;
const SAFE_FUNC_COLOR_RE =
  /^(?:rgb|rgba|hsl|hsla)\(\s*[\d.%+\-\s,/degturnrad]+\s*\)$/i;

/**
 * Validates CLI/MCP background color strings to prevent CSS rule injection.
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
 * Validates CLI options
 */
export interface ValidateOptionsParams {
  duration?: number;
  scale: number;
  resolution: string;
  transparent: boolean;
  bgColor?: string;
  format?: string;
  bitrate?: string;
  crf?: number;
  quality?: number;
  loop?: number | boolean;
  noLoop?: boolean;
}

export function validateOptions(options: ValidateOptionsParams): void {
  if (
    options.duration !== undefined &&
    (!Number.isFinite(options.duration) ||
      options.duration <= 0 ||
      options.duration > MAX_DURATION_SECONDS)
  ) {
    throw new Error(
      `Duration must be a positive finite number <= ${MAX_DURATION_SECONDS} seconds.`
    );
  }

  if (
    !Number.isFinite(options.scale) ||
    options.scale <= 0 ||
    options.scale > MAX_SCALE_FACTOR
  ) {
    throw new Error(
      `Scale factor must be a positive finite number <= ${MAX_SCALE_FACTOR}.`
    );
  }

  if (options.loop !== undefined) {
    if (
      typeof options.loop === 'number' &&
      (!Number.isInteger(options.loop) ||
        options.loop < -1 ||
        options.loop > 65535)
    ) {
      throw new Error(
        'Loop count must be an integer between -1 and 65535 (0 for infinite loop, 1 or -1 for play once).'
      );
    }
  }

  if (
    options.crf !== undefined &&
    (isNaN(options.crf) || options.crf < 0 || options.crf > 63)
  ) {
    throw new Error('CRF value must be a number between 0 and 63.');
  }

  if (
    options.quality !== undefined &&
    (isNaN(options.quality) || options.quality < 1 || options.quality > 100)
  ) {
    throw new Error('Quality value must be a number between 1 and 100.');
  }

  if (
    options.bitrate !== undefined &&
    !/^\d+(\.\d+)?[kKmMgG]?$/.test(options.bitrate)
  ) {
    throw new Error(
      'Invalid bitrate format. Expected format like "2000k" or "5M".'
    );
  }

  const isPreset = ['original', '1080p', '720p'].includes(options.resolution);
  const resMatch = /^(\d+)x(\d+)$/i.exec(options.resolution);

  if (!isPreset) {
    if (!resMatch) {
      throw new Error(
        `Invalid resolution option "${options.resolution}". Expected 'original', '1080p', '720p', or a dimension string like '1080x1080'.`
      );
    }
    const resW = parseInt(resMatch[1], 10);
    const resH = parseInt(resMatch[2], 10);
    if (resW <= 0 || resH <= 0) {
      throw new Error('Custom resolution dimensions must be positive numbers.');
    }
    if (resW > MAX_DIMENSION_PIXELS || resH > MAX_DIMENSION_PIXELS) {
      throw new Error(
        `Custom resolution dimensions must not exceed ${MAX_DIMENSION_PIXELS} pixels.`
      );
    }
  }

  if (options.scale !== 1 && options.resolution !== 'original') {
    throw new Error('--scale can only be used with --resolution original.');
  }

  if (options.format && !formatRegistry.isSupported(options.format)) {
    const supported = formatRegistry.getSupportedFormatNames().join(', ');
    throw new Error(
      `Invalid format "${options.format}". Supported formats are: ${supported}.`
    );
  }

  if (options.bgColor !== undefined && !isValidCssColor(options.bgColor)) {
    throw new Error(
      `Invalid background color "${options.bgColor}". Expected a hex color, CSS color name, or rgb/hsl function.`
    );
  }

  const { generator, format: resolvedFormat } =
    formatRegistry.resolveFormatAndExtension(options.format);

  if (options.transparent) {
    if (!generator.supportsAlpha) {
      throw new Error(
        `Format "${resolvedFormat}" does not support transparency.`
      );
    }

    if (options.bgColor && !generator.needsColorKeying) {
      throw new Error(
        `--transparent and --bg-color cannot be used together for format "${resolvedFormat}".`
      );
    }
  }
}
