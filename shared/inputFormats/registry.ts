import type {
  InputCapability,
  InputDetectionMeta,
  InputFormatProvider,
} from './types.js';
import { SvgInputProvider } from './providers/SvgInputProvider.js';
import { LottieInputProvider } from './providers/LottieInputProvider.js';
import { DotLottieInputProvider } from './providers/DotLottieInputProvider.js';
import { TgsInputProvider } from './providers/TgsInputProvider.js';

function normalizeExtension(ext: string): string {
  const cleaned = ext.toLowerCase().trim();
  if (!cleaned) return '';
  return cleaned.startsWith('.') ? cleaned : `.${cleaned}`;
}

function extractExtension(fileName?: string): string {
  if (!fileName) return '';
  const trimmed = fileName.trim();
  const baseName = trimmed.split(/[\\/]/).pop() || '';
  const dotIndex = baseName.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === baseName.length - 1) {
    return '';
  }
  return baseName.slice(dotIndex).toLowerCase();
}

function normalizeMimeType(mimeType?: string): string {
  if (!mimeType) return '';
  return mimeType.toLowerCase().split(';')[0].trim();
}

export class InputFormatRegistry {
  private readonly providers = new Map<string, InputFormatProvider>();

  /**
   * Registers an input format provider, overwriting any existing entry with the same ID.
   */
  register(provider: InputFormatProvider): this {
    const id = provider.capability.id.toLowerCase().trim();
    if (!id) {
      throw new Error('InputFormatProvider capability.id must not be empty.');
    }
    this.providers.set(id, provider);
    return this;
  }

  get(id: string): InputFormatProvider | undefined {
    const key = id.toLowerCase().trim();
    if (!key) return undefined;
    return this.providers.get(key);
  }

  getByExtension(ext: string): InputFormatProvider | undefined {
    const normalized = normalizeExtension(ext);
    if (!normalized) return undefined;
    for (const provider of this.providers.values()) {
      if (
        provider.capability.extensions.some(
          (candidate) => normalizeExtension(candidate) === normalized
        )
      ) {
        return provider;
      }
    }
    return undefined;
  }

  getByMimeType(mimeType: string): InputFormatProvider | undefined {
    const normalized = normalizeMimeType(mimeType);
    if (!normalized) return undefined;
    for (const provider of this.providers.values()) {
      if (
        provider.capability.mimeTypes.some(
          (candidate) => normalizeMimeType(candidate) === normalized
        )
      ) {
        return provider;
      }
    }
    return undefined;
  }

  getAll(): InputFormatProvider[] {
    return Array.from(this.providers.values());
  }

  getAllCapabilities(): InputCapability[] {
    return this.getAll().map((provider) => provider.capability);
  }

  getSupportedExtensions(): string[] {
    const extensions = new Set<string>();
    for (const provider of this.providers.values()) {
      for (const ext of provider.capability.extensions) {
        const normalized = normalizeExtension(ext);
        if (normalized) extensions.add(normalized);
      }
    }
    return Array.from(extensions);
  }

  /**
   * Resolves the best matching provider using extension, MIME type, and optional content sniffing.
   * When contentSample is provided, extension/MIME candidates must also satisfy canHandle(meta)
   * to prevent false positives on shared container extensions (e.g. .json).
   */
  detect(meta: InputDetectionMeta): InputFormatProvider | undefined {
    const candidates: InputFormatProvider[] = [];
    const seen = new Set<string>();

    const pushCandidate = (provider: InputFormatProvider | undefined) => {
      if (!provider) return;
      const id = provider.capability.id.toLowerCase().trim();
      if (!seen.has(id)) {
        seen.add(id);
        candidates.push(provider);
      }
    };

    const ext = extractExtension(meta.fileName);
    if (ext) {
      for (const provider of this.providers.values()) {
        if (
          provider.capability.extensions.some(
            (candidate) => normalizeExtension(candidate) === ext
          )
        ) {
          pushCandidate(provider);
        }
      }
    }

    const mime = normalizeMimeType(meta.mimeType);
    if (mime) {
      for (const provider of this.providers.values()) {
        if (
          provider.capability.mimeTypes.some(
            (candidate) => normalizeMimeType(candidate) === mime
          )
        ) {
          pushCandidate(provider);
        }
      }
    }

    if (meta.contentSample !== undefined) {
      for (const candidate of candidates) {
        if (candidate.canHandle(meta)) {
          return candidate;
        }
      }
      for (const provider of this.providers.values()) {
        if (
          !seen.has(provider.capability.id.toLowerCase().trim()) &&
          provider.canHandle(meta)
        ) {
          return provider;
        }
      }
      return undefined;
    }

    return candidates[0];
  }
}

export function createDefaultInputFormatRegistry(): InputFormatRegistry {
  return new InputFormatRegistry()
    .register(new SvgInputProvider())
    .register(new LottieInputProvider())
    .register(new DotLottieInputProvider())
    .register(new TgsInputProvider());
}

export const inputFormatRegistry = createDefaultInputFormatRegistry();
