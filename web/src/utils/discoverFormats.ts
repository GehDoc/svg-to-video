import { formatRegistry } from './encoders/Registry';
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

export const discoverFormats = async (resolution?: {
  width: number;
  height: number;
}): Promise<DiscoveredVideoFormat[]> => {
  registerFormats();
  const formats = formatRegistry.getAllFormats();
  const res =
    resolution && resolution.width > 0 && resolution.height > 0
      ? resolution
      : { width: 1920, height: 1080 };

  return Promise.all(
    formats.map(async (f) => {
      const [isSupported, supportsAlpha] = await Promise.all([
        f.isSupported(res).catch(() => false),
        f.isAlphaSupported(res).catch(() => false),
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
