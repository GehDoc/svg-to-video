// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStudioState } from './useStudioState';
import { SAMPLES } from '../utils/samples';

describe('useStudioState', () => {
  it('synchronizes preset to 1080p when dimensions are undetected and restores original when transitioning back to detected dimensions', () => {
    const { result } = renderHook(() => useStudioState());

    expect(result.current.state.config.preset).toBe('original');

    // 1. Load SVG without detectable dimensions -> preset switches to '1080p'
    act(() => {
      result.current.loadSource(
        { formatId: 'svg', data: '<svg><rect/></svg>', fileName: 'nodim.svg' },
        'nodim.webm',
        { width: 1920, height: 1080, isDimensionsDetected: false }
      );
    });
    expect(result.current.state.config.preset).toBe('1080p');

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

    // 3. User explicitly selects '720p', then loads another detected file -> '720p' persists
    act(() => {
      result.current.updateConfig({ preset: '720p' });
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
    expect(result.current.state.config.preset).toBe('720p');
  });

  it('defaults preset to 1080p on LOAD_SAMPLE if dimensions were not detected', () => {
    const { result } = renderHook(() => useStudioState());
    const sample = SAMPLES[0];

    act(() => {
      result.current.loadSample(sample, {
        width: 1920,
        height: 1080,
        isDimensionsDetected: false,
      });
    });

    expect(result.current.state.config.preset).toBe('1080p');
  });
});
