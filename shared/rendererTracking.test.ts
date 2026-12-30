import { describe, it, expect, vi } from 'vitest';
import {
  ConversionTracker,
  sanitizeErrorForTelemetry,
} from './rendererTracking.js';

describe('ConversionTracker', () => {
  const dummyDimensions = {
    width: 1280,
    height: 720,
    isDimensionsDetected: true,
  };

  const dummyOptions = {
    format: 'webm',
    inputFormat: 'svg',
    isTransparent: true,
    captureMethod: 'puppeteer' as const,
    fps: 60,
    videoDurationSec: 5,
    resolutionPreset: '720p',
    scale: 1,
    dimensions: dummyDimensions,
  };

  it('should track conversion-start with required resolved dimensions on start()', () => {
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
      resolutionPreset: '720p',
      scale: 1,
      width: 1280,
      height: 720,
      isDimensionsDetected: true,
    });
  });

  it('requires updateDimensions before start() or success()', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(
      {
        format: 'webm',
        inputFormat: 'svg',
        isTransparent: true,
        captureMethod: 'puppeteer',
        fps: 60,
        videoDurationSec: 5,
        resolutionPreset: 'original',
        scale: 1,
      },
      trackFn
    );

    expect(() => tracker.start()).toThrow(
      'ConversionTracker requires resolved dimensions'
    );
    expect(() => tracker.success(10)).toThrow(
      'ConversionTracker requires resolved dimensions'
    );
  });

  it('should track conversion-success with calculated processDurationSec and dimensions', () => {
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
        resolutionPreset: '720p',
        scale: 1,
        width: 1280,
        height: 720,
        isDimensionsDetected: true,
        totalFrames: 300,
        processDurationSec: expect.any(Number),
      })
    );
  });

  it('should emit pre-dimension conversion-failed when validation fails before dimensions resolve', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(
      {
        format: 'webm',
        inputFormat: 'svg',
        isTransparent: false,
        captureMethod: 'webcodecs',
        fps: 24,
        videoDurationSec: 4,
        resolutionPreset: 'original',
        scale: 1,
      },
      trackFn
    );

    tracker.setStage('validation');
    tracker.failed(new Error('Invalid probe'));

    expect(trackFn).toHaveBeenCalledWith('conversion-failed', {
      error: 'Invalid probe',
      format: 'webm',
      inputFormat: 'svg',
      isTransparent: false,
      captureMethod: 'webcodecs',
      fps: 24,
      videoDurationSec: 4,
      resolutionPreset: 'original',
      scale: 1,
      errorStage: 'validation',
      processDurationSec: expect.any(Number),
    });
  });

  it('should include dimensions, errorStage, and failedFrame for frame-loop failures', () => {
    const trackFn = vi.fn();
    const { dimensions: _omit, ...baseOptions } = dummyOptions;
    const tracker = new ConversionTracker(baseOptions, trackFn);

    tracker.updateDimensions(dummyDimensions);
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

  it('clears stale failedFrame when transitioning from frame loop to finalize', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(dummyOptions, trackFn);

    tracker.setStage('encode', 5);
    tracker.setStage('finalize');
    tracker.failed(new Error('Muxer error'));

    const payload = trackFn.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.errorStage).toBe('finalize');
    expect(payload.failedFrame).toBeUndefined();
  });

  it('should track conversion-cancel before and after dimensions resolve', () => {
    const trackFn = vi.fn();
    const { dimensions: _omit, ...baseOptions } = dummyOptions;
    const tracker = new ConversionTracker(baseOptions, trackFn);

    tracker.cancel();
    expect(trackFn).toHaveBeenNthCalledWith(
      1,
      'conversion-cancel',
      expect.objectContaining({
        format: 'webm',
        resolutionPreset: '720p',
        scale: 1,
        processDurationSec: expect.any(Number),
      })
    );

    tracker.updateDimensions(dummyDimensions);
    tracker.cancel();
    expect(trackFn).toHaveBeenNthCalledWith(
      2,
      'conversion-cancel',
      expect.objectContaining({
        width: 1280,
        height: 720,
        isDimensionsDetected: true,
      })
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

  it('tracks quality, encodingMode updates, worker-bootstrap stage, and sanitized errorName without emitting undefined keys', () => {
    const trackFn = vi.fn();
    const tracker = new ConversionTracker(
      {
        ...dummyOptions,
        quality: 'high',
        encodingMode: 'worker',
      },
      trackFn
    );

    tracker.setStage('worker-bootstrap');
    expect(tracker.getStageInfo()).toEqual({
      stage: 'worker-bootstrap',
      frame: undefined,
    });
    tracker.setEncodingMode('worker-fallback');
    tracker.start();

    expect(trackFn).toHaveBeenNthCalledWith(1, 'conversion-start', {
      format: 'webm',
      inputFormat: 'svg',
      isTransparent: true,
      captureMethod: 'puppeteer',
      fps: 60,
      videoDurationSec: 5,
      resolutionPreset: '720p',
      scale: 1,
      quality: 'high',
      encodingMode: 'worker-fallback',
      width: 1280,
      height: 720,
      isDimensionsDetected: true,
    });

    const domErr = new Error('The given encoding is not supported.');
    domErr.name = 'NotSupportedError';
    tracker.failed(domErr);

    expect(trackFn).toHaveBeenNthCalledWith(
      2,
      'conversion-failed',
      expect.objectContaining({
        error: 'The given encoding is not supported.',
        errorName: 'NotSupportedError',
        errorStage: 'worker-bootstrap',
        quality: 'high',
        encodingMode: 'worker-fallback',
      })
    );

    // Omitting errorName on primitive string error
    tracker.failed('plain string failure');
    const secondFail = trackFn.mock.calls[2][1] as Record<string, unknown>;
    expect('errorName' in secondFail).toBe(false);
  });
});
