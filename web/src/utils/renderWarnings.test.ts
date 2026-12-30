// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import {
  evaluateRenderWarnings,
  HEAVY_FRAME_THRESHOLD,
  HEAVY_SVG_HIGH_FIDELITY_FRAME_THRESHOLD,
  LONG_DURATION_THRESHOLD_SECONDS,
} from './renderWarnings';

const baseParams = {
  sourceWarnings: [] as readonly string[],
  inputFormat: 'svg',
  width: 400,
  height: 400,
  duration: 10,
  hold: 0,
  fps: 30,
  captureMethod: 'high-fidelity' as const,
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
        captureMethod: 'optimal',
      })
    ).toEqual([]);

    const splitDurationHold = evaluateRenderWarnings({
      ...baseParams,
      duration: 200,
      hold: 101,
      fps: 1,
      captureMethod: 'optimal',
    });
    expect(splitDurationHold).toHaveLength(1);
    expect(splitDurationHold[0].id).toBe('long-duration');
    expect(splitDurationHold[0].message).toContain('301s');
    expect(splitDurationHold[0].message).toContain('CLI/Docker');
  });

  test('triggers heavy-workload warning for >1080p high-frame renders and recommends 1080p/720p', () => {
    const result = evaluateRenderWarnings({
      ...baseParams,
      inputFormat: 'lottie-json',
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

  test('triggers heavy-workload warning for high total frame counts even below 1080p', () => {
    const result = evaluateRenderWarnings({
      ...baseParams,
      captureMethod: 'optimal',
      width: 1280,
      height: 720,
      duration: 30,
      fps: HEAVY_FRAME_THRESHOLD / 30,
    });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('heavy-workload');
    expect(result[0].message).toContain(`${HEAVY_FRAME_THRESHOLD} frames`);
  });

  test('gates high-fidelity SVG capture warning strictly on svg inputFormat', () => {
    const svgHighFidelity = evaluateRenderWarnings({
      ...baseParams,
      inputFormat: 'svg',
      captureMethod: 'high-fidelity',
      duration: 21,
      fps: 30,
    });
    expect(svgHighFidelity.map((w) => w.id)).toEqual(['svg-high-fidelity']);
    expect(svgHighFidelity[0].message).toContain('Optimal (Fast)');
    expect(svgHighFidelity[0].message).toContain('CLI/Docker');

    const svgOptimal = evaluateRenderWarnings({
      ...baseParams,
      inputFormat: 'svg',
      captureMethod: 'optimal',
      duration: 21,
      fps: 30,
    });
    expect(svgOptimal).toEqual([]);

    // Lottie retains default captureMethod: 'high-fidelity' in state even though control is disabled
    for (const lottieFormat of ['lottie-json', 'dotlottie', 'tgs']) {
      const lottieResult = evaluateRenderWarnings({
        ...baseParams,
        inputFormat: lottieFormat,
        captureMethod: 'high-fidelity',
        duration: 21,
        fps: 30,
      });
      expect(lottieResult).toEqual([]);
    }

    // Boundary check: exact threshold does not trigger
    expect(
      evaluateRenderWarnings({
        ...baseParams,
        inputFormat: 'svg',
        captureMethod: 'high-fidelity',
        duration: HEAVY_SVG_HIGH_FIDELITY_FRAME_THRESHOLD / 30,
        fps: 30,
      })
    ).toEqual([]);
  });
});
