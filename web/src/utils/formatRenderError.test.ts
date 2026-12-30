import { describe, it, expect } from 'vitest';
import { WorkerBootstrapError } from './encodingWorkerClient';
import { formatRenderError } from './formatRenderError';

describe('formatRenderError', () => {
  const baseContext = {
    formatLabel: 'MP4',
    width: 3200,
    height: 2040,
    stage: 'encode' as const,
    failedFrame: 2315,
    totalFrames: 9504,
  };

  it('formats WorkerBootstrapError with reload and script-blocker guidance plus technical detail', () => {
    const err = new WorkerBootstrapError(
      'Encoding worker failed unexpectedly (error)'
    );
    const result = formatRenderError(err, {
      ...baseContext,
      stage: 'worker-bootstrap',
      failedFrame: undefined,
    });

    expect(result.summary).toMatch(/^Error: Could not start the background/);
    expect(result.summary).toContain('Reload the page');
    expect(result.detail).toBe(
      'WorkerBootstrapError: Encoding worker failed unexpectedly (error)'
    );
  });

  it('formats Firefox NotSupportedError / encoding-unsupported errors with resolution, frame, and alternatives', () => {
    const err = new Error('The given encoding is not supported.');
    err.name = 'NotSupportedError';
    const result = formatRenderError(err, baseContext);

    expect(result.summary).toContain("browser's MP4 encoder failed");
    expect(result.summary).toContain('3200x2040, frame 2315/9504');
    expect(result.summary).toContain('1080p or 720p');
    expect(result.summary).toContain('switching format to WebM');
    expect(result.detail).toBe(
      'NotSupportedError: The given encoding is not supported.'
    );

    const webmResult = formatRenderError(err, {
      ...baseContext,
      formatLabel: 'WebM',
    });
    expect(webmResult.summary).toContain('switching to another format');
    expect(webmResult.summary).not.toContain('switching format to WebM');
  });

  it('formats QuotaExceededError / memory errors without requiring dimensions or frame', () => {
    const err = new Error('Encoder quota exceeded');
    err.name = 'QuotaExceededError';
    const result = formatRenderError(err, {
      formatLabel: 'WebM',
      width: undefined,
      height: undefined,
      stage: 'validation',
      failedFrame: undefined,
      totalFrames: 0,
    });

    expect(result.summary).toContain('ran out of memory or encoder quota');
    expect(result.summary).toContain('WebM.');
    expect(result.detail).toBe('QuotaExceededError: Encoder quota exceeded');
  });

  it('preserves unrecognized generic errors verbatim with undefined detail', () => {
    const result = formatRenderError(new Error('Failed to load'), {
      ...baseContext,
      stage: 'renderer-load',
      failedFrame: undefined,
    });

    expect(result).toEqual({
      summary: 'Error: Failed to load',
      detail: undefined,
    });
  });
});
