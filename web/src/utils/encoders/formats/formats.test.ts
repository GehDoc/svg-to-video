import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Mp4Format } from './Mp4Format';
import { WebmFormat } from './WebmFormat';
import { MkvFormat } from './MkvFormat';
import { MovFormat } from './MovFormat';
import {
  MediaBunnyEngine,
  canEncodeWithMediaBunny,
} from '../engines/MediaBunnyEngine';

vi.mock('../engines/MediaBunnyEngine', () => ({
  MediaBunnyEngine: vi.fn(),
  canEncodeWithMediaBunny: vi.fn(),
}));

describe('VideoFormat classes', () => {
  const resolution = { width: 1280, height: 720 };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(canEncodeWithMediaBunny).mockResolvedValue(true);
  });

  it('Mp4Format delegates support to mp4 engine config and keeps alpha disabled', async () => {
    const mp4 = new Mp4Format();
    expect(mp4.id).toBe('mp4');
    expect(mp4.supportsAlpha).toBe(false);

    await expect(mp4.isSupported(resolution)).resolves.toBe(true);
    expect(canEncodeWithMediaBunny).toHaveBeenCalledWith(
      { container: 'mp4', alphaCodecs: [] },
      resolution,
      false
    );

    vi.clearAllMocks();
    await expect(mp4.isAlphaSupported(resolution)).resolves.toBe(false);
    expect(canEncodeWithMediaBunny).not.toHaveBeenCalled();

    mp4.createEncoder();
    expect(MediaBunnyEngine).toHaveBeenCalledWith({
      container: 'mp4',
      alphaCodecs: [],
    });
  });

  it('WebmFormat probes opaque and alpha support via webm engine config', async () => {
    const webm = new WebmFormat();
    expect(webm.id).toBe('webm');

    await expect(webm.isSupported(resolution)).resolves.toBe(true);
    expect(canEncodeWithMediaBunny).toHaveBeenCalledWith(
      { container: 'webm' },
      resolution,
      false
    );

    await expect(webm.isAlphaSupported(resolution)).resolves.toBe(true);
    expect(canEncodeWithMediaBunny).toHaveBeenLastCalledWith(
      { container: 'webm' },
      resolution,
      true
    );

    webm.createEncoder();
    expect(MediaBunnyEngine).toHaveBeenCalledWith({ container: 'webm' });
  });

  it('MkvFormat constrains alpha codecs to vp9, av1, vp8', async () => {
    const mkv = new MkvFormat();
    expect(mkv.id).toBe('mkv');

    await expect(mkv.isAlphaSupported(resolution)).resolves.toBe(true);
    expect(canEncodeWithMediaBunny).toHaveBeenCalledWith(
      { container: 'mkv', alphaCodecs: ['vp9', 'av1', 'vp8'] },
      resolution,
      true
    );

    mkv.createEncoder();
    expect(MediaBunnyEngine).toHaveBeenCalledWith({
      container: 'mkv',
      alphaCodecs: ['vp9', 'av1', 'vp8'],
    });
  });

  it('MovFormat constrains alpha codecs to prores and reflects engine probe result', async () => {
    const mov = new MovFormat();
    expect(mov.id).toBe('mov');
    expect(mov.supportsAlpha).toBe(true);

    vi.mocked(canEncodeWithMediaBunny).mockResolvedValueOnce(false);
    await expect(mov.isAlphaSupported(resolution)).resolves.toBe(false);
    expect(canEncodeWithMediaBunny).toHaveBeenCalledWith(
      { container: 'mov', alphaCodecs: ['prores'] },
      resolution,
      true
    );

    mov.createEncoder();
    expect(MediaBunnyEngine).toHaveBeenCalledWith({
      container: 'mov',
      alphaCodecs: ['prores'],
    });
  });
});
