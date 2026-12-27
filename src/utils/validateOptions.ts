import { formatRegistry } from '../formats/registry.js';
import { isMcpHostedEnv } from './mcpConfig.js';
import { isOpaqueHexColor, isValidHexColor } from '#shared/cssUtils.js';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
  MAX_DURATION_SECONDS as SHARED_MAX_DURATION_SECONDS,
  MAX_FPS as SHARED_MAX_FPS,
  MAX_TOTAL_FRAMES as SHARED_MAX_TOTAL_FRAMES,
} from '#shared/dimensionUtils.js';

export const MAX_DIMENSION_PIXELS = MAX_CANVAS_DIMENSION; // Maximum supported resolution dimension (8K UHD)
export const MAX_OUTPUT_PIXELS = MAX_CANVAS_PIXELS;
export const MAX_SCALE_FACTOR = 4;
export const MAX_FPS = SHARED_MAX_FPS;
export const MAX_DURATION_SECONDS = SHARED_MAX_DURATION_SECONDS;
export const MAX_TOTAL_FRAMES = SHARED_MAX_TOTAL_FRAMES;

/**
 * Validates CLI options
 */
export interface ValidateOptionsParams {
  fps?: number;
  duration?: number;
  hold?: number;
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
  allowScripts?: boolean;
}

export function validateTotalFrames(
  fps: number,
  duration: number,
  hold = 0
): { totalFrames: number; totalHoldFrames: number } {
  const totalFrames = Math.ceil(fps * duration);
  const totalHoldFrames = hold ? Math.ceil(fps * hold) : 0;
  if (totalFrames + totalHoldFrames > MAX_TOTAL_FRAMES) {
    throw new Error(
      `Total frame count (${totalFrames + totalHoldFrames}) exceeds maximum supported limit (${MAX_TOTAL_FRAMES}).`
    );
  }
  return { totalFrames, totalHoldFrames };
}

export function validateOptions(options: ValidateOptionsParams): void {
  if (
    options.fps !== undefined &&
    (!Number.isFinite(options.fps) || options.fps < 1 || options.fps > MAX_FPS)
  ) {
    throw new Error(`FPS must be a finite number between 1 and ${MAX_FPS}.`);
  }

  if (
    options.hold !== undefined &&
    (!Number.isFinite(options.hold) ||
      options.hold < 0 ||
      options.hold > MAX_DURATION_SECONDS)
  ) {
    throw new Error(
      `Hold duration must be a finite non-negative number <= ${MAX_DURATION_SECONDS} seconds.`
    );
  }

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

  if (options.bgColor !== undefined && !isValidHexColor(options.bgColor)) {
    throw new Error(
      `Invalid background color "${options.bgColor}". Expected a hex color (#RGB, #RGBA, #RRGGBB, or #RRGGBBAA).`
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

    if (
      options.bgColor &&
      generator.needsColorKeying &&
      !isOpaqueHexColor(options.bgColor)
    ) {
      throw new Error(
        `Translucent background color "${options.bgColor}" cannot be used with transparent format "${resolvedFormat}". Expected an opaque hex RGB color (e.g., #ffffff).`
      );
    }
  }

  if (
    options.allowScripts !== undefined &&
    typeof options.allowScripts !== 'boolean'
  ) {
    throw new Error('allowScripts must be a boolean.');
  }

  if (options.allowScripts && isMcpHostedEnv()) {
    throw new Error(
      '--allow-scripts is forbidden when MCP_HOSTED security sandboxing is enabled.'
    );
  }
}
