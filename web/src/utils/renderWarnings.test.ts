// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import {
  evaluateRenderWarnings,
  HEAVY_FRAME_THRESHOLD,
  LONG_DURATION_THRESHOLD_SECONDS,
} from './renderWarnings';

const baseParams = {
  sourceWarnings: [] as readonly string[],
  width: 400,
  height: 400,
  duration: 10,
  hold: 0,
  fps: 30,
};

describe('evaluateRenderWarnings', () => {
  test('returns empty array for standard sample workloads', () => {
    expect(evaluateRenderWarnings(baseParams)).toEqual([]);
    expect(
      evaluateRenderWarnings({
        ...baseParams,
        width: 1920,
        height: 1080,
        duration: 5,
        fps: 24,
      })
    ).toEqual([]);
  });

  test('deduplicates and preserves non-empty sourceWarnings with source- prefix ids', () => {
    const result = evaluateRenderWarnings({
      ...baseParams,
      sourceWarnings: [
        '  SMIL <animateColor> is deprecated.  ',
        '',
        'SMIL <animateColor> is deprecated.',
        'Lottie expressions are not evaluated.',
      ],
    });

    expect(result).toEqual([
      { id: 'source-0', message: 'SMIL <animateColor> is deprecated.' },
      { id: 'source-1', message: 'Lottie expressions are not evaluated.' },
    ]);
  });

  test('triggers long-duration warning when duration + hold exceeds 300s', () => {
    expect(
      evaluateRenderWarnings({
        ...baseParams,
        duration: LONG_DURATION_THRESHOLD_SECONDS,
        hold: 0,
        fps: 1,
      })
    ).toEqual([]);

    const splitDurationHold = evaluateRenderWarnings({
      ...baseParams,
      duration: 200,
      hold: 101,
      fps: 1,
    });
    expect(splitDurationHold).toHaveLength(1);
    expect(splitDurationHold[0].id).toBe('long-duration');
    expect(splitDurationHold[0].message).toContain('301s');
    expect(splitDurationHold[0].message).toContain('CLI/Docker');
  });

  test('triggers heavy-workload warning for >1080p high-frame renders and recommends 1080p/720p', () => {
    const result = evaluateRenderWarnings({
      ...baseParams,
      width: 3840,
      height: 2160,
      duration: 5,
      fps: 24,
    });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('heavy-workload');
    expect(result[0].message).toContain('3840x2160');
    expect(result[0].message).toContain('120 frames');
    expect(result[0].message).toContain('1080p or 720p');
    expect(result[0].message).toContain('CLI/Docker');
  });

  test('triggers heavy-workload warning for high total frame counts with tailored advice and suppresses <=1080p overlap on long timelines', () => {
    // 500x500 @ 24fps 612s -> only long-duration (no redundant heavy-workload or 1080p/720p/FPS advice)
    const longSmallLowFps = evaluateRenderWarnings({
      ...baseParams,
      width: 500,
      height: 500,
      duration: 612,
      fps: 24,
    });
    expect(longSmallLowFps.map((w) => w.id)).toEqual(['long-duration']);

    // 500x500 @ 24fps 80s (1920 frames) -> small resolution & low FPS, not flagged
    expect(
      evaluateRenderWarnings({
        ...baseParams,
        width: 500,
        height: 500,
        duration: 80,
        fps: 24,
      })
    ).toEqual([]);

    // 500x500 @ 60fps 30s (1800 frames) -> advises lowering FPS or CLI/Docker (never 1080p/720p)
    const smallHighFps = evaluateRenderWarnings({
      ...baseParams,
      width: 500,
      height: 500,
      duration: 30,
      fps: HEAVY_FRAME_THRESHOLD / 30,
    });
    expect(smallHighFps).toHaveLength(1);
    expect(smallHighFps[0].id).toBe('heavy-workload');
    expect(smallHighFps[0].message).toContain(
      `${HEAVY_FRAME_THRESHOLD} frames`
    );
    expect(smallHighFps[0].message).toContain('lowering FPS');
    expect(smallHighFps[0].message).not.toMatch(/720p|1080p/);

    // 1920x1080 @ 60fps 30s -> advises lowering FPS, switching Resolution to 720p, or CLI/Docker
    const fullHdHighFps = evaluateRenderWarnings({
      ...baseParams,
      width: 1920,
      height: 1080,
      duration: 30,
      fps: 60,
    });
    expect(fullHdHighFps).toHaveLength(1);
    expect(fullHdHighFps[0].message).toContain('lowering FPS');
    expect(fullHdHighFps[0].message).toContain('switching Resolution to 720p');

    // 1920x1080 @ 24fps 100s -> advises switching Resolution to 720p or CLI/Docker (never lowering FPS)
    const fullHdLowFps = evaluateRenderWarnings({
      ...baseParams,
      width: 1920,
      height: 1080,
      duration: 100,
      fps: 24,
    });
    expect(fullHdLowFps).toHaveLength(1);
    expect(fullHdLowFps[0].message).toContain(
      'switching Resolution to 720p or using the CLI/Docker'
    );
    expect(fullHdLowFps[0].message).not.toContain('lowering FPS');

    // 1280x720 @ 30fps 60s -> pixel-frame budget reached; advises CLI/Docker only
    const hdModerateFps = evaluateRenderWarnings({
      ...baseParams,
      width: 1280,
      height: 720,
      duration: 60,
      fps: 30,
    });
    expect(hdModerateFps).toHaveLength(1);
    expect(hdModerateFps[0].message).toContain('using the CLI/Docker');
    expect(hdModerateFps[0].message).not.toContain('lowering FPS');
    expect(hdModerateFps[0].message).not.toContain('720p');
  });
});
