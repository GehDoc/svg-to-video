// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useStudioState,
  replaceFileExtension,
  selectSupportedFallbackFormat,
} from './useStudioState';
import { SAMPLES } from '../utils/samples';
import {
  makeDiscoveredFormat,
  makeSafariDiscoveredFormats,
} from '../test/fixtures';

describe('useStudioState', () => {
  it('synchronizes preset to default fallback preset when dimensions are undetected and restores original when transitioning back to detected dimensions', () => {
    const { result } = renderHook(() => useStudioState());

    expect(result.current.state.config.preset).toBe('original');

    // 1. Load SVG without detectable dimensions -> preset switches to '720p'
    act(() => {
      result.current.loadSource(
        { formatId: 'svg', data: '<svg><rect/></svg>', fileName: 'nodim.svg' },
        'nodim.webm',
        { width: 1280, height: 720, isDimensionsDetected: false }
      );
    });
    expect(result.current.state.config.preset).toBe('720p');

    // 2. Load SVG with detected dimensions -> preset restores to 'original'
    act(() => {
      result.current.loadSource(
        {
          formatId: 'svg',
          data: '<svg width="400" height="300"><rect/></svg>',
          fileName: 'dim.svg',
        },
        'dim.webm',
        { width: 400, height: 300, isDimensionsDetected: true }
      );
    });
    expect(result.current.state.config.preset).toBe('original');

    // 3. User explicitly selects '1080p', then loads another detected file -> '1080p' persists
    act(() => {
      result.current.updateConfig({ preset: '1080p' });
      result.current.loadSource(
        {
          formatId: 'svg',
          data: '<svg width="800" height="600"><rect/></svg>',
          fileName: 'dim2.svg',
        },
        'dim2.webm',
        { width: 800, height: 600, isDimensionsDetected: true }
      );
    });
    expect(result.current.state.config.preset).toBe('1080p');
  });

  it('defaults preset to 720p on LOAD_SAMPLE if dimensions were not detected', () => {
    const { result } = renderHook(() => useStudioState());
    const sample = SAMPLES[0];

    act(() => {
      result.current.loadSample(sample, {
        width: 1280,
        height: 720,
        isDimensionsDetected: false,
      });
    });

    expect(result.current.state.config.preset).toBe('720p');
  });

  it('defaults quality to high, normalizes invalid or undefined patches, and resets atomically', () => {
    const { result } = renderHook(() => useStudioState());

    expect(result.current.state.config.quality).toBe('high');

    act(() => {
      result.current.updateConfig({ quality: 'low' });
    });
    expect(result.current.state.config.quality).toBe('low');

    act(() => {
      result.current.updateConfig({
        quality: undefined as unknown as 'high',
      });
    });
    expect(result.current.state.config.quality).toBe('high');

    act(() => {
      result.current.updateConfig({
        quality: 'very-high',
      });
    });
    expect(result.current.state.config.quality).toBe('very-high');

    act(() => {
      result.current.updateConfig({
        quality: 'bogus' as unknown as 'high',
      });
    });
    expect(result.current.state.config.quality).toBe('high');

    act(() => {
      result.current.updateConfig({ quality: 'medium' });
      result.current.resetStudio();
    });
    expect(result.current.state.config.quality).toBe('high');
  });

  it('replaces file extensions cleanly across dotless, trailing-dot, and empty names', () => {
    expect(replaceFileExtension('animation.webm', '.mp4')).toBe(
      'animation.mp4'
    );
    expect(replaceFileExtension('My.Hero.SVG', 'png')).toBe('My.Hero.png');
    expect(replaceFileExtension('clip', '.mp4')).toBe('clip.mp4');
    expect(replaceFileExtension('clip.', '.mp4')).toBe('clip.mp4');
    expect(replaceFileExtension('', '.mp4')).toBe('animation.mp4');
    expect(replaceFileExtension('   ', '.mp4')).toBe('animation.mp4');
    expect(replaceFileExtension('.hidden', '.mp4')).toBe('.hidden.mp4');
  });

  it('falls back from unsupported webm to mp4 on Safari mount and preserves reconciled default across reset', () => {
    const { result } = renderHook(() => useStudioState());
    const safariFormats = makeSafariDiscoveredFormats();

    expect(result.current.state.config.format).toBe('webm');
    expect(result.current.state.source.fileName).toBe('animation.webm');

    act(() => {
      result.current.syncDiscoveredFormats(safariFormats);
    });

    expect(result.current.state.config.format).toBe('mp4');
    expect(result.current.state.source.fileName).toBe('animation.mp4');
    expect(result.current.state.config.isTransparent).toBe(false);

    // Selecting another format then resetting keeps discoveredFormats and settles on mp4 immediately
    act(() => {
      result.current.updateConfig({ format: 'gif', isTransparent: true });
      result.current.resetStudio();
    });

    expect(result.current.state.discoveredFormats).toEqual(safariFormats);
    expect(result.current.state.config.format).toBe('mp4');
    expect(result.current.state.source.fileName).toBe('animation.mp4');
    expect(result.current.state.config.isTransparent).toBe(false);
  });

  it('preserves transparency when falling back from unsupported transparent webm sample on Safari', () => {
    const { result } = renderHook(() => useStudioState());
    const safariFormats = makeSafariDiscoveredFormats();
    const loadingSpinner = SAMPLES.find((s) => s.id === 'loading-spinner')!;

    act(() => {
      result.current.syncDiscoveredFormats(safariFormats);
    });

    act(() => {
      result.current.loadSample(loadingSpinner, {
        width: 400,
        height: 400,
        isDimensionsDetected: true,
      });
    });

    expect(result.current.state.config.format).toBe('apng');
    expect(result.current.state.config.isTransparent).toBe(true);
    expect(result.current.state.source.fileName).toBe('loading-spinner.png');
    expect(result.current.state.supportError).toBeNull();
  });

  it('falls back to opaque format and clears isTransparent when no alpha-capable format is supported', () => {
    const { result } = renderHook(() => useStudioState());
    const loadingSpinner = SAMPLES.find((s) => s.id === 'loading-spinner')!;
    const opaqueOnlyFormats = [
      makeDiscoveredFormat({
        id: 'mp4',
        label: 'MP4',
        extension: '.mp4',
        mimeType: 'video/mp4',
        supportsAlpha: false,
        isSupported: true,
      }),
      makeDiscoveredFormat({
        id: 'webm',
        label: 'WebM',
        extension: '.webm',
        mimeType: 'video/webm',
        supportsAlpha: false,
        isSupported: false,
      }),
    ];

    expect(selectSupportedFallbackFormat(opaqueOnlyFormats, true)?.id).toBe(
      'mp4'
    );

    act(() => {
      result.current.syncDiscoveredFormats(opaqueOnlyFormats);
      result.current.loadSample(loadingSpinner, {
        width: 400,
        height: 400,
        isDimensionsDetected: true,
      });
    });

    expect(result.current.state.config.format).toBe('mp4');
    expect(result.current.state.config.isTransparent).toBe(false);
    expect(result.current.state.source.fileName).toBe('loading-spinner.mp4');
  });

  it('reconciles source uploaded before initial discovery resolves and on resolution-driven format loss', () => {
    const { result } = renderHook(() => useStudioState());
    const safariFormats = makeSafariDiscoveredFormats();

    // 1. Source loaded before discovery finishes -> starts as clip.webm
    act(() => {
      result.current.loadSource(
        {
          formatId: 'svg',
          data: '<svg width="400" height="400"><rect/></svg>',
          fileName: 'clip.svg',
        },
        'clip.webm',
        { width: 400, height: 400, isDimensionsDetected: true }
      );
    });
    expect(result.current.state.config.format).toBe('webm');
    expect(result.current.state.source.fileName).toBe('clip.webm');

    // 2. Safari discovery resolves -> atomically reconciles to mp4
    act(() => {
      result.current.syncDiscoveredFormats(safariFormats);
    });
    expect(result.current.state.config.format).toBe('mp4');
    expect(result.current.state.source.fileName).toBe('clip.mp4');

    // 3. Resolution upscaled so mp4 is no longer supported -> reconciles to apng
    act(() => {
      result.current.syncDiscoveredFormats(
        safariFormats.map((f) =>
          f.id === 'mp4' || f.id === 'mkv' || f.id === 'mov'
            ? { ...f, isSupported: false }
            : f
        )
      );
    });
    expect(result.current.state.config.format).toBe('apng');
    expect(result.current.state.source.fileName).toBe('clip.png');
  });

  it('clears isTransparent when the active format is supported without alpha', () => {
    const { result } = renderHook(() => useStudioState());
    const safariFormats = makeSafariDiscoveredFormats();

    act(() => {
      result.current.loadSource(
        {
          formatId: 'svg',
          data: '<svg width="200" height="200"><rect/></svg>',
          fileName: 'opaque.svg',
        },
        'opaque.mkv',
        { width: 200, height: 200, isDimensionsDetected: true }
      );
      result.current.updateConfig({ format: 'mkv', isTransparent: true });
      result.current.syncDiscoveredFormats(safariFormats);
    });

    expect(result.current.state.config.format).toBe('mkv');
    expect(result.current.state.source.fileName).toBe('opaque.mkv');
    expect(result.current.state.config.isTransparent).toBe(false);
  });
});
