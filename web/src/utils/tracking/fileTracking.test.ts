// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { trackFileLoad } from './fileTracking';
import pkg from '../../../package.json';

describe('trackFileLoad', () => {
  const trackMock = vi.fn();

  beforeEach(() => {
    trackMock.mockClear();
    vi.stubGlobal('umami', { track: trackMock });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks file-load with mandatory inputFormat and detected aspect ratio', () => {
    trackFileLoad(
      'file-picker',
      {
        width: 800,
        height: 400,
        isDimensionsDetected: true,
      },
      2.5,
      'svg'
    );

    expect(trackMock).toHaveBeenCalledWith('file-load', {
      method: 'file-picker',
      inputFormat: 'svg',
      aspectRatio: 'landscape',
      hasAnimation: true,
      detectedDuration: 2.5,
      isDimensionsDetected: true,
      width: 800,
      height: 400,
      version: pkg.version,
    });
  });

  it('uses provided aspectRatio and handles unknown dimensions cleanly', () => {
    trackFileLoad(
      'drag-and-drop',
      {
        width: 0,
        height: 0,
        isDimensionsDetected: false,
        aspectRatio: 'unknown',
        probeError: true,
      },
      undefined,
      'lottie-json'
    );

    expect(trackMock).toHaveBeenCalledWith('file-load', {
      method: 'drag-and-drop',
      inputFormat: 'lottie-json',
      aspectRatio: 'unknown',
      hasAnimation: false,
      detectedDuration: 0,
      isDimensionsDetected: false,
      probeError: true,
      version: pkg.version,
    });
  });
});
