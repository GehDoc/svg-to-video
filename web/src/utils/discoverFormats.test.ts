import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { discoverFormats, getFormatById } from './discoverFormats';
import { resetWebpSupportCache } from './encoders/WebpEncoder';

// Mock Mediabunny
vi.mock('mediabunny', () => {
  class MockOutputFormat {
    getSupportedVideoCodecs() {
      return ['mock-codec'];
    }
    get fileExtension() {
      return '.mock';
    }
    get mimeType() {
      return 'video/mock';
    }
  }
  return {
    Mp4OutputFormat: class extends MockOutputFormat {
      get mimeType() {
        return 'video/mp4';
      }
    },
    WebMOutputFormat: class extends MockOutputFormat {
      get mimeType() {
        return 'video/webm';
      }
    },
    MkvOutputFormat: class extends MockOutputFormat {
      override getSupportedVideoCodecs() {
        return ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'];
      }
      get mimeType() {
        return 'video/x-matroska';
      }
    },
    MovOutputFormat: class extends MockOutputFormat {
      override getSupportedVideoCodecs() {
        return ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'];
      }
      get mimeType() {
        return 'video/quicktime';
      }
    },
    getFirstEncodableVideoCodec: vi.fn(
      async (codecs: string[]) => codecs.find((c) => c !== 'prores') ?? null
    ),
    Quality: class {
      constructor(public readonly level: unknown) {}
    },
    canEncodeVideo: vi.fn(async (codec: string) => codec !== 'prores'),
  };
});

describe('discoverFormats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetWebpSupportCache();
    class MockOffscreenCanvas {
      width = 1;
      height = 1;
      getContext() {
        return {};
      }
      async convertToBlob() {
        return new Blob([new Uint8Array(4)], { type: 'image/webp' });
      }
    }
    vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should discover all registered formats', async () => {
    const formats = await discoverFormats({
      width: 1280,
      height: 720,
      quality: 'high',
    });
    expect(formats.length).toBeGreaterThan(0);

    const ids = formats.map((f) => f.id);
    expect(ids).toContain('apng');
    expect(ids).toContain('gif');
    expect(ids).toContain('webp');
    expect(ids).toContain('mp4');
    expect(ids).toContain('webm');

    const apng = formats.find((f) => f.id === 'apng');
    expect(apng?.supportsAlpha).toBe(true);
    expect(apng?.mimeType).toBe('image/png');

    const webp = formats.find((f) => f.id === 'webp');
    expect(webp?.supportsAlpha).toBe(true);
    expect(webp?.supportsLoop).toBe(true);
    expect(webp?.mimeType).toBe('image/webp');

    const mov = formats.find((f) => f.id === 'mov');
    expect(mov?.supportsAlpha).toBe(false);
    expect(mov?.mimeType).toBe('video/quicktime');

    const mkv = formats.find((f) => f.id === 'mkv');
    expect(mkv?.supportsAlpha).toBe(true);
  });

  it('should return static metadata without ambiguous runtime alpha flag in getFormatById', () => {
    const mp4 = getFormatById('mp4');
    expect(mp4).toBeDefined();
    expect(mp4?.id).toBe('mp4');
    expect(mp4?.mimeType).toBe('video/mp4');
    expect('supportsAlpha' in mp4!).toBe(false);
  });

  it('should return undefined for unknown format', () => {
    const unknown = getFormatById('unknown');
    expect(unknown).toBeUndefined();
  });

  it('should discover formats with resolution, quality, and frameRate', async () => {
    const { canEncodeVideo } = await import('mediabunny');
    const formats = await discoverFormats({
      width: 1280,
      height: 720,
      quality: 'very-high',
      frameRate: 60,
    });
    expect(formats.length).toBeGreaterThan(0);
    formats.forEach((f) => {
      expect(f.isSupported).toBe(true);
    });
    expect(canEncodeVideo).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        width: 1280,
        height: 720,
        frameRate: 60,
      })
    );
  });
});
