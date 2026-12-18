// @vitest-environment jsdom
import { createRef } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { RendererMonitor } from './RendererMonitor';
import type { AnimationRendererHandle } from '../types/renderer';

vi.mock('./SvgRenderer', () => ({
  default: ({
    inputSource,
  }: {
    inputSource?: { formatId: string; data: string | ArrayBuffer } | null;
  }) => (
    <div data-testid="mock-svg-renderer">
      {inputSource ? inputSource.formatId : 'empty'}
    </div>
  ),
}));

vi.mock('./LottieRenderer', () => ({
  default: ({
    inputSource,
  }: {
    inputSource?: { formatId: string; data: string | ArrayBuffer } | null;
  }) => (
    <div data-testid="mock-lottie-renderer">
      {inputSource ? inputSource.formatId : 'empty'}
    </div>
  ),
}));

afterEach(cleanup);

describe('RendererMonitor', () => {
  test('mounts SvgRenderer when inputSource is null or formatId is svg', () => {
    const ref = createRef<AnimationRendererHandle>();
    const { rerender } = render(
      <RendererMonitor rendererRef={ref} inputSource={null} />
    );
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent('empty');

    rerender(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'svg', data: '<svg />' }}
      />
    );
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent('svg');
  });

  test('mounts LottieRenderer when formatId is lottie-json', () => {
    const ref = createRef<AnimationRendererHandle>();
    render(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'lottie-json', data: '{}' }}
        width={400}
        height={200}
        backgroundColor="#123456"
      />
    );
    expect(screen.getByTestId('mock-lottie-renderer')).toHaveTextContent(
      'lottie-json'
    );
    const viewport = document.querySelector('.monitor-viewport') as HTMLElement;
    expect(viewport.style.getPropertyValue('--monitor-bg')).toBe('#123456');
    expect(viewport.style.getPropertyValue('--monitor-w')).toBe('400px');
    expect(viewport.style.getPropertyValue('--monitor-h')).toBe('200px');
    expect(viewport.style.getPropertyValue('--monitor-aspect')).toBe(
      '400 / 200'
    );
    expect(viewport.style.getPropertyValue('--monitor-ratio')).toBe('2');
  });

  test('sanitizes non-finite, non-positive, and partial dimensions for monitor CSS variables', () => {
    const ref = createRef<AnimationRendererHandle>();
    const { rerender } = render(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'svg', data: '<svg />' }}
        width={Number.NaN}
        height={Number.POSITIVE_INFINITY}
      />
    );

    const viewport = document.querySelector('.monitor-viewport') as HTMLElement;
    expect(viewport.style.getPropertyValue('--monitor-w')).toBe('0px');
    expect(viewport.style.getPropertyValue('--monitor-h')).toBe('0px');
    expect(viewport.style.getPropertyValue('--monitor-aspect')).toBe('1');
    expect(viewport.style.getPropertyValue('--monitor-ratio')).toBe('1');

    rerender(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'svg', data: '<svg />' }}
        width={400}
        height={0}
      />
    );

    expect(viewport.style.getPropertyValue('--monitor-w')).toBe('0px');
    expect(viewport.style.getPropertyValue('--monitor-h')).toBe('0px');
    expect(viewport.style.getPropertyValue('--monitor-aspect')).toBe('1');
    expect(viewport.style.getPropertyValue('--monitor-ratio')).toBe('1');
  });

  test('mounts LottieRenderer for binary dotlottie and tgs formats', () => {
    const ref = createRef<AnimationRendererHandle>();
    const { rerender } = render(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'dotlottie', data: new ArrayBuffer(8) }}
        width={300}
        height={300}
      />
    );
    expect(screen.getByTestId('mock-lottie-renderer')).toHaveTextContent(
      'dotlottie'
    );

    rerender(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'tgs', data: new Uint8Array([0x1f, 0x8b]) }}
        width={512}
        height={512}
      />
    );
    expect(screen.getByTestId('mock-lottie-renderer')).toHaveTextContent('tgs');
  });

  test('renders unsupported fallback for unknown input formatId', () => {
    const ref = createRef<AnimationRendererHandle>();
    render(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'unknown-fmt', data: '{}' }}
      />
    );
    expect(screen.getByTestId('unsupported-renderer')).toHaveTextContent(
      'Unsupported input format: unknown-fmt'
    );
  });
});
