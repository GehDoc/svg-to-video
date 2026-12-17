import { describe, it, expect, vi } from 'vitest';
import {
  ConversionTracker,
  sanitizeErrorForTelemetry,
} from './rendererTracking.js';

describe('ConversionTracker', () => {
  const dummyOptions = {
    format: 'webm',
    inputFormat: 'svg',
    isTransparent: true,
    captureMethod: 'puppeteer' as const,
    fps: 60,
    videoDurationSec: 5,
  };

  it('should track conversion-start on start()', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(dummyOptions, trackFn);

    tracker.start();

    expect(trackFn).toHaveBeenCalledWith('conversion-start', {
      format: 'webm',
      inputFormat: 'svg',
      isTransparent: true,
      captureMethod: 'puppeteer',
      fps: 60,
      videoDurationSec: 5,
    });
  });

  it('should track conversion-success with calculated processDurationSec', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(dummyOptions, trackFn);

    tracker.success(300);

    expect(trackFn).toHaveBeenCalledWith(
      'conversion-success',
      expect.objectContaining({
        format: 'webm',
        inputFormat: 'svg',
        isTransparent: true,
        captureMethod: 'puppeteer',
        fps: 60,
        videoDurationSec: 5,
        totalFrames: 300,
        processDurationSec: expect.any(Number),
      })
    );
  });

  it('should track conversion-failed with calculated processDurationSec', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(dummyOptions, trackFn);

    tracker.failed(new Error('Render timeout'));

    expect(trackFn).toHaveBeenCalledWith('conversion-failed', {
      error: 'Render timeout',
      format: 'webm',
      inputFormat: 'svg',
      isTransparent: true,
      captureMethod: 'puppeteer',
      processDurationSec: expect.any(Number),
      fps: 60,
      videoDurationSec: 5,
    });
  });

  it('should include optional dimensions, stage, and failedFrame when set', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(
      {
        ...dummyOptions,
        width: 1280,
        height: 720,
        resolutionPreset: '720p',
        scale: 1,
        isDimensionsDetected: true,
      },
      trackFn
    );

    tracker.start();
    tracker.setStage('capture', 1);
    tracker.failed(new Error('Empty bitmap'));

    expect(trackFn).toHaveBeenNthCalledWith(1, 'conversion-start', {
      format: 'webm',
      inputFormat: 'svg',
      isTransparent: true,
      captureMethod: 'puppeteer',
      fps: 60,
      videoDurationSec: 5,
      width: 1280,
      height: 720,
      resolutionPreset: '720p',
      scale: 1,
      isDimensionsDetected: true,
    });
    expect(trackFn).toHaveBeenNthCalledWith(
      2,
      'conversion-failed',
      expect.objectContaining({
        error: 'Empty bitmap',
        errorStage: 'capture',
        failedFrame: 1,
        width: 1280,
        height: 720,
        resolutionPreset: '720p',
        scale: 1,
        fps: 60,
        videoDurationSec: 5,
        isDimensionsDetected: true,
      })
    );
  });

  it('should track conversion-cancel with calculated processDurationSec', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(dummyOptions, trackFn);

    tracker.cancel();

    expect(trackFn).toHaveBeenCalledWith(
      'conversion-cancel',
      expect.objectContaining({
        format: 'webm',
        inputFormat: 'svg',
        isTransparent: true,
        captureMethod: 'puppeteer',
        processDurationSec: expect.any(Number),
      })
    );
  });

  it('should include inputFormat on all conversion events when provided', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(
      { ...dummyOptions, inputFormat: 'svg' },
      trackFn
    );

    tracker.start();
    tracker.success(120);
    tracker.failed('boom');
    tracker.cancel();

    expect(trackFn).toHaveBeenNthCalledWith(
      1,
      'conversion-start',
      expect.objectContaining({ inputFormat: 'svg' })
    );
    expect(trackFn).toHaveBeenNthCalledWith(
      2,
      'conversion-success',
      expect.objectContaining({ inputFormat: 'svg' })
    );
    expect(trackFn).toHaveBeenNthCalledWith(
      3,
      'conversion-failed',
      expect.objectContaining({ inputFormat: 'svg' })
    );
    expect(trackFn).toHaveBeenNthCalledWith(
      4,
      'conversion-cancel',
      expect.objectContaining({ inputFormat: 'svg' })
    );
  });

  it('redacts local filesystem paths, file URIs, and truncates long errors in conversion-failed', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(dummyOptions, trackFn);

    tracker.failed(
      'EACCES: open /home/alice/secrets/private.svg and file:///tmp/out.mp4 failed ' +
        'x'.repeat(300)
    );

    const payload = trackFn.mock.calls[0][1] as { error: string };
    expect(payload.error).not.toContain('/home/alice');
    expect(payload.error).not.toContain('private.svg');
    expect(payload.error).not.toContain('file:///tmp');
    expect(payload.error).toContain('<path>');
    expect(payload.error.length).toBeLessThanOrEqual(256);

    expect(sanitizeErrorForTelemetry('Failed C:\\Users\\bob\\anim.svg')).toBe(
      'Failed <path>'
    );
  });
});
