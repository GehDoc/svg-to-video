// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDiscoveredFormats } from './useDiscoveredFormats';
import * as discoverFormatsModule from '../utils/discoverFormats';

vi.mock('../utils/discoverFormats', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../utils/discoverFormats')>();
  return {
    ...actual,
    discoverFormats: vi.fn().mockResolvedValue([]),
  };
});

describe('useDiscoveredFormats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('probes immediately on mount and debounces subsequent quality/frameRate updates', async () => {
    const { rerender } = renderHook(
      ({ width, height, quality, fps }) =>
        useDiscoveredFormats({ width, height }, true, quality, fps),
      {
        initialProps: {
          width: 1280,
          height: 720,
          quality: 'high' as const,
          fps: 30,
        },
      }
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(discoverFormatsModule.discoverFormats).toHaveBeenCalledTimes(1);
    expect(discoverFormatsModule.discoverFormats).toHaveBeenCalledWith({
      width: 1280,
      height: 720,
      quality: 'high',
      frameRate: 30,
    });

    rerender({ width: 1280, height: 720, quality: 'high', fps: 6 });
    rerender({ width: 1280, height: 720, quality: 'high', fps: 60 });
    expect(discoverFormatsModule.discoverFormats).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });

    expect(discoverFormatsModule.discoverFormats).toHaveBeenCalledTimes(2);
    expect(discoverFormatsModule.discoverFormats).toHaveBeenLastCalledWith({
      width: 1280,
      height: 720,
      quality: 'high',
      frameRate: 60,
    });
  });

  it('omits invalid frameRate values (<= 0) when probing', async () => {
    renderHook(() =>
      useDiscoveredFormats({ width: 800, height: 600 }, true, 'medium', 0)
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(discoverFormatsModule.discoverFormats).toHaveBeenCalledWith({
      width: 800,
      height: 600,
      quality: 'medium',
    });
  });
});
