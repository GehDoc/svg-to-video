import { assertCanvasDimensions } from '@shared/dimensionUtils';
import { formatRegistry } from './encoders/Registry';
import {
  formatAlphaUnsupportedError,
  resolveVideoQuality,
  type EncoderOptions,
  type VideoFormat,
  type VideoFormatProbeOptions,
} from './encoders/types';
import { Mp4Format } from './encoders/formats/Mp4Format';
import { WebmFormat } from './encoders/formats/WebmFormat';
import { MkvFormat } from './encoders/formats/MkvFormat';
import { MovFormat } from './encoders/formats/MovFormat';
import { ApngFormat } from './encoders/ApngEncoder';
import { GifFormat } from './encoders/GifEncoder';
import { WebpFormat } from './encoders/WebpEncoder';

export interface StaticFormatMetadata {
  id: string;
  label: string;
  extension: string;
  mimeType: string;
  supportsMetadata: boolean;
  supportsLoop: boolean;
  needsColorKeying: boolean;
}

export interface DiscoveredVideoFormat extends StaticFormatMetadata {
  supportsAlpha: boolean;
  isSupported: boolean;
}

/**
 * Register all available formats into the registry.
 * Pure and DOM-free so it can run on both the main thread and inside the encoding Worker.
 */
export const registerFormats = () => {
  if (
    typeof formatRegistry.getAllFormats !== 'function' ||
    typeof formatRegistry.register !== 'function'
  ) {
    return;
  }

  // Check if already registered to avoid duplicates
  if (formatRegistry.getAllFormats().length > 0) return;

  formatRegistry.register(new Mp4Format());
  formatRegistry.register(new WebmFormat());
  formatRegistry.register(new MkvFormat());
  formatRegistry.register(new MovFormat());
  formatRegistry.register(new WebpFormat());
  formatRegistry.register(new ApngFormat());
  formatRegistry.register(new GifFormat());
};

export const getFormatById = (id: string): StaticFormatMetadata | undefined => {
  registerFormats();
  const format = formatRegistry.getFormat(id);
  if (!format) return undefined;

  return {
    id: format.id,
    label: format.label,
    extension: format.extension,
    mimeType: format.mimeType,
    supportsMetadata: format.supportsMetadata,
    supportsLoop: format.supportsLoop,
    needsColorKeying: format.needsColorKeying,
  };
};

export const getMimeTypeById = (id: string): string => {
  const format = getFormatById(id);
  if (!format) throw new Error(`Format ID not found: ${id}`);
  return format.mimeType;
};

export const isImageMimeType = (mimeType: string): boolean => {
  return !!mimeType && mimeType.startsWith('image/');
};

/**
 * Normalizes encoder options, validates canvas dimensions, and checks format/alpha support.
 * Shared between MainThreadEncodingSession and encoding.worker.ts.
 */
export async function prepareFormatEncoder(options: EncoderOptions): Promise<{
  normalizedOptions: EncoderOptions;
  format: VideoFormat;
}> {
  const resolvedQuality = resolveVideoQuality(options.quality);
  const normalizedOptions: EncoderOptions = {
    ...options,
    quality: resolvedQuality,
  };

  assertCanvasDimensions(
    normalizedOptions.width,
    normalizedOptions.height,
    'Encoding canvas',
    {
      requireInteger: true,
    }
  );

  registerFormats();
  const format = formatRegistry.getFormat(normalizedOptions.format);
  if (!format) {
    throw new Error(`Format "${normalizedOptions.format}" is not supported.`);
  }
  if (
    normalizedOptions.isTransparent &&
    !(await format.isAlphaSupported({
      width: normalizedOptions.width,
      height: normalizedOptions.height,
      quality: resolvedQuality,
      frameRate: normalizedOptions.fps,
    }))
  ) {
    throw new Error(formatAlphaUnsupportedError(normalizedOptions.format));
  }

  return { normalizedOptions, format };
}

export const discoverFormats = async (
  probe: VideoFormatProbeOptions
): Promise<DiscoveredVideoFormat[]> => {
  registerFormats();
  const formats = formatRegistry.getAllFormats();
  const probeOptions: VideoFormatProbeOptions = {
    width: probe.width,
    height: probe.height,
    quality: resolveVideoQuality(probe.quality),
    ...(probe.frameRate !== undefined &&
    Number.isFinite(probe.frameRate) &&
    probe.frameRate > 0
      ? { frameRate: probe.frameRate }
      : {}),
  };

  return Promise.all(
    formats.map(async (f) => {
      const [isSupported, supportsAlpha] = await Promise.all([
        f.isSupported(probeOptions).catch(() => false),
        f.isAlphaSupported(probeOptions).catch(() => false),
      ]);
      return {
        id: f.id,
        label: f.label,
        extension: f.extension,
        mimeType: f.mimeType,
        supportsAlpha,
        supportsMetadata: f.supportsMetadata,
        supportsLoop: f.supportsLoop,
        needsColorKeying: f.needsColorKeying,
        isSupported,
      };
    })
  );
};
