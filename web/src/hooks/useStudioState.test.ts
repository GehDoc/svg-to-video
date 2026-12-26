// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStudioState } from './useStudioState';
import { SAMPLES } from '../utils/samples';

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
});
